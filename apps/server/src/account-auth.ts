import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { DB } from './db';
import { hashPassword, type Service } from './service';
import { ApiError, kstDate } from './shared';

export interface GoogleIdentity {
  /** Google 계정 고유 번호 (이메일이 바뀌어도 그대로) */
  sub: string;
  /** Google이 확인한 이메일. 확인되지 않았으면 null */
  email: string | null;
}

export interface GoogleClient {
  authUrl(state: string): string;
  exchange(code: string): Promise<GoogleIdentity>;
}

export interface Mailer {
  sendResetCode(to: string, code: string, minutes: number): Promise<void>;
}

export interface AccountAuthOptions {
  /** 없으면 Google 로그인을 끈다 (앱에서도 버튼을 숨긴다) */
  google?: GoogleClient;
  /** 없으면 비밀번호 찾기를 끈다 */
  mailer?: Mailer;
  /** 웹 앱 주소 (예: https://malsseum-amsong.fly.dev) */
  publicUrl: string;
  /** 개발 중 Expo Go(exp://)와 localhost로 돌아오는 것을 허용 */
  allowDevReturn?: boolean;
}

const MINUTE = 60 * 1000;
const GOOGLE_TTL = 10 * MINUTE;
/** 새 사용자가 닉네임을 정하는 동안 기다리는 시간 */
const SIGNUP_TTL = 30 * MINUTE;
const RESET_TTL = 10 * MINUTE;
const RESET_COOLDOWN = MINUTE;
const RESET_MAX_TRIES = 5;
const RESET_MAX_PER_DAY = 5;

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const newKey = () => randomBytes(32).toString('hex');
const EXPIRED = '로그인 시간이 지났어요. 처음부터 다시 시도해 주세요.';

/** 잠깐만 쓰는 값 보관함 (서버 1대 기준, 메모리에 기록) */
class TempStore<T> {
  private items = new Map<string, { value: T; expiresAt: number }>();
  constructor(
    private ttl: number,
    private now: () => number,
  ) {}
  add(value: T): string {
    const now = this.now();
    // 넣은 순서대로 만료되므로 앞에서부터 지운다. 너무 많이 쌓이면 오래된 것부터 버린다
    for (const [k, v] of this.items) {
      if (v.expiresAt > now && this.items.size < 10_000) break;
      this.items.delete(k);
    }
    const key = newKey();
    this.items.set(key, { value, expiresAt: now + this.ttl });
    return key;
  }
  get(key: unknown): T | undefined {
    const item = typeof key === 'string' ? this.items.get(key) : undefined;
    return item && item.expiresAt > this.now() ? item.value : undefined;
  }
  take(key: unknown): T | undefined {
    const value = this.get(key);
    if (typeof key === 'string') this.items.delete(key);
    return value;
  }
}

/**
 * Google 로그인과 비밀번호 찾기.
 *
 * Google 로그인 순서
 *  1) 앱이 임의의 verifier를 만들고 sha256(verifier)=challenge 를 보내 로그인 주소를 받는다 (start)
 *  2) 브라우저에서 로그인하면 Google이 서버로 돌려보내고, 서버는 일회용 code를 붙여 앱으로 돌려보낸다 (callback)
 *  3) 앱이 code와 verifier를 보내면 로그인·가입·연결한다. code만 가로채서는 쓸 수 없다
 */
export class AccountAuth {
  private pending: TempStore<{ challenge: string; returnTo: string }>;
  private results: TempStore<{ challenge: string; identity: GoogleIdentity }>;
  private signups: TempStore<GoogleIdentity>;

  constructor(
    private db: DB,
    private service: Service,
    private options: AccountAuthOptions,
    private now: () => number = Date.now,
  ) {
    this.pending = new TempStore(GOOGLE_TTL, now);
    this.results = new TempStore(GOOGLE_TTL, now);
    this.signups = new TempStore(SIGNUP_TTL, now);
  }

  /** 앱이 어떤 버튼을 보여 줄지 */
  features() {
    return { google: !!this.options.google, passwordReset: !!this.options.mailer };
  }

  // ---------- Google 로그인 ----------

  private google(): GoogleClient {
    if (!this.options.google) throw new ApiError(503, 'Google 로그인은 아직 준비 중이에요.');
    return this.options.google;
  }

  googleStart(challenge: unknown, returnTo: unknown) {
    const google = this.google();
    if (typeof challenge !== 'string' || !/^[0-9a-f]{64}$/.test(challenge)) {
      throw new ApiError(400, '요청 형식이 올바르지 않습니다.');
    }
    if (typeof returnTo !== 'string' || !this.returnAllowed(returnTo)) {
      throw new ApiError(400, '돌아갈 주소가 올바르지 않습니다.');
    }
    return { url: google.authUrl(this.pending.add({ challenge, returnTo })) };
  }

  /** 로그인 결과를 아무 주소로나 보내지 않도록 우리 앱과 웹 앱만 허용한다 */
  private returnAllowed(url: string): boolean {
    if (/^biblememory:\/{2,3}google-login$/.test(url)) return true;
    if (url === `${this.options.publicUrl}/google-login`) return true;
    return (
      !!this.options.allowDevReturn &&
      /^(exp:\/\/[\w.:-]+\/--\/google-login|http:\/\/localhost(:\d+)?\/google-login)$/.test(url)
    );
  }

  /** Google에서 돌아왔을 때 앱으로 다시 보낼 주소. 알 수 없는 요청이면 null */
  async googleCallback(query: { state?: unknown; code?: unknown }): Promise<string | null> {
    const google = this.google();
    const pending = this.pending.take(query.state);
    if (!pending) return null;
    // code가 없으면 사용자가 Google 화면에서 취소한 것
    if (typeof query.code !== 'string') return `${pending.returnTo}?error=cancelled`;
    try {
      const identity = await google.exchange(query.code);
      return `${pending.returnTo}?code=${this.results.add({ challenge: pending.challenge, identity })}`;
    } catch (e) {
      console.error('[Google 로그인]', (e as Error).message);
      return `${pending.returnTo}?error=failed`;
    }
  }

  private redeem(code: unknown, verifier: unknown): GoogleIdentity {
    const result = this.results.take(code);
    if (!result || typeof verifier !== 'string' || sha256(verifier) !== result.challenge) {
      throw new ApiError(400, EXPIRED);
    }
    return result.identity;
  }

  /** 연결된 계정이 있으면 로그인, 없으면 닉네임을 정하도록 가입표(ticket)를 준다 */
  googleFinish(code: unknown, verifier: unknown) {
    const { sub, email } = this.redeem(code, verifier);
    const linked = this.db.prepare('SELECT id FROM users WHERE google_sub = ?').get(sub) as { id: number } | undefined;
    if (linked) return { status: 'login', ...this.service.startSession(linked.id) } as const;

    // 같은 이메일을 연결해 둔 계정이 있으면 그 계정에 Google을 이어 준다.
    // 이메일이 본인 것인지 확인된 적이 없으면, 남이 미리 등록해 둔 비밀번호일 수 있으므로 지운다 (Google이 주인을 확인해 준 셈).
    const sameEmail = email
      ? (this.db.prepare('SELECT id FROM users WHERE email = ? AND google_sub IS NULL').get(email) as { id: number } | undefined)
      : undefined;
    if (sameEmail) {
      this.db
        .prepare(
          `UPDATE users SET google_sub = ?, email_verified = 1,
             password_hash = CASE WHEN email_verified = 1 THEN password_hash ELSE NULL END
           WHERE id = ?`,
        )
        .run(sub, sameEmail.id);
      return { status: 'login', ...this.service.startSession(sameEmail.id) } as const;
    }
    return { status: 'signup', ticket: this.signups.add({ sub, email }), email } as const;
  }

  /** Google로 처음 온 사용자: 닉네임을 정하고 가입 */
  googleRegister(ticket: unknown, nickname: unknown) {
    const identity = this.signups.get(ticket);
    if (!identity) throw new ApiError(400, EXPIRED);
    if (this.db.prepare('SELECT 1 FROM users WHERE google_sub = ?').get(identity.sub)) {
      throw new ApiError(409, '이미 가입된 Google 계정이에요. 처음부터 다시 로그인해 주세요.');
    }
    // 닉네임이 겹치면 여기서 오류가 나고, 가입표는 남아 다른 닉네임으로 다시 시도할 수 있다
    const session = this.service.register(nickname);
    this.attachGoogle(session.user.id, identity);
    this.signups.take(ticket);
    return { token: session.token, user: this.service.me(session.user.id) };
  }

  /** 지금 로그인한 계정(닉네임만으로 만든 계정 포함)에 Google을 연결 */
  googleLink(userId: number, code: unknown, verifier: unknown) {
    const identity = this.redeem(code, verifier);
    const owner = this.db.prepare('SELECT id, nickname FROM users WHERE google_sub = ?').get(identity.sub) as
      | { id: number; nickname: string }
      | undefined;
    if (owner && owner.id !== userId) {
      throw new ApiError(409, `이 Google 계정은 이미 다른 계정(${owner.nickname})에 연결되어 있어요.`);
    }
    const mine = this.db.prepare('SELECT google_sub FROM users WHERE id = ?').get(userId) as { google_sub: string | null };
    if (mine.google_sub && mine.google_sub !== identity.sub) {
      throw new ApiError(409, '이 계정에는 이미 다른 Google 계정이 연결되어 있어요.');
    }
    this.attachGoogle(userId, identity);
    return this.service.me(userId);
  }

  private attachGoogle(userId: number, { sub, email }: GoogleIdentity) {
    this.db.prepare('UPDATE users SET google_sub = ? WHERE id = ?').run(sub, userId);
    if (!email) return;
    // 이메일이 비어 있으면 채우고(다른 계정이 쓰고 있으면 그대로 둔다), 같은 이메일이면 확인된 것으로 표시
    this.db
      .prepare(
        `UPDATE users SET email = ?1, email_verified = 1
         WHERE id = ?2 AND (email = ?1 OR (email IS NULL AND NOT EXISTS (SELECT 1 FROM users WHERE email = ?1)))`,
      )
      .run(email, userId);
  }

  // ---------- 비밀번호 찾기 ----------

  /**
   * 연결된 이메일로 6자리 인증번호를 보낸다.
   * 가입 여부가 드러나지 않도록 계정이 없거나 너무 자주 요청해도 같은 답을 준다.
   */
  forgotPassword(emailRaw: unknown) {
    const mailer = this.options.mailer;
    if (!mailer) throw new ApiError(503, '비밀번호 찾기는 아직 준비 중이에요.');
    const email = typeof emailRaw === 'string' ? emailRaw.trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError(400, '이메일 형식이 올바르지 않습니다.');

    const answer = { ok: true, minutes: RESET_TTL / MINUTE };
    const user = this.db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: number } | undefined;
    if (!user) return answer;
    const now = this.now();
    const day = kstDate(now);
    const last = this.db.prepare('SELECT sent_at, day, day_count FROM password_resets WHERE user_id = ?').get(user.id) as
      | { sent_at: number; day: string; day_count: number }
      | undefined;
    const sentToday = last?.day === day ? last.day_count : 0;
    if (last && (now - last.sent_at < RESET_COOLDOWN || sentToday >= RESET_MAX_PER_DAY)) return answer;

    const code = String(randomInt(1_000_000)).padStart(6, '0');
    this.db
      .prepare(
        `INSERT INTO password_resets (user_id, email, code_hash, expires_at, tries, sent_at, day, day_count)
         VALUES (?, ?, ?, ?, 0, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET email = excluded.email, code_hash = excluded.code_hash,
           expires_at = excluded.expires_at, tries = 0, sent_at = excluded.sent_at, day = excluded.day, day_count = excluded.day_count`,
      )
      .run(user.id, email, resetHash(user.id, code), now + RESET_TTL, now, day, sentToday + 1);
    // 답하는 데 걸린 시간으로 가입 여부를 알 수 없도록 기다리지 않는다
    mailer.sendResetCode(email, code, RESET_TTL / MINUTE).catch((e) => {
      console.error('[비밀번호 찾기] 메일 보내기 실패:', (e as { code?: string }).code ?? 'unknown');
    });
    return answer;
  }

  /** 인증번호를 확인하고 새 비밀번호로 바꾼 뒤 바로 로그인한다. 이전 기기는 로그아웃된다. */
  resetPassword(emailRaw: unknown, code: unknown, password: unknown) {
    if (typeof password !== 'string' || password.length < 8) {
      throw new ApiError(400, '비밀번호는 8자 이상이어야 합니다.');
    }
    const wrong = new ApiError(400, '인증번호가 맞지 않거나 시간이 지났어요. 확인하거나 새 번호를 받아 주세요.');
    const email = typeof emailRaw === 'string' ? emailRaw.trim().toLowerCase() : '';
    // 번호를 받은 뒤 계정의 이메일이 바뀌었으면 쓸 수 없다
    const row = this.db
      .prepare(
        `SELECT r.user_id, r.code_hash, r.expires_at, r.tries FROM password_resets r
         JOIN users u ON u.id = r.user_id AND u.email = r.email WHERE r.email = ?`,
      )
      .get(email) as { user_id: number; code_hash: string | null; expires_at: number; tries: number } | undefined;
    if (!row?.code_hash || row.expires_at <= this.now() || row.tries >= RESET_MAX_TRIES) throw wrong;
    const given = resetHash(row.user_id, typeof code === 'string' ? code.trim() : '');
    if (!timingSafeEqual(Buffer.from(given), Buffer.from(row.code_hash))) {
      this.db.prepare('UPDATE password_resets SET tries = tries + 1 WHERE user_id = ?').run(row.user_id);
      throw wrong;
    }
    // 하루 횟수 제한은 남겨 두고 번호만 못 쓰게 한다
    this.db.prepare('UPDATE password_resets SET code_hash = NULL WHERE user_id = ?').run(row.user_id);
    this.db
      .prepare('UPDATE users SET password_hash = ?, email_verified = 1 WHERE id = ?')
      .run(hashPassword(password), row.user_id);
    return this.service.startSession(row.user_id);
  }
}

const resetHash = (userId: number, code: string) => sha256(`${userId}:${code}`);
