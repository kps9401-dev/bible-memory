import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { createApp } from './app';
import { BattleManager } from './battle';
import { openDb } from './db';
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
const service = new Service(db, Date.now, { devBilling });
const server = createServer(createApp(service, { trustProxy: production }));
const wss = attachBattleSocket(server, service, new BattleManager(service));

server.listen(port, () => {
  console.log(
    `성경 암송 서버 실행 중: port ${port} (DB: ${dbPath}, ${production ? '운영' : '개발'} 모드${devBilling ? ', 개발용 결제 켜짐' : ''})`,
  );
  if (!production) {
    // 같은 와이파이의 휴대폰에서 접속할 주소 안내
    const ips = Object.values(networkInterfaces())
      .flat()
      .filter((n) => n && n.family === 'IPv4' && !n.internal)
      .map((n) => n!.address);
    for (const ip of ips) {
      const typed = port === 4000 ? ip : `${ip}:${port}`;
      console.log(`  휴대폰 앱의 서버 주소에 입력: ${typed}  (= http://${ip}:${port})`);
    }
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
