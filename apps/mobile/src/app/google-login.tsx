import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput } from 'react-native';
import { Body, Button, Card, Loading, Screen, Title } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { finishGoogle } from '@/lib/google';
import { colors, radius, space } from '@/constants/theme';

const FAILED: Record<string, string> = {
  cancelled: 'Google 로그인을 취소했어요.',
  failed: 'Google 로그인에 실패했어요. 잠시 후 다시 시도해 주세요.',
};

/** Google에서 돌아오는 화면. 로그인·연결을 마무리하고, 처음 온 사용자는 닉네임을 정한다. */
export default function GoogleLogin() {
  const { code, error: failed } = useLocalSearchParams<{ code?: string; error?: string }>();
  const { me, signIn, setMe } = useAuth();
  const [signup, setSignup] = useState<{ ticket: string; email: string | null } | null>(null);
  const [nickname, setNickname] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const problem = failed ? (FAILED[failed] ?? FAILED.failed) : code ? null : FAILED.failed;

  useEffect(() => {
    if (!code || problem) return;
    let alive = true;
    finishGoogle(code)
      .then(async (outcome) => {
        if (!alive) return;
        if (outcome.intent === 'link') {
          setMe(outcome.me);
          router.replace('/profile');
        } else if (outcome.status === 'login') {
          await signIn(outcome);
          router.replace('/');
        } else {
          setSignup(outcome);
        }
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [code, problem, setMe, signIn]);

  const register = async () => {
    if (!signup) return;
    setBusy(true);
    setError(null);
    try {
      await signIn(await api.googleRegister(signup.ticket, nickname.trim()));
      router.replace('/');
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  const back = () => router.replace(me ? '/profile' : '/welcome');

  if (signup) {
    return (
      <Screen edges={['top', 'bottom']}>
        <Title sub={signup.email ?? undefined}>닉네임을 정해 주세요</Title>
        <TextInput
          testID="google-nickname"
          value={nickname}
          onChangeText={setNickname}
          placeholder="2~12자 (랭킹에 표시돼요)"
          placeholderTextColor={colors.muted}
          maxLength={12}
          autoCorrect={false}
          style={styles.input}
          onSubmitEditing={register}
        />
        {error ? <Body style={{ color: colors.danger, marginTop: space(2) }}>{error}</Body> : null}
        <Button
          testID="google-register"
          title="시작하기"
          onPress={register}
          loading={busy}
          disabled={nickname.trim().length < 2}
          style={{ marginTop: space(4) }}
        />
        <Card style={{ marginTop: space(6) }}>
          <Body style={{ fontWeight: '700', marginBottom: space(2) }}>이미 닉네임으로 쓰던 계정이 있나요?</Body>
          <Body style={{ color: colors.inkSoft }}>
            여기서 새로 만들지 말고, 쓰던 기기의 내 정보 탭에서 Google을 연결해 주세요. 그러면 레벨과 포인트가 그대로
            이어져요.
          </Body>
          <Button title="처음으로 돌아가기" kind="ghost" onPress={back} style={{ marginTop: space(3) }} />
        </Card>
      </Screen>
    );
  }
  const message = problem ?? error;
  if (!message) return <Loading />;
  return (
    <Screen edges={['top', 'bottom']}>
      <Title>Google 로그인</Title>
      <Text testID="google-error" style={styles.message}>
        {message}
      </Text>
      <Button title="돌아가기" onPress={back} style={{ marginTop: space(4) }} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  message: { fontSize: 16, lineHeight: 24, color: colors.ink },
  input: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.md,
    padding: space(4),
    fontSize: 17,
    color: colors.ink,
  },
});
