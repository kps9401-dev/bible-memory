import { useState } from 'react';
import { Text, View } from 'react-native';
import { BIBLE_ATTRIBUTION, MODE_LABEL, PASS_THRESHOLD, POINTS, REVIEW_INTERVALS_DAYS } from '@bm/core';
import { Body, Button, Card, Label, Screen, Title } from '@/components/ui';
import { useAuth, useMe } from '@/lib/auth';
import { colors, space } from '@/constants/theme';

export default function Profile() {
  const me = useMe();
  const { signOut } = useAuth();
  const [confirm, setConfirm] = useState(false);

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
        </View>
      </Card>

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
        <Body style={{ color: colors.inkSoft, marginBottom: space(3) }}>
          현재 계정은 이 기기에만 저장돼 있어요. 로그아웃하면 이 계정으로 다시 들어올 수 없어요.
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

      <Text style={{ textAlign: 'center', color: colors.muted, fontSize: 12, marginTop: space(2) }}>
        {BIBLE_ATTRIBUTION}
      </Text>
    </Screen>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View>
      <Text style={{ fontSize: 12, color: colors.inkSoft, fontWeight: '600' }}>{label}</Text>
      <Text style={{ fontSize: 18, fontWeight: '800', color: colors.primary }}>{value}</Text>
    </View>
  );
}
