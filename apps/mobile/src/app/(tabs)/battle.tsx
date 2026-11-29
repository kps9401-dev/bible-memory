import { Text, View } from 'react-native';
import { GAME_UNLOCK_LEVEL } from '@bm/core';
import { Body, Card, Label, ProgressBar, Screen, Title } from '@/components/ui';
import { useMe } from '@/lib/auth';
import { colors, space } from '@/constants/theme';

const MODES = [
  { icon: '🤺', title: '1:1 대결', desc: '같은 구절을 동시에 받아 정확하게 먼저 암송한 사람이 라운드 승리 (3선승제)' },
  { icon: '👥', title: 'N:N 팀 대결', desc: '2:2 · 3:3 · 5:5 팀전. 교회·셀 모임 단위로 방을 만들어 겨뤄요' },
  { icon: '💰', title: '포인트 걸기', desc: '양쪽이 같은 포인트를 걸고, 이긴 쪽이 상대의 포인트를 가져가요' },
];

export default function Battle() {
  const me = useMe();
  const unlocked = me.level >= GAME_UNLOCK_LEVEL;
  return (
    <Screen>
      <Title sub="다른 사람과 실시간으로 겨루는 암송 대결">대결 모드</Title>

      <Card style={{ alignItems: 'center', paddingVertical: space(6) }}>
        <Text style={{ fontSize: 48 }}>{unlocked ? '⚔️' : '🔒'}</Text>
        <Text style={{ fontSize: 20, fontWeight: '800', color: colors.ink, marginTop: space(2) }}>
          {unlocked ? '대결 모드 준비 중' : `Level ${GAME_UNLOCK_LEVEL}부터 입장할 수 있어요`}
        </Text>
        <Body style={{ textAlign: 'center', color: colors.inkSoft, marginTop: space(2) }}>
          {unlocked
            ? '자격을 갖췄어요! 다음 업데이트에서 대결이 열리면 바로 참여할 수 있어요.'
            : '자기수련에서 레벨을 올려 대결 자격을 얻으세요.'}
        </Body>
        {!unlocked ? (
          <View style={{ width: '100%', marginTop: space(4) }}>
            <Label style={{ textAlign: 'center' }}>
              현재 Level {me.level} / 필요 Level {GAME_UNLOCK_LEVEL}
            </Label>
            <ProgressBar value={me.level / GAME_UNLOCK_LEVEL} />
          </View>
        ) : null}
      </Card>

      <Label>곧 열리는 대결</Label>
      {MODES.map((m) => (
        <Card key={m.title} style={{ flexDirection: 'row', gap: space(3), alignItems: 'center', opacity: 0.85 }}>
          <Text style={{ fontSize: 28 }}>{m.icon}</Text>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.ink }}>{m.title}</Text>
            <Body style={{ color: colors.inkSoft }}>{m.desc}</Body>
          </View>
        </Card>
      ))}
    </Screen>
  );
}
