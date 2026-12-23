import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { Text } from 'react-native';
import { Loading } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { colors } from '@/constants/theme';

const icon = (emoji: string) =>
  function TabIcon({ focused }: { focused: boolean }) {
    return <Text style={{ fontSize: 20, opacity: focused ? 1 : 0.45 }}>{emoji}</Text>;
  };

export default function TabLayout() {
  const { ready, me } = useAuth();
  if (!ready) return <Loading />;
  if (!me) return <Redirect href="/welcome" />;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.inkSoft,
        tabBarStyle: { backgroundColor: colors.card, borderTopColor: colors.line },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
      }}>
      <Tabs.Screen name="index" options={{ title: '홈', tabBarIcon: icon('🏠') }} />
      <Tabs.Screen name="train" options={{ title: '자기수련', tabBarIcon: icon('📖') }} />
      <Tabs.Screen name="quiz" options={{ title: '성경퀴즈', tabBarIcon: icon('💡') }} />
      <Tabs.Screen name="battle" options={{ title: '대결', tabBarIcon: icon('⚔️') }} />
      <Tabs.Screen name="ranking" options={{ title: '랭킹', tabBarIcon: icon('🏆') }} />
      <Tabs.Screen name="profile" options={{ title: '내 정보', tabBarIcon: icon('👤') }} />
    </Tabs>
  );
}
