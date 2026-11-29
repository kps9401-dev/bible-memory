import { Redirect } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { BIBLE_ATTRIBUTION } from '@bm/core';
import { Body, Button, Card, Loading, Screen } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { colors, radius, space } from '@/constants/theme';

export default function Welcome() {
  const { ready, me, register } = useAuth();
  const [nickname, setNickname] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!ready) return <Loading />;
  if (me) return <Redirect href="/" />;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await register(nickname.trim());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges={['top', 'bottom']}>
        <View style={styles.hero}>
          <Text style={styles.logo}>📖</Text>
          <Text style={styles.title}>말씀암송</Text>
          <Text style={styles.tagline}>레벨을 올리며 말씀을 마음에 새기세요</Text>
        </View>

        <Card>
          <Body style={{ fontWeight: '700', marginBottom: space(2) }}>이렇게 진행돼요</Body>
          <Body>① 자기수련에서 구절을 연습하고 암송 인증을 받아요</Body>
          <Body>② 인증한 구절이 쌓이면 승급 시험으로 레벨을 올려요</Body>
          <Body>③ 포인트를 모아 전체 랭킹에 도전해요</Body>
          <Body style={{ color: colors.inkSoft, marginTop: space(2) }}>
            Level 3부터 다른 사람과 겨루는 대결 모드가 열릴 예정이에요.
          </Body>
        </Card>

        <Text style={styles.label}>닉네임</Text>
        <TextInput
          testID="nickname-input"
          value={nickname}
          onChangeText={setNickname}
          placeholder="2~12자 (랭킹에 표시돼요)"
          placeholderTextColor={colors.muted}
          maxLength={12}
          autoCorrect={false}
          style={styles.input}
          onSubmitEditing={submit}
        />
        {error ? <Body style={{ color: colors.danger, marginTop: space(2) }}>{error}</Body> : null}
        <Button
          testID="start-button"
          title="시작하기"
          onPress={submit}
          loading={busy}
          disabled={nickname.trim().length < 2}
          style={{ marginTop: space(4) }}
        />
        <Text style={styles.footnote}>{BIBLE_ATTRIBUTION}</Text>
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', marginTop: space(8), marginBottom: space(6) },
  logo: { fontSize: 56 },
  title: { fontSize: 34, fontWeight: '900', color: colors.primary, marginTop: space(2), letterSpacing: -1 },
  tagline: { fontSize: 15, color: colors.inkSoft, marginTop: space(1) },
  label: { fontSize: 13, fontWeight: '700', color: colors.inkSoft, marginTop: space(3), marginBottom: space(2) },
  input: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.md,
    padding: space(4),
    fontSize: 17,
    color: colors.ink,
  },
  footnote: { textAlign: 'center', color: colors.muted, fontSize: 12, marginTop: space(6) },
});
