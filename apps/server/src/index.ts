import { createServer } from 'node:http';
import { createApp } from './app';
import { BattleManager } from './battle';
import { openDb } from './db';
import { Service } from './service';
import { attachBattleSocket } from './ws';

const port = Number(process.env.PORT ?? 4000);
const dbPath = process.env.DB_PATH ?? 'bible-memory.db';
const devBilling = process.env.BILLING_DEV === '1';

const service = new Service(openDb(dbPath), Date.now, { devBilling });
const server = createServer(createApp(service));
attachBattleSocket(server, service, new BattleManager(service));
server.listen(port, () => {
  console.log(`성경 암송 서버 실행 중: http://localhost:${port}  (DB: ${dbPath}${devBilling ? ', 개발용 결제 켜짐' : ''})`);
});
