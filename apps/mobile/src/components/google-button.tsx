import { useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Body } from '@/components/ui';
import { startGoogle } from '@/lib/google';
import { colors, radius, space } from '@/constants/theme';

export function GoogleButton({ title, intent }: { title: string; intent: 'login' | 'link' }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const press = async () => {
    setBusy(true);
    setError(null);
    try {
      await startGoogle(intent);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <Pressable
        testID="google-button"
        accessibilityRole="button"
        disabled={busy}
        onPress={press}
        style={({ pressed }) => [styles.button, (pressed || busy) && { opacity: 0.6 }]}>
        {busy ? (
          <ActivityIndicator color={colors.ink} />
        ) : (
          <>
            <Image source={require('../../assets/images/google-g.png')} style={styles.logo} />
            <Text style={styles.text}>{title}</Text>
          </>
        )}
      </Pressable>
      {error ? <Body style={{ color: colors.danger, marginTop: space(2) }}>{error}</Body> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space(3),
    minHeight: 52,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#747775',
    backgroundColor: '#fff',
    paddingHorizontal: space(4),
  },
  logo: { width: 20, height: 20 },
  text: { fontSize: 16, fontWeight: '700', color: '#1F1F1F' },
});
