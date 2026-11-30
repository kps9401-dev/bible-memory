# 말씀암송 API 서버 (Express + WebSocket + SQLite)
FROM node:22-slim

WORKDIR /app
ENV NODE_ENV=production

# 서버와 공통 패키지(core)의 의존성만 설치 (모바일 앱 제외)
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY apps/server/package.json apps/server/
RUN npm ci --omit=dev -w @bm/server -w @bm/core --no-audit --no-fund

COPY packages/core packages/core
COPY apps/server/src apps/server/src
COPY apps/server/tsconfig.json apps/server/

# DB는 /data 볼륨(디스크)에 저장
ENV PORT=8080 DB_PATH=/data/bible-memory.db
RUN mkdir -p /data
EXPOSE 8080

CMD ["node_modules/.bin/tsx", "apps/server/src/index.ts"]
