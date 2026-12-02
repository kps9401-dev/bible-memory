import type { Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import type { BattleManager } from './battle';
import type { Service } from './service';

/** /ws?token=... 로 접속하는 대결용 WebSocket */
export function attachBattleSocket(server: Server, service: Service, manager: BattleManager) {
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
  const alive = new WeakMap<WebSocket, boolean>();
  const byUser = new Map<number, Set<WebSocket>>();

  // 다른 기기에서 새로 로그인하면, 이전 기기의 대결 연결을 끊는다
  const offRevoked = service.onSessionRevoked((userId) => {
    for (const ws of byUser.get(userId) ?? []) ws.close(4001, 'session_revoked');
  });

  wss.on('connection', (ws, req) => {
    const token = new URL(req.url ?? '', 'http://x').searchParams.get('token') ?? undefined;
    let userId: number;
    try {
      userId = service.authenticate(token);
    } catch {
      ws.close(4001, 'unauthorized');
      return;
    }
    alive.set(ws, true);
    const mine = byUser.get(userId) ?? new Set<WebSocket>();
    mine.add(ws);
    byUser.set(userId, mine);
    ws.on('pong', () => alive.set(ws, true));
    const conn = manager.connect(userId, (msg) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
    });
    ws.on('message', (data) => {
      let msg: unknown;
      try {
        msg = JSON.parse(String(data));
      } catch {
        return;
      }
      manager.handle(conn, msg);
    });
    ws.on('close', () => {
      mine.delete(ws);
      if (!mine.size) byUser.delete(userId);
      manager.disconnect(conn);
    });
  });

  // 끊어진 연결 정리(30초마다 ping) + 대기열 매칭 범위 넓히기(2초마다)
  const ping = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.get(ws)) {
        ws.terminate();
        continue;
      }
      alive.set(ws, false);
      ws.ping();
    }
  }, 30000);
  const tick = setInterval(() => manager.tick(), 2000);
  wss.on('close', () => {
    clearInterval(ping);
    clearInterval(tick);
    offRevoked();
    manager.dispose();
  });
  return wss;
}
