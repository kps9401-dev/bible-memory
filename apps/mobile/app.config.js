// app.json 설정에 빌드 종류별 설정을 더한다.
// 테스트용 빌드는 PC에서 켠 서버(http://192.168.x.x:4000)에 접속할 수 있도록 HTTP를 허용하고,
// 정식 출시 빌드(APP_VARIANT=production)는 HTTPS만 허용한다.
module.exports = ({ config }) => {
  const production = process.env.APP_VARIANT === 'production';
  return {
    ...config,
    plugins: [
      ...config.plugins,
      ['expo-build-properties', { android: { usesCleartextTraffic: !production } }],
    ],
  };
};
