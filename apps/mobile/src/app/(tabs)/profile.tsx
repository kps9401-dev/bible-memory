import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, Text, TextInput, View } from 'react-native';
import { BIBLE_ATTRIBUTION, MODE_LABEL, PASS_THRESHOLD, POINTS, REVIEW_INTERVALS_DAYS } from '@bm/core';
import { GoogleButton } from '@/components/google-button';
import { ServerSettings } from '@/components/server-settings';
import { Body, Button, Card, Label, Screen, Title } from '@/components/ui';
import { api, getApiUrl } from '@/lib/api';
import { useAuth, useAuthOptions, useMe } from '@/lib/auth';
import { colors, radius, space } from '@/constants/theme';

/** 스토어 출시용 빌드에서는 테스트용 서버 주소 설정을 숨긴다 (eas.json production 프로필) */
const RELEASE_BUILD = process.env.EXPO_PUBLIC_RELEASE === '1';

export default function Profile() {
  const me = useMe();
  const { signOut, setMe } = useAuth();
  const options = useAuthOptions();
  // 다른 기기에서 이 계정으로 들어올 방법이 있는지
  const canReturn = me.googleLinked || !!me.email;
  const [confirm, setConfirm] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [linkMsg, setLinkMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteMsg, setDeleteMsg] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const sub = me.subscription;

  const link = async () => {
    setBusy(true);
    setLinkMsg(null);
    try {
      setMe(await api.linkAccount(email.trim(), password));
      setPassword('');
      setLinkMsg('연결되었어요. 다른 기기에서 이 이메일로 로그인할 수 있어요.');
    } catch (e) {
      setLinkMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const deleteAccount = async () => {
    setDeleteBusy(true);
    setDeleteMsg(null);
    try {
      await api.deleteAccount(me.hasPassword ? deletePassword : undefined);
      await signOut();
    } catch (e) {
      setDeleteMsg((e as Error).message);
      setDeleteBusy(false);
    }
  };

  return (
    <Screen>
      <Title>내 정보</Title>
      <Card>
        <Text style={{ fontSize: 22, fontWeight: '900', color: colors.ink }}>{me.nickname}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(4), marginTop: space(3) }}>
          <Stat label="레벨" value={`Lv.${me.level}`} />
          <Stat label="포인트" value={`${me.points.toLocaleString()}P`} />
          <Stat label="전체 순위" value={`${me.rank}위`} />
          <Stat label="암송 구절" value={`${me.memorized}/${me.totalVerses}`} />
          <Stat label="연속 암송" value={`${me.streak}일`} />
          <Stat label="대결 레이팅" value={`${me.rating}`} />
        </View>
      </Card>

      {sub.status === 'free' ? null : (
        <Card>
          <Label>구독</Label>
          <Body style={{ marginBottom: space(3) }}>
            {sub.status === 'active'
              ? `구독 중 (${sub.plan === 'yearly' ? '연간' : '월간'}) · ${new Date(sub.until!).toLocaleDateString('ko-KR')}까지`
              : sub.status === 'trial'
                ? `무료 체험 중 · ${sub.trialDaysLeft}일 남음`
                : '무료 체험이 끝났어요'}
          </Body>
          <Button
            title={sub.status === 'active' ? '구독 관리' : '구독 안내 보기'}
            kind={sub.status === 'active' ? 'ghost' : 'gold'}
            onPress={() => router.push('/subscribe')}
          />
        </Card>
      )}

      <Card>
        <Label>포인트 규칙</Label>
        <Body>• 구절 암송 인증 +{POINTS.certify}P</Body>
        <Body>• 복습 성공 +{POINTS.review}P</Body>
        <Body>• 승급 +{POINTS.promotion}P</Body>
        <Body>• 하루 첫 성공 시 연속 암송 보너스 +{POINTS.dailyBase}P × 연속일 (최대 5일)</Body>
      </Card>

      <Card>
        <Label>채점 기준</Label>
        {(Object.keys(PASS_THRESHOLD) as (keyof typeof PASS_THRESHOLD)[]).map((m) => (
          <Body key={m}>
            • {MODE_LABEL[m]}: 정확도 {Math.round(PASS_THRESHOLD[m] * 100)}% 이상
          </Body>
        ))}
        <Body style={{ color: colors.inkSoft, marginTop: space(2) }}>
          띄어쓰기와 문장부호는 채점하지 않아요. 복습 간격: {REVIEW_INTERVALS_DAYS.join('·')}일
        </Body>
      </Card>

      <Card>
        <Label>계정</Label>
        {me.googleLinked ? (
          <Body style={{ marginBottom: space(3) }}>✓ Google 연결됨{me.email && !me.hasPassword ? `: ${me.email}` : ''}</Body>
        ) : options.google ? (
          <View style={{ marginBottom: space(4) }}>
            <Body style={{ color: colors.inkSoft, marginBottom: space(3) }}>
              Google을 연결하면 휴대폰을 바꿔도 버튼 한 번으로 이 계정에 들어올 수 있어요.
            </Body>
            <GoogleButton title="Google 연결하기" intent="link" />
          </View>
        ) : null}
        {me.email && me.hasPassword ? (
          <Body style={{ marginBottom: space(3) }}>✓ 이메일 연결됨: {me.email}</Body>
        ) : canReturn ? null : (
          <View style={{ marginBottom: space(4) }}>
            <Body style={{ color: colors.inkSoft, marginBottom: space(3) }}>
              이메일을 연결하면 휴대폰을 바꿔도 레벨과 포인트를 그대로 이어갈 수 있어요.
            </Body>
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder="이메일"
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              keyboardType="email-address"
              style={inputStyle}
              testID="link-email"
            />
            <TextInput
              value={password}
              onChangeText={setPassword}
              placeholder="비밀번호 (8자 이상)"
              placeholderTextColor={colors.muted}
              secureTextEntry
              style={[inputStyle, { marginTop: space(2) }]}
              testID="link-password"
            />
            <Button
              title="이메일 연결하기"
              onPress={link}
              loading={busy}
              disabled={!email.trim() || password.length < 8}
              style={{ marginTop: space(3) }}
              testID="link-button"
            />
          </View>
        )}
        {linkMsg ? <Body style={{ marginBottom: space(3) }}>{linkMsg}</Body> : null}
        <Body style={{ color: colors.inkSoft, marginBottom: space(3) }}>
          {me.googleLinked
            ? '로그아웃해도 Google로 다시 로그인할 수 있어요.'
            : me.email
              ? '로그아웃해도 이메일로 다시 로그인할 수 있어요.'
              : '아무것도 연결하지 않고 로그아웃하면 이 계정으로 다시 들어올 수 없어요.'}
        </Body>
        {confirm ? (
          <View style={{ gap: space(2) }}>
            <Button title="정말 로그아웃" kind="danger" onPress={signOut} />
            <Button title="취소" kind="ghost" onPress={() => setConfirm(false)} />
          </View>
        ) : (
          <Button title="로그아웃" kind="ghost" onPress={() => setConfirm(true)} />
        )}
      </Card>

      <Card>
        <Label>회원 탈퇴</Label>
        <Body style={{ color: colors.inkSoft, marginBottom: space(3) }}>
          계정과 레벨·포인트·암송 기록·대결 기록이 모두 바로 지워지고 되돌릴 수 없어요.
        </Body>
        {deleting ? (
          <View style={{ gap: space(2) }}>
            {me.hasPassword ? (
              <TextInput
                value={deletePassword}
                onChangeText={setDeletePassword}
                placeholder="비밀번호 확인"
                placeholderTextColor={colors.muted}
                secureTextEntry
                style={inputStyle}
                testID="delete-password"
              />
            ) : null}
            {deleteMsg ? <Body style={{ color: colors.danger }}>{deleteMsg}</Body> : null}
            <Button
              title="계정 영구 삭제"
              kind="danger"
              onPress={deleteAccount}
              loading={deleteBusy}
              disabled={me.hasPassword && !deletePassword}
              testID="delete-confirm"
            />
            <Button
              title="취소"
              kind="ghost"
              onPress={() => {
                setDeleting(false);
                setDeletePassword('');
                setDeleteMsg(null);
              }}
            />
          </View>
        ) : (
          <Button title="회원 탈퇴" kind="ghost" onPress={() => setDeleting(true)} testID="delete-account" />
        )}
      </Card>

      {RELEASE_BUILD ? null : (
        <Card>
          <Label>⚙️ 테스트 설정 · 서버 주소</Label>
          <Body style={{ color: colors.danger, fontSize: 13, marginBottom: space(3) }}>
            서버를 바꾸면 로그아웃돼요. 계정은 서버마다 따로예요.
          </Body>
          <ServerSettings onChanged={signOut} />
        </Card>
      )}

      <Text
        onPress={() => Linking.openURL(`${getApiUrl()}/privacy`)}
        style={{ textAlign: 'center', color: colors.inkSoft, fontSize: 13, textDecorationLine: 'underline', marginTop: space(2) }}
        testID="privacy-link"
      >
        개인정보처리방침
      </Text>
      <Text style={{ textAlign: 'center', color: colors.muted, fontSize: 12, marginTop: space(2) }}>
        {BIBLE_ATTRIBUTION}
      </Text>
    </Screen>
  );
}

const inputStyle = {
  backgroundColor: colors.bg,
  borderRadius: radius.md,
  borderWidth: 1,
  borderColor: colors.line,
  padding: space(3),
  fontSize: 16,
  color: colors.ink,
};

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View>
      <Text style={{ fontSize: 12, color: colors.inkSoft, fontWeight: '600' }}>{label}</Text>
      <Text style={{ fontSize: 18, fontWeight: '800', color: colors.primary }}>{value}</Text>
    </View>
  );
}
