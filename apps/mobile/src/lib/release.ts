/**
 * 사용자에게 공개하는 빌드인지.
 * 스토어 앱은 eas.json production 프로필, 배포된 웹 앱은 Dockerfile에서 EXPO_PUBLIC_RELEASE=1 로 켠다.
 * 테스트용 화면(서버 주소 설정 등)은 모두 이 값을 보고 숨긴다.
 */
export const RELEASE_BUILD = process.env.EXPO_PUBLIC_RELEASE === '1';
