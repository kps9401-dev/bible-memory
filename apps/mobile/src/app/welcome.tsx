import { Redirect } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { BIBLE_ATTRIBUTION } from '@bm/core';
import { GoogleButton } from '@/components/google-button';
import { PasswordReset } from '@/components/password-reset';
import { ServerSettings } from '@/components/server-settings';
import { ApiError } from '@/lib/api';
import { Body, Button, Card, Loading, Screen } from '@/components/ui';
import { useAuth, useAuthOptions } from '@/lib/auth';
import { RELEASE_BUILD } from '@/lib/release';
import { colors, radius, space } from '@/constants/theme';

export default function Welcome() {
  const { ready, me, notice, register, login } = useAuth();
  const options = useAuthOptions();
  // 다른 기기 로그인으로 로그아웃된 경우에는 바로 이메일 로그인 화면으로
  const [mode, setMode] = useState<'new' | 'login' | 'reset'>(() => (notice ? 'login' : 'new'));
  const [nickname, setNickname] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nicknameTaken, setNicknameTaken] = useState(false);
  const [showServer, setShowServer] = useState(false);

  if (!ready) return <Loading />;
  if (me) return <Redirect href="/" />;

  const submit = async () => {
    setBusy(true);
    setError(null);
    setNicknameTaken(false);
    try {
      if (mode === 'new') await register(nickname.trim());
      else await login(email.trim(), password);
    } catch (e) {
      setError((e as Error).message);
      if (mode === 'new' && e instanceof ApiError && e.status === 409) setNicknameTaken(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges={['top', 'bottom']}>
        <View style={styles.hero}>
          <Text style={styles.logo}>📖</Text>
          <Text style={styles.title}>말씀 FIT</Text>
          <Text style={styles.tagline}>레벨을 올리며 말씀을 마음에 새기세요</Text>
        </View>

        <Card>
          <Body style={{ fontWeight: '700', marginBottom: space(2) }}>이렇게 진행돼요</Body>
          <Body>① 자기수련에서 구절을 연습하고 암송 인증을 받아요</Body>
          <Body>② 인증한 구절이 쌓이면 승급 시험으로 레벨을 올려요</Body>
          <Body>③ 포인트를 모아 전체 랭킹에 도전해요</Body>
          <Body style={{ color: colors.inkSoft, marginTop: space(2) }}>
            Level 3부터 다른 사람과 실시간 암송 대결(1:1 · 팀전)을 할 수 있어요.
          </Body>
        </Card>

        {notice ? (
          <Card style={{ marginBottom: space(3) }}>
            <Body style={{ color: colors.danger }}>{notice}</Body>
          </Card>
        ) : null}

        {mode === 'reset' ? (
          <PasswordReset initialEmail={email.trim()} onCancel={() => setMode('login')} />
        ) : (
          <>
            {options.google ? (
              <>
                <GoogleButton title="Google로 계속하기" intent="login" />
                <Text style={styles.or}>또는</Text>
              </>
            ) : null}
            {mode === 'new' ? (
              <>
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
              </>
            ) : (
              <>
                <Text style={styles.label}>이메일</Text>
                <TextInput
                  testID="login-email"
                  value={email}
                  onChangeText={setEmail}
                  placeholder="연결해 둔 이메일"
                  placeholderTextColor={colors.muted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  style={styles.input}
                />
                <Text style={styles.label}>비밀번호</Text>
                <TextInput
                  testID="login-password"
                  value={password}
                  onChangeText={setPassword}
                  placeholder="8자 이상"
                  placeholderTextColor={colors.muted}
                  secureTextEntry
                  style={styles.input}
                  onSubmitEditing={submit}
                />
              </>
            )}
            {error ? <Body style={{ color: colors.danger, marginTop: space(2) }}>{error}</Body> : null}
            {nicknameTaken ? (
              <Button
                testID="go-email-login"
                title="내 계정이에요 → 이메일로 로그인"
                kind="ghost"
                onPress={() => {
                  setMode('login');
                  setError(null);
                  setNicknameTaken(false);
                }}
                style={{ marginTop: space(2) }}
              />
            ) : null}
            <Button
              testID="start-button"
              title={mode === 'new' ? '시작하기' : '로그인'}
              onPress={submit}
              loading={busy}
              disabled={mode === 'new' ? nickname.trim().length < 2 : !email.trim() || password.length < 8}
              style={{ marginTop: space(4) }}
            />
            {mode === 'login' && options.passwordReset ? (
              <Button
                testID="forgot-password"
                title="비밀번호를 잊었어요"
                kind="ghost"
                onPress={() => {
                  setMode('reset');
                  setError(null);
                }}
                style={{ marginTop: space(2) }}
              />
            ) : null}
            <Button
              testID="toggle-login"
              title={mode === 'new' ? '이미 계정이 있어요 (이메일로 로그인)' : '처음이에요 (닉네임으로 시작)'}
              kind="ghost"
              onPress={() => {
                setMode(mode === 'new' ? 'login' : 'new');
                setError(null);
                setNicknameTaken(false);
              }}
              style={{ marginTop: space(2) }}
            />
          </>
        )}
        {RELEASE_BUILD ? null : (
          <>
            <Button
              testID="toggle-server"
              title={showServer ? '서버 설정 닫기' : '⚙️ 서버 주소 설정 (테스트용)'}
              kind="ghost"
              onPress={() => setShowServer((v) => !v)}
              style={{ marginTop: space(6) }}
            />
            {showServer ? (
              <Card style={{ marginTop: space(3) }}>
                <ServerSettings onChanged={() => setError(null)} />
              </Card>
            ) : null}
          </>
        )}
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
  or: { textAlign: 'center', color: colors.muted, fontSize: 13, marginTop: space(4) },
  footnote: { textAlign: 'center', color: colors.muted, fontSize: 12, marginTop: space(6) },
});
