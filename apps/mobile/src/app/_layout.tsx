import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider } from '@/lib/auth';
import { colors } from '@/constants/theme';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <StatusBar style="dark" />
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: colors.bg },
            headerTintColor: colors.primary,
            headerTitleStyle: { color: colors.ink, fontWeight: '700' },
            headerShadowVisible: false,
            contentStyle: { backgroundColor: colors.bg },
            headerBackButtonDisplayMode: 'minimal',
          }}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="welcome" options={{ headerShown: false }} />
          <Stack.Screen name="verse/[id]" options={{ title: '구절' }} />
          <Stack.Screen name="drill" options={{ title: '암송', gestureEnabled: false }} />
          <Stack.Screen name="review" options={{ title: '오늘의 복습' }} />
          <Stack.Screen name="promotion" options={{ title: '승급 시험', gestureEnabled: false }} />
          <Stack.Screen name="battle-match" options={{ title: '대결', gestureEnabled: false }} />
          <Stack.Screen name="subscribe" options={{ title: '구독', presentation: 'modal' }} />
        </Stack>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
