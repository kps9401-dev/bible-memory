import { existsSync } from 'node:fs';
import { join } from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { getExplanation } from '@bm/core/src/explanations';
import type { AccountAuth } from './account-auth';
import { accountDeletionPage, loginExpiredPage, privacyPage } from './pages';
import { ApiError, type Service } from './service';

type Handler = (req: Request, userId: number) => unknown;

export interface AppOptions {
  /** Google 로그인·비밀번호 찾기. 없으면 앱에서 버튼을 숨긴다 */
  accountAuth?: AccountAuth;
  /** 프록시(Fly.io·Render 등) 뒤에서 실제 접속 IP를 쓰기 위해 */
  trustProxy?: boolean;
  /** 가입·로그인 요청 제한: 같은 IP에서 windowMs 동안 최대 max회 */
  authRateLimit?: { max: number; windowMs: number };
  /** 웹 앱 빌드 폴더 (apps/mobile/dist). 있으면 같은 주소에서 웹 앱도 제공 */
  webDir?: string;
  /** 개인정보처리방침·계정 삭제 안내 페이지에 표시할 문의처 */
  contact?: { email?: string; operator?: string };
}

export function createApp(service: Service, options: AppOptions = {}) {
  const app = express();
  if (options.trustProxy) app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));
  const limitAuth = rateLimit(options.authRateLimit ?? { max: 20, windowMs: 10 * 60 * 1000 });

  // Google 로그인은 한 번에 요청이 여러 번 오고 비밀번호를 추측할 수 없으므로 더 넉넉하게
  const limitGoogle = rateLimit({ max: 100, windowMs: 10 * 60 * 1000 });

  // 앱(웹 미리보기 포함)에서 호출할 수 있도록 CORS 허용
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  const authed =
    (fn: Handler) =>
    (req: Request, res: Response): void => {
      const header = req.header('authorization') ?? '';
      const token = header.startsWith('Bearer ') ? header.slice(7) : undefined;
      const userId = service.authenticate(token);
      res.json(fn(req, userId));
    };

  const id = (req: Request, name: string) => Number(req.params[name]);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/auth/register', limitAuth, (req, res) => {
    res.status(201).json(service.register(req.body?.nickname));
  });

  app.get('/api/me', authed((_req, uid) => service.me(uid)));
  app.get('/api/verses', authed((_req, uid) => service.verses(uid)));
  app.get(
    '/api/verses/:id/explanation',
    authed((req) => {
      const e = getExplanation(String(req.params.id));
      if (!e) throw new ApiError(404, '이 구절의 설명은 아직 준비 중이에요.');
      return e;
    }),
  );
  app.get('/api/reviews/due', authed((_req, uid) => service.dueReviews(uid)));

  app.post('/api/attempts', authed((req, uid) => service.startAttempt(uid, req.body ?? {})));
  app.post(
    '/api/attempts/:id/submit',
    authed((req, uid) => service.submitAttempt(uid, id(req, 'id'), req.body?.answer)),
  );
  app.post(
    '/api/attempts/:id/abort',
    authed((req, uid) => service.abortAttempt(uid, id(req, 'id'), req.body?.reason)),
  );

  app.post('/api/promotion/start', authed((_req, uid) => service.startPromotion(uid)));
  app.post('/api/promotion/:id/finish', authed((req, uid) => service.finishPromotion(uid, id(req, 'id'))));

  app.get('/api/leaderboard', authed((req, uid) => service.leaderboard(uid, req.query.period)));

  // 2단계: 계정 연동
  app.post('/api/auth/link', authed((req, uid) => service.linkAccount(uid, req.body?.email, req.body?.password)));
  app.post('/api/auth/login', limitAuth, (req, res) => {
    res.json(service.login(req.body?.email, req.body?.password));
  });

  // Google 로그인·비밀번호 찾기
  const accountAuth = options.accountAuth;
  app.get('/api/auth/options', (_req, res) => {
    res.json(accountAuth?.features() ?? { google: false, passwordReset: false });
  });
  if (accountAuth) {
    app.post('/api/auth/google/start', limitGoogle, (req, res) => {
      res.json(accountAuth.googleStart(req.body?.challenge, req.body?.returnTo));
    });
    app.get('/api/auth/google/callback', limitGoogle, async (req, res) => {
      const url = await accountAuth.googleCallback(req.query);
      res.setHeader('Cache-Control', 'no-store');
      if (url) res.redirect(url);
      else res.status(400).type('html').send(loginExpiredPage());
    });
    app.post('/api/auth/google/finish', limitGoogle, (req, res) => {
      res.json(accountAuth.googleFinish(req.body?.code, req.body?.verifier));
    });
    app.post('/api/auth/google/register', limitGoogle, (req, res) => {
      res.status(201).json(accountAuth.googleRegister(req.body?.ticket, req.body?.nickname));
    });
    app.post(
      '/api/auth/google/link',
      limitGoogle,
      authed((req, uid) => accountAuth.googleLink(uid, req.body?.code, req.body?.verifier)),
    );
    app.post('/api/auth/password/forgot', limitAuth, (req, res) => {
      res.json(accountAuth.forgotPassword(req.body?.email));
    });
    app.post('/api/auth/password/reset', limitAuth, (req, res) => {
      res.json(accountAuth.resetPassword(req.body?.email, req.body?.code, req.body?.password));
    });
  }

  app.post('/api/account/delete', limitAuth, authed((req, uid) => service.deleteAccount(uid, req.body?.password)));

  // 2단계: 구독
  app.get('/api/subscription/plans', (_req, res) => {
    res.json(service.plans());
  });
  app.post('/api/subscription/purchase', authed((req, uid) => service.purchase(uid, req.body ?? {})));

  // 2단계: 대결 기록 (실시간 대결은 /ws WebSocket)
  app.get('/api/battles', authed((_req, uid) => service.battleHistory(uid)));

  // 성경퀴즈 (실시간 대결은 /ws?game=quiz)
  const quiz = service.quiz;
  app.get('/api/quiz', authed((_req, uid) => quiz.summary(uid)));
  app.post('/api/quiz/sessions', authed((req, uid) => quiz.start(uid, req.body ?? {})));
  app.post('/api/quiz/sessions/:id/next', authed((req, uid) => quiz.next(uid, id(req, 'id'))));
  app.post('/api/quiz/sessions/:id/answer', authed((req, uid) => quiz.answer(uid, id(req, 'id'), req.body ?? {})));
  app.get('/api/quiz/leaderboard', authed((req, uid) => quiz.leaderboard(uid, req.query.period)));
  app.get('/api/quiz/battles', authed((_req, uid) => quiz.battleHistory(uid)));

  // 스토어 등록용 공개 페이지
  const contact = options.contact ?? {};
  app.get('/privacy', (_req, res) => {
    res.type('html').send(privacyPage(contact.email, contact.operator));
  });
  app.get('/account-deletion', (_req, res) => {
    res.type('html').send(accountDeletionPage(contact.email, contact.operator));
  });

  // 웹 앱 (아이패드·PC 브라우저에서 같은 주소로 열기)
  const webDir = options.webDir;
  if (webDir && existsSync(join(webDir, 'index.html'))) {
    app.use(express.static(webDir, { index: 'index.html', maxAge: '1h' }));
    // 앱 안의 경로(/train, /verse/... 등)로 바로 들어오거나 새로고침해도 앱을 연다
    app.get(/^\/(?!api\/|api$|ws$).*/, (_req, res) => {
      res.sendFile(join(webDir, 'index.html'));
    });
  }

  app.use((_req, res) => {
    res.status(404).json({ error: '없는 주소입니다.' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ApiError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    if (err instanceof SyntaxError) {
      res.status(400).json({ error: '요청 형식이 올바르지 않습니다.' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: '서버 오류가 발생했습니다.' });
  });

  return app;
}

/** 아주 단순한 IP별 요청 제한 (서버 1대 기준, 메모리에 기록) */
function rateLimit({ max, windowMs }: { max: number; windowMs: number }) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const key = req.ip ?? 'unknown';
    let h = hits.get(key);
    if (!h || h.resetAt <= now) {
      h = { count: 0, resetAt: now + windowMs };
      hits.set(key, h);
      if (hits.size > 10000) {
        for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
      }
    }
    h.count++;
    if (h.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((h.resetAt - now) / 1000)));
      res.status(429).json({ error: '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.' });
      return;
    }
    next();
  };
}
