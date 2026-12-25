import type { GoogleClient, GoogleIdentity } from './account-auth';

/**
 * Google 로그인 (OAuth 2.0 웹 서버 방식).
 * 비밀 키는 서버에만 두고, 앱·웹은 서버가 만든 주소를 브라우저로 열기만 한다.
 */
export function createGoogleClient(clientId: string, clientSecret: string, redirectUri: string): GoogleClient {
  return {
    authUrl(state) {
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'openid email',
        state,
        prompt: 'select_account',
      });
      return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
    },
    async exchange(code) {
      const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const data = (await res.json().catch(() => ({}))) as { id_token?: string; error?: string };
      if (!res.ok || !data.id_token) throw new Error(`Google 토큰 교환 실패: ${res.status} ${data.error ?? ''}`);
      return readIdToken(data.id_token, clientId);
    },
  };
}

/**
 * ID 토큰에서 사용자 정보를 꺼낸다.
 * 토큰을 Google에서 HTTPS로 직접 받았으므로 서명 대신 발급자·대상·만료만 확인한다.
 */
export function readIdToken(idToken: string, clientId: string, now = Date.now()): GoogleIdentity {
  const claims = JSON.parse(Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString('utf8')) as Record<string, unknown>;
  const issuerOk = claims.iss === 'https://accounts.google.com' || claims.iss === 'accounts.google.com';
  if (!issuerOk || claims.aud !== clientId || typeof claims.exp !== 'number' || claims.exp * 1000 < now) {
    throw new Error('Google ID 토큰이 올바르지 않습니다.');
  }
  if (typeof claims.sub !== 'string' || !claims.sub) throw new Error('Google ID 토큰에 사용자 정보가 없습니다.');
  // Google이 본인 것으로 확인한 이메일만 쓴다
  const email = claims.email_verified === true && typeof claims.email === 'string' ? claims.email.toLowerCase() : null;
  return { sub: claims.sub, email };
}
