import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { BATTLE, GAME_UNLOCK_LEVEL } from '@bm/core';
import { Body, Button, Card, Label, ProgressBar, Screen, Title } from '@/components/ui';
import { api, type BattleRecord } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { colors, radius, space } from '@/constants/theme';

export default function Battle() {
  const me = useMe();
  const unlocked = me.level >= GAME_UNLOCK_LEVEL;
  const [code, setCode] = useState('');
  const [history, setHistory] = useState<BattleRecord[]>([]);

  useFocusEffect(
    useCallback(() => {
      if (unlocked) api.battles().then(setHistory).catch(() => undefined);
    }, [unlocked]),
  );

  if (!unlocked) {
    return (
      <Screen>
        <Title sub="다른 사람과 실시간으로 겨루는 암송 대결">대결 모드</Title>
        <Card style={{ alignItems: 'center', paddingVertical: space(6) }}>
          <Text style={{ fontSize: 48 }}>🔒</Text>
          <Text style={styles.big}>Level {GAME_UNLOCK_LEVEL}부터 입장할 수 있어요</Text>
          <Body style={{ textAlign: 'center', color: colors.inkSoft, marginTop: space(2) }}>
            자기수련에서 레벨을 올려 대결 자격을 얻으세요.
          </Body>
          <View style={{ width: '100%', marginTop: space(4) }}>
            <Label style={{ textAlign: 'center' }}>
              현재 Level {me.level} / 필요 Level {GAME_UNLOCK_LEVEL}
            </Label>
            <ProgressBar value={me.level / GAME_UNLOCK_LEVEL} />
          </View>
        </Card>
        <Rules />
      </Screen>
    );
  }

  const go = (params: Record<string, string>) => router.push({ pathname: '/battle-match', params });
  const subscribed = me.subscription.active;
  const enough = me.points >= me.battleStake;

  return (
    <Screen>
      <Title sub={`레이팅 ${me.rating} · 판돈 ${me.battleStake}P · 보유 ${me.points.toLocaleString()}P`}>대결 모드</Title>

      {!subscribed ? (
        <Card style={{ borderColor: colors.gold }}>
          <Body style={{ marginBottom: space(3) }}>무료 체험이 끝났어요. 대결은 구독 후 이용할 수 있어요.</Body>
          <Button title="구독 안내 보기" kind="gold" onPress={() => router.push('/subscribe')} />
        </Card>
      ) : !enough ? (
        <Card style={{ borderColor: colors.danger }}>
          <Body>대결에 걸 포인트가 부족해요. 자기수련으로 {me.battleStake}P 이상 모아 주세요.</Body>
        </Card>
      ) : null}

      <Card>
        <Label>🤺 랜덤 1:1 대결</Label>
        <Body style={{ color: colors.inkSoft, marginBottom: space(3) }}>
          실력이 비슷한 상대와 자동으로 매칭돼요.
        </Body>
        <Button
          title="상대 찾기"
          testID="battle-random"
          disabled={!subscribed || !enough}
          onPress={() => go({ action: 'random' })}
        />
      </Card>

      <Card>
        <Label>👥 친구·팀 대결 방 만들기</Label>
        <Body style={{ color: colors.inkSoft, marginBottom: space(3) }}>
          방 코드를 공유해 친구, 셀 모임과 겨뤄요.
        </Body>
        <View style={{ flexDirection: 'row', gap: space(2) }}>
          {BATTLE.teamSizes.map((n) => (
            <Button
              key={n}
              title={`${n}:${n}`}
              kind="secondary"
              disabled={!subscribed || !enough}
              onPress={() => go({ action: 'create', teamSize: String(n) })}
              style={{ flex: 1 }}
              testID={`battle-create-${n}`}
            />
          ))}
        </View>
      </Card>

      <Card>
        <Label>🔑 방 코드로 입장</Label>
        <View style={{ flexDirection: 'row', gap: space(2) }}>
          <TextInput
            value={code}
            onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
            placeholder="6자리 코드"
            placeholderTextColor={colors.muted}
            keyboardType="number-pad"
            style={styles.codeInput}
            testID="battle-code"
          />
          <Button
            title="입장"
            disabled={code.length !== 6 || !subscribed || !enough}
            onPress={() => go({ action: 'join', code })}
            testID="battle-join"
            style={{ width: 84 }}
          />
        </View>
      </Card>

      <Rules />

      {history.length ? (
        <>
          <Label style={{ marginTop: space(2) }}>최근 대결</Label>
          {history.map((h) => {
            const result = h.winner === null ? '무' : h.winner === h.team ? '승' : '패';
            const color = result === '승' ? colors.success : result === '패' ? colors.danger : colors.inkSoft;
            return (
              <View key={h.id} style={styles.histRow}>
                <Text style={[styles.histResult, { color }]}>{result}</Text>
                <Body style={{ flex: 1 }}>
                  {h.teamSize}:{h.teamSize} · {h.team === 'A' ? `${h.scoreA}:${h.scoreB}` : `${h.scoreB}:${h.scoreA}`}
                  {h.endReason === 'forfeit' ? ' (몰수)' : ''}
                </Body>
                <Text style={{ fontWeight: '800', color }}>
                  {h.pointsDelta >= 0 ? '+' : ''}
                  {h.pointsDelta}P
                </Text>
              </View>
            );
          })}
        </>
      ) : null}
    </Screen>
  );
}

function Rules() {
  return (
    <Card>
      <Label>대결 규칙</Label>
      <Body>• 같은 구절을 동시에 받아 첫 글자를 입력해요. 먼저 정확하게 암송하면 라운드 승리</Body>
      <Body>• 팀 대결은 통과한 인원이 많은 팀이 승리 (같으면 가장 빨리 통과한 팀)</Body>
      <Body>
        • {BATTLE.maxRounds}라운드 {BATTLE.roundsToWin}선승. 양쪽이 같은 포인트를 걸고, 이긴 쪽이 가져가요
      </Body>
      <Body>
        • 판돈: Lv.3 20P · Lv.4 50P · Lv.5 100P · Lv.6 150P · Lv.7 200P · Lv.8 300P · Lv.9 400P · Lv.10 500P
        (참가자 중 가장 낮은 레벨 기준)
      </Body>
      <Body style={{ color: colors.danger }}>• 화면 이탈·스크린샷·연결 끊김은 즉시 몰수패</Body>
    </Card>
  );
}

const styles = StyleSheet.create({
  big: { fontSize: 20, fontWeight: '800', color: colors.ink, marginTop: space(2) },
  codeInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 50,
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: space(3),
    fontSize: 18,
    letterSpacing: 2,
    color: colors.ink,
  },
  histRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(3),
    backgroundColor: colors.card,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space(3),
    marginBottom: space(2),
  },
  histResult: { fontSize: 18, fontWeight: '900', width: 24, textAlign: 'center' },
});
