// 스토어 등록에 필요한 공개 페이지: 개인정보처리방침(/privacy), 계정 삭제 안내(/account-deletion)
// 문의처는 환경 변수 CONTACT_EMAIL, 운영자 이름은 OPERATOR_NAME (fly.toml)

const EFFECTIVE_DATE = '2026년 12월 25일';

function layout(title: string, body: string) {
  return `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · 말씀 FIT</title>
<style>
body{font-family:-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Noto Sans KR",sans-serif;max-width:720px;margin:0 auto;padding:24px 20px 64px;line-height:1.7;color:#2b2620;background:#F6F1E7}
h1{font-size:24px}h2{font-size:18px;margin-top:32px}table{border-collapse:collapse;width:100%;font-size:14px}
td,th{border:1px solid #d9cfbd;padding:8px;text-align:left;vertical-align:top}th{background:#efe6d6}
.muted{color:#7a6f60;font-size:14px}
</style></head><body>${body}</body></html>`;
}

function contact(email: string | undefined, operator: string | undefined) {
  const who = escape(operator || '말씀 FIT 운영자');
  return email ? `${who} · <a href="mailto:${escape(email)}">${escape(email)}</a>` : who;
}

export function privacyPage(email?: string, operator?: string) {
  return layout(
    '개인정보처리방침',
    `<h1>말씀 FIT(성경암송, 이전 이름 MEMORA) 개인정보처리방침</h1>
<p class="muted">시행일: ${EFFECTIVE_DATE}</p>
<p>말씀 FIT(이하 "앱")은 성경 구절 암송을 돕는 서비스입니다. 앱은 서비스 제공에 꼭 필요한 정보만 처리하며, 광고나 마케팅에 쓰거나 제3자에게 판매하지 않습니다.</p>

<h2>1. 처리하는 정보와 목적</h2>
<table>
<tr><th>정보</th><th>목적</th><th>필수 여부</th></tr>
<tr><td>닉네임</td><td>계정 식별, 랭킹·대결에서 표시</td><td>필수</td></tr>
<tr><td>이메일, 비밀번호(복원할 수 없게 암호화해 저장)</td><td>다른 기기에서 로그인, 비밀번호 재설정 인증번호 발송</td><td>선택 (프로필에서 연결할 때만)</td></tr>
<tr><td>Google 계정의 이메일과 고유 번호 (Google 비밀번호·이름·사진·연락처는 받지 않음)</td><td>Google 계정으로 로그인</td><td>선택 (Google 로그인을 쓸 때만)</td></tr>
<tr><td>비밀번호 재설정 인증번호(암호화한 값)</td><td>비밀번호 재설정 때 본인 확인 (10분 동안만 유효)</td><td>비밀번호 찾기를 쓸 때만</td></tr>
<tr><td>암송 기록(진도, 정답률, 포인트, 레벨, 복습 일정), 성경퀴즈 기록(풀이·점수), 대결 기록, 레이팅</td><td>학습 기능, 채점, 랭킹, 대결 매칭</td><td>필수</td></tr>
<tr><td>음성 암송 때 받아 적은 글자</td><td>암송 정확도 채점 (채점 결과만 저장, 녹음은 저장하지 않음)</td><td>음성 암송을 쓸 때만</td></tr>
<tr><td>접속 IP 주소</td><td>가입·로그인 반복 시도 차단 (서버 메모리에 10분간만 보관, 저장하지 않음)</td><td>자동 처리</td></tr>
<tr><td>로그인 토큰</td><td>로그인 유지 (기기 안에 저장, 서버에는 암호화한 값만 보관)</td><td>필수</td></tr>
</table>

<h2>2. 마이크와 음성 인식</h2>
<p>음성 암송을 쓸 때만 마이크 권한을 요청합니다. 소리는 기기에 내장된 음성 인식기(Android는 Google 음성 인식, iOS는 Apple 음성 인식)가 글자로 바꾸며, 이 과정은 각 기기 제조사의 정책을 따릅니다. 앱 서버는 녹음 파일을 받지 않고, 받아 적은 글자만 채점에 사용합니다.</p>

<h2>3. 보관 기간과 파기</h2>
<p>정보는 회원 탈퇴 때까지 보관하며, 탈퇴하면 계정과 모든 기록을 즉시 지웁니다. 서버의 자동 백업(디스크 스냅샷)에 남은 사본은 최대 5일 안에 순차적으로 삭제됩니다.</p>

<h2>4. 회원 탈퇴(계정 삭제)</h2>
<p>앱의 <b>내 정보 탭 → 회원 탈퇴</b>에서 언제든 직접 삭제할 수 있습니다. 앱을 쓸 수 없는 경우의 방법은 <a href="/account-deletion">계정 삭제 안내</a>를 참고해 주세요.</p>

<h2>5. 제3자 제공과 처리 위탁</h2>
<p>정보를 제3자에게 제공하지 않습니다. 서버 운영을 위해 아래 업체의 서비스를 이용합니다.</p>
<table>
<tr><th>업체</th><th>위탁 업무</th><th>위치</th></tr>
<tr><td>Fly.io, Inc.</td><td>서버·데이터베이스 호스팅</td><td>일본 도쿄 데이터센터</td></tr>
<tr><td>Google LLC</td><td>Google 계정 로그인, 비밀번호 재설정 메일 발송(받는 사람 이메일과 인증번호)</td><td>미국 등 Google 데이터센터</td></tr>
</table>
<p class="muted">국외 이전 항목: 위 1번의 정보 전체 / 이전 방법: 앱 사용 시 암호화된 네트워크(HTTPS)로 전송 / 보관 기간: 3번과 같음. 국외 이전을 원하지 않으시면 회원 탈퇴로 거부할 수 있으나, 이 경우 서비스를 이용할 수 없습니다.</p>

<h2>6. 이용자의 권리</h2>
<p>이용자는 언제든 자신의 정보를 조회(내 정보 탭)하거나, 정정·삭제·처리 정지를 요청할 수 있습니다. 아래 문의처로 연락해 주시면 지체 없이 처리합니다.</p>

<h2>7. 아동의 개인정보</h2>
<p>만 14세 미만 아동은 법정대리인의 동의를 받아 이용해 주세요. 동의 없이 가입한 사실을 알게 되면 해당 계정을 삭제합니다.</p>

<h2>8. 안전성 확보 조치</h2>
<p>모든 통신은 HTTPS로 암호화하며, 비밀번호와 로그인 토큰은 복원할 수 없는 방식으로 암호화해 저장합니다.</p>

<h2>9. 개인정보 보호책임자 및 문의처</h2>
<p>${contact(email, operator)}</p>

<h2>10. 변경</h2>
<p>이 방침이 바뀌면 이 페이지와 앱 안에서 알려 드립니다.</p>`,
  );
}

export function accountDeletionPage(email?: string, operator?: string) {
  return layout(
    '계정 삭제 안내',
    `<h1>말씀 FIT(성경암송, 이전 이름 MEMORA) 계정 삭제 안내</h1>
<h2>앱에서 직접 삭제 (바로 처리)</h2>
<ol>
<li>말씀 FIT 앱을 열고 <b>내 정보</b> 탭으로 갑니다.</li>
<li>아래쪽 <b>회원 탈퇴</b>를 누릅니다.</li>
<li>비밀번호를 만든 계정은 비밀번호를 입력하고 <b>계정 영구 삭제</b>를 누릅니다.</li>
</ol>
<h2>앱을 쓸 수 없는 경우</h2>
<p>아래 문의처로 <b>닉네임</b>과(이메일을 연결했다면) <b>연결한 이메일</b>을 적어 삭제를 요청해 주세요. 본인 확인 후 7일 안에 삭제하고 알려 드립니다.</p>
<p>${contact(email, operator)}</p>
<h2>삭제되는 정보</h2>
<p>닉네임, 이메일·비밀번호, Google 계정 연결 정보, 레벨·포인트, 암송 진도와 복습 기록, 시도 기록, 승급 시험 기록, 성경퀴즈 기록, 대결 참가 기록이 모두 즉시 삭제되며 되돌릴 수 없습니다. 함께 대결한 상대방의 기록에서도 이 계정의 참가 정보가 지워집니다. 서버 자동 백업에 남은 사본은 최대 5일 안에 삭제됩니다. 따로 보관하는 정보는 없습니다.</p>
<p class="muted"><a href="/privacy">개인정보처리방침</a></p>`,
  );
}

/** Google 로그인 화면을 너무 오래 열어 두었거나, 이미 끝난 주소를 다시 열었을 때 */
export function loginExpiredPage() {
  return layout(
    '로그인 시간 지남',
    `<h1>로그인 시간이 지났어요</h1>
<p>말씀 FIT 앱(또는 <a href="/">웹 앱</a>)으로 돌아가 <b>Google로 계속하기</b>를 다시 눌러 주세요.</p>`,
  );
}

function escape(s: string) {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
