import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, space, TIER_COLORS } from '@/constants/theme';

export function Screen({
  children,
  scroll = true,
  edges = ['top'],
}: {
  children: ReactNode;
  scroll?: boolean;
  edges?: ('top' | 'bottom')[];
}) {
  return (
    <SafeAreaView style={styles.screen} edges={edges}>
      {scroll ? (
        <ScrollView style={{ width: '100%' }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.inner}>{children}</View>
        </ScrollView>
      ) : (
        <View style={[styles.content, styles.inner, { flex: 1 }]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

export function Title({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <View style={{ marginBottom: space(4) }}>
      <Text style={styles.title}>{children}</Text>
      {sub ? <Text style={styles.sub}>{sub}</Text> : null}
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Label({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[styles.label, style]}>{children}</Text>;
}

export function Body({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[styles.body, style]}>{children}</Text>;
}

type ButtonKind = 'primary' | 'secondary' | 'gold' | 'ghost' | 'danger';

export function Button({
  title,
  onPress,
  kind = 'primary',
  disabled,
  loading,
  sub,
  style,
  testID,
}: {
  title: string;
  onPress?: () => void;
  kind?: ButtonKind;
  disabled?: boolean;
  loading?: boolean;
  sub?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const palette = BUTTON[kind];
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: palette.bg, borderColor: palette.border },
        (disabled || loading) && { opacity: 0.45 },
        pressed && { opacity: 0.8 },
        style,
      ]}>
      {loading ? (
        <ActivityIndicator color={palette.fg} />
      ) : (
        <>
          <Text style={[styles.buttonText, { color: palette.fg }]}>{title}</Text>
          {sub ? <Text style={[styles.buttonSub, { color: palette.fg }]}>{sub}</Text> : null}
        </>
      )}
    </Pressable>
  );
}

const BUTTON: Record<ButtonKind, { bg: string; fg: string; border: string }> = {
  primary: { bg: colors.primary, fg: '#fff', border: colors.primary },
  secondary: { bg: colors.primarySoft, fg: colors.primary, border: colors.primarySoft },
  gold: { bg: colors.gold, fg: '#fff', border: colors.gold },
  ghost: { bg: 'transparent', fg: colors.primary, border: colors.line },
  danger: { bg: colors.dangerSoft, fg: colors.danger, border: colors.dangerSoft },
};

export function TierBadge({ tier }: { tier: number }) {
  return (
    <View style={[styles.badge, { backgroundColor: TIER_COLORS[tier] }]}>
      <Text style={styles.badgeText}>Lv.{tier}</Text>
    </View>
  );
}

export function Pill({ text, color = colors.inkSoft, bg = colors.bg }: { text: string; color?: string; bg?: string }) {
  return (
    <View style={[styles.pill, { backgroundColor: bg }]}>
      <Text style={[styles.pillText, { color }]}>{text}</Text>
    </View>
  );
}

export function ProgressBar({ value, color = colors.gold }: { value: number; color?: string }) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <View style={styles.track}>
      <View style={[styles.fill, { width: `${pct}%`, backgroundColor: color }]} />
    </View>
  );
}

export function Loading() {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: space(10) }}>
      <ActivityIndicator color={colors.primary} />
    </View>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Card style={{ backgroundColor: colors.dangerSoft, borderColor: colors.dangerSoft }}>
      <Body style={{ color: colors.danger }}>{message}</Body>
      {onRetry ? <Button title="다시 시도" kind="ghost" onPress={onRetry} style={{ marginTop: space(3) }} /> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, width: '100%', alignSelf: 'stretch', backgroundColor: colors.bg },
  content: { padding: space(4), paddingBottom: space(10), width: '100%', alignItems: 'center' },
  inner: { width: '100%', maxWidth: 640, alignSelf: 'center' },
  title: { fontSize: 26, fontWeight: '800', color: colors.ink, letterSpacing: -0.5 },
  sub: { fontSize: 14, color: colors.inkSoft, marginTop: space(1) },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.md,
    padding: space(4),
    borderWidth: 1,
    borderColor: colors.line,
    marginBottom: space(3),
  },
  label: { fontSize: 13, fontWeight: '700', color: colors.inkSoft, marginBottom: space(2) },
  body: { fontSize: 15, color: colors.ink, lineHeight: 22 },
  button: {
    minHeight: 50,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space(4),
    paddingVertical: space(2),
    borderWidth: 1,
  },
  buttonText: { fontSize: 16, fontWeight: '700' },
  buttonSub: { fontSize: 12, marginTop: 2, opacity: 0.85 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  badgeText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill },
  pillText: { fontSize: 12, fontWeight: '700' },
  track: { height: 10, borderRadius: radius.pill, backgroundColor: colors.line, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: radius.pill },
});
