import { createApp } from './app';
import { openDb } from './db';
import { Service } from './service';

const port = Number(process.env.PORT ?? 4000);
const dbPath = process.env.DB_PATH ?? 'bible-memory.db';

const app = createApp(new Service(openDb(dbPath)));
app.listen(port, () => {
  console.log(`성경 암송 서버 실행 중: http://localhost:${port}  (DB: ${dbPath})`);
});
