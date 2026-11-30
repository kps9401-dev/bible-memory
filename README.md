# 말씀암송 (성경구절 암송 앱)

레벨(Level 1~10)을 올리며 성경 구절을 암송하고, 포인트와 랭킹으로 동기부여하는 앱입니다.

- **1단계:** 자기수련 · Level 1~5 · 포인트 · 랭킹
- **2단계:** 실시간 1:1 · 팀 대결과 포인트 걸기 · 커닝 방지 강화 · 30일 무료 체험 후 구독 · 이메일 계정 연동

## 구성

```
packages/core   채점·레벨·포인트 규칙, 암송 구절 100개 (서버와 앱이 함께 사용)
apps/server     API 서버 (Node + Express + SQLite)
apps/mobile     모바일 앱 (Expo SDK 57 + Expo Router, iOS/Android/웹)
scripts/        구절 데이터 생성 스크립트
```

## 실행

Node 22.13 이상이 필요합니다 (내장 `node:sqlite` 사용).

```bash
npm install
```

```bash
npm run server        # API 서버: http://localhost:4000 (대결: ws://localhost:4000/ws)
```

개발 중 결제 없이 구독을 켜 보려면 `BILLING_DEV=1 npm run server` 로 실행하세요.

```bash
npm run mobile        # Expo 개발 서버 → 휴대폰의 Expo Go로 QR 스캔, 또는 w 키로 웹 실행
```

앱은 개발 서버와 같은 호스트의 4000번 포트로 API를 찾습니다. 다른 주소를 쓰려면
`EXPO_PUBLIC_API_URL=http://서버주소:4000` 을 지정하세요.

```bash
npm test              # core 8개 + server 22개 테스트
```

## 1단계 기능

| 기능 | 내용 |
|---|---|
| 계정 | 닉네임만으로 가입 (기기에 토큰 저장) |
| 자기수련 | 100구절, 5단계(10/15/20/25/30구절), 주제 태그, 상태 필터 |
| 구절 학습 | 전체 보기 → 절반 가리기 → 첫 글자만 → 모두 가리기 |
| 암송 방식 | 순서 맞추기 / 첫 글자 입력(음절 또는 초성) / 전체 타이핑 |
| 연습 | 시간 제한·포인트 없음, 힌트·본문 보기 가능 |
| 암송 인증 | 단계별 최소 방식: 1단계 순서, 2~4단계 첫 글자, 5단계 전체 타이핑 |
| 채점 기준 | 순서 80%, 첫 글자 90%, 전체 95% 이상 (띄어쓰기·문장부호 무시) |
| 시간 제한 | 구절 길이 기반, 레벨이 높을수록 빡빡함. **서버 시계로 판정** |
| 커닝 방지 | 인증·복습·승급 중 앱 전환/홈 버튼/알림창/다른 탭 이동 시 즉시 실패 |
| 복습 | 1·3·7·14·30·60일 간격 반복, 실패 시 처음부터 |
| 승급 시험 | 인증 구절 수 충족(10/25/45/70) 후 무작위 10문제, 80% 통과 → 레벨업 +200P. 이탈 시 시험 전체 실패 |
| 포인트 | 인증 +10, 복습 +3, 승급 +200, 연속 출석 +5×연속일(최대 25) |
| 랭킹 | 전체 / 최근 7일, 내 순위 표시 |
| 대결 | Level 3부터 열리는 안내 화면 (2단계에서 구현) |

채점은 서버에서 다시 하므로, 앱을 조작해도 포인트를 얻을 수 없습니다.

## 성경 본문

개역한글판(1961, 대한성서공회), 저작권 보호기간 만료본.
데이터 출처: [bluesaurel/Korean-Bible-1961-KRV](https://github.com/bluesaurel/Korean-Bible-1961-KRV).
앱 안에 출처를 표시합니다(성명표시권). 배포 전 대한성서공회 공지를 다시 확인하세요.
개역개정판을 쓰려면 대한성서공회의 사용 허락이 필요합니다.

구절 목록을 바꾸려면 `scripts/build_verses.py` 를 수정한 뒤 실행하세요.

```bash
python3 -I scripts/build_verses.py <bible_1961_krv.json 경로>
```

## 2단계 기능

| 기능 | 내용 |
|---|---|
| 랜덤 1:1 대결 | 레이팅(Elo)이 비슷한 상대와 자동 매칭. 오래 기다리면 범위가 넓어짐 |
| 친구·팀 대결 | 6자리 방 코드로 1:1 · 2:2 · 3:3. 방장이 시작 |
| 진행 | 5라운드 3선승. 같은 구절을 동시에 받아 첫 글자 입력. 상대 진행률이 실시간 표시 |
| 라운드 판정 | 1:1은 먼저 정확히 암송한 사람 승. 팀전은 통과 인원이 많은 팀 (같으면 가장 빨리 통과한 팀) |
| 포인트 걸기 | 판돈 Lv.3 20P · Lv.4 50P · Lv.5 100P (최저 레벨 기준). 시작 시 걷고 이긴 팀이 나눠 가짐, 무승부는 반환 |
| 몰수패 | 대결 중 화면 이탈 · 스크린샷 · 연결 끊김 · 기권 → 즉시 몰수패 |
| 커닝 방지 강화 | Android 화면 캡처·녹화 차단, iOS 스크린샷 감지, 붙여넣기 차단, 사람이 칠 수 없는 속도의 정답은 서버가 불인정 |
| 구독 | 가입 후 30일 무료. 이후 1~2단계 구절·복습·랭킹은 무료, 3단계 이상·Level 3+ 승급·대결은 구독 (월 3,900원 / 연 29,000원) |
| 계정 연동 | 이메일·비밀번호 연결 → 새 기기에서 로그인 (이전 기기는 로그아웃됨) |

### 출시 전에 남은 일

- **스토어 결제 연결:** 지금은 서버가 구독 상태를 관리하고, 개발용 결제(`BILLING_DEV=1`)로만 켤 수 있습니다.
  실제 결제는 App Store Connect / Google Play Console에 구독 상품을 등록한 뒤
  `expo-iap` 등으로 결제하고, `POST /api/subscription/purchase` 에서 영수증을 검증하도록 연결해야 합니다.
- **화면 캡처 차단·스크린샷 감지는 실기기에서 확인 필요:** `eas build --profile preview` 로 만든 테스트용 앱으로 확인하세요.
- **Android 화면 분할 감지**는 아직 없습니다 (빠른 입력 검사·시간 제한으로 보완).

## 서버 배포 (Fly.io)

서버는 계속 켜져 있으면서 실시간 대결(WebSocket)을 유지하고, SQLite DB를 디스크에 저장합니다.
그래서 서버리스(Vercel 등)가 아닌 **컨테이너 + 디스크**를 쓰는 Fly.io를 기본으로 설정했습니다.
대결은 서버 메모리에서 진행되므로 **서버는 1대로 운영**합니다 (`fly.toml` 에 설정됨).

처음 한 번 (flyctl 설치: https://fly.io/docs/flyctl/install/ )

```bash
fly auth login
```

```bash
fly launch --no-deploy --copy-config --name bible-memory-api --region nrt
```

```bash
fly volumes create bm_data --region nrt --size 1
```

```bash
fly deploy
```

배포 후 확인: `https://bible-memory-api.fly.dev/api/health` 가 `{"ok":true}` 를 돌려주면 성공입니다.
앱 이름을 바꿨다면 `fly.toml` 의 `app` 과 `apps/mobile/eas.json` 의 `EXPO_PUBLIC_API_URL` 도 같이 바꾸세요.

- 이후 업데이트는 `fly deploy` 한 번이면 됩니다. 재시작 때 대결 중인 사용자는 연결이 끊겨요.
- DB 백업: Fly 볼륨은 매일 스냅샷이 자동 저장됩니다 (`fly volumes snapshots list <볼륨ID>`).
- 운영 모드(`NODE_ENV=production`)에서는 `BILLING_DEV` 를 켜도 무시됩니다.
- 가입·로그인은 IP당 10분에 20회로 제한됩니다.

Render를 쓰려면 저장소를 연결하고 `render.yaml` (Blueprint)로 만드세요. 디스크는 유료 플랜에서만 쓸 수 있습니다.

앱을 운영 서버에 연결해 빌드하려면 (`apps/mobile` 에서):

```bash
npx eas-cli@latest build --profile preview --platform android
```
