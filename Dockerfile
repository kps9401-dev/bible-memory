# 말씀암송: API 서버(Express + WebSocket + SQLite) + 웹 앱

# ---- 1단계: 웹 앱 빌드 (Expo web export) ----
FROM node:22-slim AS web
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY apps/server/package.json apps/server/
COPY apps/mobile/package.json apps/mobile/
RUN npm ci --no-audit --no-fund
COPY packages/core packages/core
COPY apps/mobile apps/mobile
# 공개 웹 앱에서는 테스트용 서버 주소 설정을 숨긴다
RUN cd apps/mobile && CI=1 EXPO_PUBLIC_RELEASE=1 npx expo export --platform web --output-dir dist

# ---- 2단계: 실행 이미지 (서버 의존성만) ----
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY apps/server/package.json apps/server/
RUN npm ci --omit=dev -w @bm/server -w @bm/core --no-audit --no-fund

COPY packages/core packages/core
COPY apps/server/src apps/server/src
COPY apps/server/tsconfig.json apps/server/
COPY --from=web /app/apps/mobile/dist /app/web

# DB는 /data 볼륨(디스크)에, 웹 앱은 /app/web 에서 제공
ENV PORT=8080 DB_PATH=/data/bible-memory.db WEB_DIR=/app/web
RUN mkdir -p /data
EXPOSE 8080

CMD ["node_modules/.bin/tsx", "apps/server/src/index.ts"]
