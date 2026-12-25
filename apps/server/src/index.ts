import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join, resolve } from 'node:path';
import { AccountAuth } from './account-auth';
import { createApp } from './app';
import { BattleManager, quizGame } from './battle';
import { openDb } from './db';
import { createGoogleClient } from './google';
import { createGmailMailer } from './mailer';
import { Service } from './service';
import { attachBattleSocket } from './ws';

const production = process.env.NODE_ENV === 'production';
const port = Number(process.env.PORT ?? 4000);
const dbPath = process.env.DB_PATH ?? 'bible-memory.db';

// 개발용 결제(결제 없이 구독 활성화)는 운영 서버에서 절대 켜지지 않게 한다
let devBilling = process.env.BILLING_DEV === '1' || process.argv.includes('--dev-billing');
if (production && devBilling) {
  console.warn('[경고] 운영 모드에서는 BILLING_DEV를 무시합니다.');
  devBilling = false;
}

const db = openDb(dbPath);
// 스토어 결제를 붙이기 전까지는 모든 기능을 무료로 연다 (fly.toml FREE_ACCESS=1)
const freeAccess = process.env.FREE_ACCESS === '1';
const service = new Service(db, Date.now, { devBilling, freeAccess });

// Google 로그인·비밀번호 찾기: 키가 등록돼 있을 때만 켜진다 (등록 방법은 README)
const secret = (name: string) => process.env[name]?.replace(/\s+/g, '') || undefined; // 붙여 넣을 때 섞인 공백 제거
const publicUrl = (process.env.PUBLIC_URL ?? `http://localhost:${port}`).replace(/\/$/, '');
const googleId = secret('GOOGLE_CLIENT_ID');
const googleSecret = secret('GOOGLE_CLIENT_SECRET');
const gmailAddress = secret('GMAIL_ADDRESS');
const gmailPassword = secret('GMAIL_APP_PASSWORD');
const accountAuth = new AccountAuth(db, service, {
  google:
    googleId && googleSecret
      ? createGoogleClient(googleId, googleSecret, `${publicUrl}/api/auth/google/callback`)
      : undefined,
  mailer: gmailAddress && gmailPassword ? createGmailMailer(gmailAddress, gmailPassword) : undefined,
  publicUrl,
  allowDevReturn: !production,
});
// 웹 앱 빌드(npm run web:build)가 있으면 같은 주소에서 함께 제공
const webDir = process.env.WEB_DIR ?? resolve(__dirname, '../../mobile/dist');
const hasWeb = existsSync(join(webDir, 'index.html'));
const server = createServer(createApp(service, {
    trustProxy: production,
    accountAuth,
    webDir: hasWeb ? webDir : undefined,
    contact: { email: process.env.CONTACT_EMAIL, operator: process.env.OPERATOR_NAME },
  }),);
const wss = attachBattleSocket(server, service, new BattleManager(service), new BattleManager(service, {}, quizGame(service.quiz)));

server.listen(port, () => {
  console.log(
    `성경 암송 서버 실행 중: port ${port} (DB: ${dbPath}, ${production ? '운영' : '개발'} 모드${devBilling ? ', 개발용 결제 켜짐' : ''}${freeAccess ? ', 전체 무료' : ''})`,
  );
  const { google, passwordReset } = accountAuth.features();
  console.log(`Google 로그인: ${google ? '켜짐' : '꺼짐'} · 비밀번호 찾기: ${passwordReset ? '켜짐' : '꺼짐'}`);
  if (!production) {
    // 같은 와이파이의 휴대폰에서 접속할 주소 안내
    const ips = Object.values(networkInterfaces())
      .flat()
      .filter((n) => n && n.family === 'IPv4' && !n.internal)
      .map((n) => n!.address);
    for (const ip of ips) {
      const typed = port === 4000 ? ip : `${ip}:${port}`;
      console.log(`  휴대폰 앱의 서버 주소에 입력: ${typed}  (= http://${ip}:${port})`);
      if (hasWeb) console.log(`  아이패드·PC 브라우저로 열기: http://${ip}:${port}`);
    }
    if (!hasWeb) console.log('  (웹 앱을 함께 열려면 먼저 npm run web:build 를 실행하세요)');
  }
});

// 배포·재시작 시 정상 종료: 새 연결을 받지 않고, 대결 연결을 닫고, DB를 닫는다
let closing = false;
function shutdown(signal: string) {
  if (closing) return;
  closing = true;
  console.log(`${signal} 수신: 서버를 종료합니다.`);
  for (const ws of wss.clients) ws.close(1012, 'server restart');
  wss.close();
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 10000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
