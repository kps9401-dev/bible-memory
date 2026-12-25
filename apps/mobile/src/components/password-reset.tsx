import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { Body, Button } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { colors, radius, space } from '@/constants/theme';

/** 비밀번호 찾기: 이메일로 받은 6자리 인증번호를 확인하고 새 비밀번호를 정한다. 끝나면 바로 로그인된다. */
export function PasswordReset({ initialEmail, onCancel }: { initialEmail: string; onCancel: () => void }) {
  const { signIn } = useAuth();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const send = () =>
    run(async () => {
      await api.forgotPassword(email.trim());
      setCode('');
      setStep('code');
    });
  const reset = () => run(async () => signIn(await api.resetPassword(email.trim(), code.trim(), password)));

  return (
    <View>
      <Text style={styles.title}>비밀번호 찾기</Text>
      {step === 'email' ? (
        <>
          <Body style={{ color: colors.inkSoft }}>계정에 연결한 이메일로 인증번호 6자리를 보내 드려요.</Body>
          <Text style={styles.label}>이메일</Text>
          <TextInput
            testID="reset-email"
            value={email}
            onChangeText={setEmail}
            placeholder="연결해 둔 이메일"
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            style={styles.input}
          />
        </>
      ) : (
        <>
          <Body style={{ color: colors.inkSoft }}>
            {email.trim()} 이(가) 연결된 이메일이면 곧 인증번호가 도착해요. 10분 안에 입력해 주세요. 메일이 안 보이면
            스팸함도 확인해 주세요.
          </Body>
          <Text style={styles.label}>인증번호 6자리</Text>
          <TextInput
            testID="reset-code"
            value={code}
            onChangeText={setCode}
            placeholder="123456"
            placeholderTextColor={colors.muted}
            keyboardType="number-pad"
            autoComplete="one-time-code"
            maxLength={6}
            style={styles.input}
          />
          <Text style={styles.label}>새 비밀번호</Text>
          <TextInput
            testID="reset-password"
            value={password}
            onChangeText={setPassword}
            placeholder="8자 이상"
            placeholderTextColor={colors.muted}
            secureTextEntry
            autoComplete="new-password"
            style={styles.input}
          />
        </>
      )}
      {error ? <Body style={{ color: colors.danger, marginTop: space(2) }}>{error}</Body> : null}
      <Button
        testID="reset-submit"
        title={step === 'email' ? '인증번호 받기' : '비밀번호 바꾸고 로그인'}
        onPress={step === 'email' ? send : reset}
        loading={busy}
        disabled={step === 'email' ? !email.trim() : code.trim().length !== 6 || password.length < 8}
        style={{ marginTop: space(4) }}
      />
      {step === 'code' ? (
        <Button
          title="메일이 안 왔어요 (1분 뒤 다시 받기)"
          kind="ghost"
          onPress={() => {
            setStep('email');
            setError(null);
          }}
          style={{ marginTop: space(2) }}
        />
      ) : null}
      <Button title="로그인으로 돌아가기" kind="ghost" onPress={onCancel} style={{ marginTop: space(2) }} />
    </View>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 20, fontWeight: '900', color: colors.ink, marginBottom: space(2) },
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
});
