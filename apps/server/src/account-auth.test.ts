import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { AccountAuth, type GoogleIdentity } from './account-auth';
import { createApp } from './app';
import { openDb } from './db';
import { readIdToken } from './google';
import { ApiError, Service } from './service';

const MINUTE = 60 * 1000;
const RETURN_TO = 'biblememory://google-login';
const verifier = 'v'.repeat(64);
const challenge = createHash('sha256').update(verifier).digest('hex');
const status = (code: number) => (e: unknown) => e instanceof ApiError && e.status === code;

function setup() {
  let t = Date.UTC(2026, 11, 25, 1, 0, 0);
  const db = openDb(':memory:');
  const svc = new Service(db, () => t);
  const mails: { to: string; code: string }[] = [];
  const auth = new AccountAuth(
    db,
    svc,
    {
      publicUrl: 'https://app.example',
      google: {
        authUrl: (state) => `https://google.example/?state=${state}`,
        // 테스트에서는 Google이 준 code 자체가 사용자 정보
        exchange: async (code) => JSON.parse(code) as GoogleIdentity,
      },
      mailer: { sendResetCode: async (to, code) => void mails.push({ to, code }) },
    },
    () => t,
  );
  /** Google 화면까지 다녀와 앱이 받는 일회용 code */
  const google = async (sub: string, email: string | null) => {
    const state = new URL(auth.googleStart(challenge, RETURN_TO).url).searchParams.get('state');
    const back = await auth.googleCallback({ state, code: JSON.stringify({ sub, email }) });
    assert.ok(back?.startsWith(`${RETURN_TO}?code=`));
    return back!.split('code=')[1];
  };
  return { db, svc, auth, mails, google, advance: (ms: number) => (t += ms) };
}

test('Google 가입: 닉네임을 정하면 계정이 생기고, 다음부터는 바로 로그인', async () => {
  const { svc, auth, google } = setup();
  svc.register('이미있음');
  const first = auth.googleFinish(await google('g1', 'new@example.com'), verifier);
  assert.equal(first.status, 'signup');
  if (first.status !== 'signup') return;
  // 닉네임이 겹쳐도 같은 가입표로 다시 시도할 수 있다
  assert.throws(() => auth.googleRegister(first.ticket, '이미있음'), status(409));
  const { token, user } = auth.googleRegister(first.ticket, '새사람');
  assert.equal(svc.authenticate(token), user.id);
  assert.deepEqual([user.email, user.googleLinked, user.hasPassword], ['new@example.com', true, false]);
  assert.throws(() => auth.googleRegister(first.ticket, '또가입'), status(400));

  const kicked: number[] = [];
  svc.onSessionRevoked((id) => kicked.push(id));
  const again = auth.googleFinish(await google('g1', 'new@example.com'), verifier);
  assert.equal(again.status, 'login');
  assert.ok(again.status === 'login' && again.user.id === user.id);
  assert.deepEqual(kicked, [user.id]); // 이전 기기는 로그아웃
  assert.throws(() => svc.authenticate(token), status(401));
  // 비밀번호가 없는 계정은 비밀번호 없이 탈퇴할 수 있다
  assert.deepEqual(svc.deleteAccount(user.id, undefined), { ok: true });
});

test('닉네임 계정에 Google 연결: 새 기기에서 원래 계정으로 들어온다', async () => {
  const { svc, auth, google } = setup();
  const me = svc.register('닉네임만').user;
  const other = svc.register('다른사람').user;
  const linked = auth.googleLink(me.id, await google('g1', 'me@example.com'), verifier);
  assert.deepEqual([linked.googleLinked, linked.email], [true, 'me@example.com']);
  const login = auth.googleFinish(await google('g1', 'me@example.com'), verifier);
  assert.ok(login.status === 'login' && login.user.id === me.id);

  const taken = await google('g1', 'me@example.com');
  assert.throws(() => auth.googleLink(other.id, taken, verifier), status(409));
  const second = await google('g2', 'x@example.com');
  assert.throws(() => auth.googleLink(me.id, second, verifier), status(409));
  // 이메일을 다른 계정이 쓰고 있으면 Google만 연결하고 이메일은 비워 둔다
  assert.equal(auth.googleLink(other.id, await google('g3', 'me@example.com'), verifier).email, null);
});

test('같은 이메일 계정으로 Google 로그인: 확인 안 된 비밀번호는 지우고, 확인된 비밀번호는 남긴다', async () => {
  const { svc, auth, mails, google } = setup();
  const a = svc.register('확인안됨').user;
  svc.linkAccount(a.id, 'a@example.com', 'password123');
  const inA = auth.googleFinish(await google('ga', 'a@example.com'), verifier);
  assert.ok(inA.status === 'login' && inA.user.id === a.id && !inA.user.hasPassword);
  assert.throws(() => svc.login('a@example.com', 'password123'), status(401));

  const b = svc.register('확인됨').user;
  svc.linkAccount(b.id, 'b@example.com', 'password123');
  auth.forgotPassword('b@example.com');
  auth.resetPassword('b@example.com', mails[0].code, 'new-password');
  const inB = auth.googleFinish(await google('gb', 'b@example.com'), verifier);
  assert.ok(inB.status === 'login' && inB.user.id === b.id && inB.user.hasPassword);

  // Google이 확인하지 않은 이메일로는 남의 계정에 들어갈 수 없다
  const c = svc.register('이메일만').user;
  svc.linkAccount(c.id, 'c@example.com', 'password123');
  assert.equal(auth.googleFinish(await google('gc', null), verifier).status, 'signup');
});

test('Google 로그인 보호: 다른 주소로 돌려보내지 않고, code는 한 번만, verifier가 맞아야 쓴다', async () => {
  const { auth, google, advance } = setup();
  for (const bad of ['https://evil.example/google-login', 'biblememory://google-login.evil', 'exp://1.2.3.4:8081/--/google-login', 'http://localhost:8081/google-login', undefined]) {
    assert.throws(() => auth.googleStart(challenge, bad), status(400));
  }
  assert.ok(auth.googleStart(challenge, 'https://app.example/google-login').url);
  assert.throws(() => auth.googleStart('short', RETURN_TO), status(400));

  const stolen = await google('g1', null);
  assert.throws(() => auth.googleFinish(stolen, 'wrong'), status(400));
  assert.throws(() => auth.googleFinish(stolen, verifier), status(400)); // 틀리면 code도 버린다
  const late = await google('g1', null);
  advance(11 * MINUTE);
  assert.throws(() => auth.googleFinish(late, verifier), status(400));

  assert.equal(await auth.googleCallback({ state: 'unknown', code: '{}' }), null);
  const state = () => new URL(auth.googleStart(challenge, RETURN_TO).url).searchParams.get('state');
  assert.equal(await auth.googleCallback({ state: state(), error: 'access_denied' } as never), `${RETURN_TO}?error=cancelled`);
  assert.equal(await auth.googleCallback({ state: state(), code: 'not json' }), `${RETURN_TO}?error=failed`);
});

test('Google ID 토큰: 발급자·대상·만료를 확인하고, 확인된 이메일만 쓴다', () => {
  const now = Date.UTC(2026, 11, 25);
  const make = (over: object) => {
    const claims = { iss: 'https://accounts.google.com', aud: 'cid', exp: now / 1000 + 60, sub: '1', email: 'A@Example.com', email_verified: true, ...over };
    return `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;
  };
  assert.deepEqual(readIdToken(make({}), 'cid', now), { sub: '1', email: 'a@example.com' });
  assert.equal(readIdToken(make({ email_verified: false }), 'cid', now).email, null);
  for (const bad of [{ iss: 'https://evil.example' }, { aud: 'other' }, { exp: now / 1000 - 1 }, { sub: '' }]) {
    assert.throws(() => readIdToken(make(bad), 'cid', now));
  }
});

test('비밀번호 찾기: 인증번호로 새 비밀번호를 정하고 바로 로그인', () => {
  const { svc, auth, mails, advance } = setup();
  const { token, user } = svc.register('잊은사람');
  svc.linkAccount(user.id, 'forgot@example.com', 'old-password');
  const sent = auth.forgotPassword(' Forgot@Example.com ');
  assert.deepEqual(auth.forgotPassword('nobody@example.com'), sent); // 가입 여부를 드러내지 않는다
  assert.equal(mails.length, 1);
  assert.match(mails[0].code, /^\d{6}$/);

  assert.throws(() => auth.resetPassword('forgot@example.com', mails[0].code, 'short'), status(400));
  const reset = auth.resetPassword('forgot@example.com', mails[0].code, 'new-password');
  assert.equal(svc.authenticate(reset.token), user.id);
  assert.throws(() => svc.authenticate(token), status(401));
  assert.throws(() => svc.login('forgot@example.com', 'old-password'), status(401));
  assert.throws(() => auth.resetPassword('forgot@example.com', mails[0].code, 'again-password'), status(400));

  // 시간이 지난 번호는 쓸 수 없다
  advance(2 * MINUTE);
  auth.forgotPassword('forgot@example.com');
  advance(10 * MINUTE);
  assert.throws(() => auth.resetPassword('forgot@example.com', mails[1].code, 'new-password'), status(400));
  svc.deleteAccount(user.id, 'new-password'); // 인증번호 기록이 있어도 탈퇴할 수 있다
});

test('비밀번호 찾기 제한: 5번 틀리면 번호 폐기, 1분 간격, 하루 5번', () => {
  const { svc, auth, mails, advance } = setup();
  const { user } = svc.register('공격대상');
  svc.linkAccount(user.id, 'target@example.com', 'old-password');
  auth.forgotPassword('target@example.com');
  auth.forgotPassword('target@example.com');
  assert.equal(mails.length, 1);
  const wrong = mails[0].code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) {
    assert.throws(() => auth.resetPassword('target@example.com', wrong, 'new-password'), status(400));
  }
  assert.throws(() => auth.resetPassword('target@example.com', mails[0].code, 'new-password'), status(400));
  for (let i = 0; i < 8; i++) {
    advance(2 * MINUTE);
    auth.forgotPassword('target@example.com');
  }
  assert.equal(mails.length, 5);

  // 번호를 받은 뒤 이메일을 바꾸면 그 번호는 쓸 수 없다
  svc.linkAccount(user.id, 'changed@example.com', 'old-password');
  assert.throws(() => auth.resetPassword('target@example.com', mails[4].code, 'new-password'), status(400));
});

test('HTTP: 키가 없으면 꺼진 것으로 알리고, 있으면 Google에서 앱으로 돌려보낸다', async () => {
  const { svc, auth } = setup();
  const servers = [createServer(createApp(svc)), createServer(createApp(svc, { accountAuth: auth }))];
  const [off, on] = await Promise.all(
    servers.map(async (s) => {
      await new Promise<void>((r) => s.listen(0, r));
      return `http://localhost:${(s.address() as AddressInfo).port}/api/auth`;
    }),
  );
  const post = (url: string, body: object) =>
    fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    assert.deepEqual(await (await fetch(`${off}/options`)).json(), { google: false, passwordReset: false });
    assert.deepEqual(await (await fetch(`${on}/options`)).json(), { google: true, passwordReset: true });

    const { url } = (await (await post(`${on}/google/start`, { challenge, returnTo: RETURN_TO })).json()) as { url: string };
    const state = new URL(url).searchParams.get('state')!;
    const query = new URLSearchParams({ state, code: JSON.stringify({ sub: 'g9', email: null }) });
    const back = await fetch(`${on}/google/callback?${query}`, { redirect: 'manual' });
    assert.equal(back.status, 302);
    const code = new URL(back.headers.get('location')!).searchParams.get('code');
    const done = (await (await post(`${on}/google/finish`, { code, verifier })).json()) as { status: string };
    assert.equal(done.status, 'signup');
    assert.equal((await fetch(`${on}/google/callback?${query}`)).status, 400); // 같은 주소를 다시 열면 안내 화면
    assert.equal((await post(`${on}/google/link`, { code, verifier })).status, 401);
  } finally {
    for (const s of servers) s.close();
  }
});
