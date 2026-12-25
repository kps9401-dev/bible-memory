import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Loading } from '@/components/ui';
import { AuthProvider, useAuth } from '@/lib/auth';
import { colors } from '@/constants/theme';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <StatusBar style="dark" />
        <RootStack />
      </AuthProvider>
    </SafeAreaProvider>
  );
}

/**
 * 로그인 상태를 불러온 뒤에 화면을 그린다.
 * 로그인 전에는 환영 화면만, 로그인 후에는 나머지 화면만 열린다
 * (링크로 바로 들어오거나 웹에서 새로고침해도 안전).
 */
function RootStack() {
  const { ready, me } = useAuth();
  if (!ready) return <Loading />;
  const signedIn = !!me;
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.bg },
        headerTintColor: colors.primary,
        headerTitleStyle: { color: colors.ink, fontWeight: '700' },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.bg },
        headerBackButtonDisplayMode: 'minimal',
      }}>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="verse/[id]" options={{ title: '구절' }} />
        <Stack.Screen name="explain" options={{ title: '구절 설명', presentation: 'modal' }} />
        <Stack.Screen name="drill" options={{ title: '암송', gestureEnabled: false }} />
        <Stack.Screen name="review" options={{ title: '오늘의 복습' }} />
        <Stack.Screen name="promotion" options={{ title: '승급 시험', gestureEnabled: false }} />
        <Stack.Screen name="battle-match" options={{ title: '대결', gestureEnabled: false }} />
        <Stack.Screen name="quiz-play" options={{ title: '성경퀴즈', gestureEnabled: false }} />
        <Stack.Screen name="quiz-ranking" options={{ title: '퀴즈왕 순위' }} />
        <Stack.Screen name="quiz-battle" options={{ title: '퀴즈 대결' }} />
        <Stack.Screen name="subscribe" options={{ title: '구독', presentation: 'modal' }} />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="welcome" options={{ headerShown: false }} />
      </Stack.Protected>
      {/* Google에서 돌아오는 화면: 로그인 전(로그인·가입)과 후(계정 연결) 모두 열린다 */}
      <Stack.Screen name="google-login" options={{ headerShown: false }} />
    </Stack>
  );
}
