// 실시간 대결 화면: 대기열 → (방) → 라운드 진행 → 결과
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { Share, StyleSheet, Text, View } from 'react-native';
import { BATTLE, QUIZ_BATTLE } from '@bm/core';
import { InitialsDrill, Timer, useCountdown } from '@/components/drill';
import { Choices, DifficultyPill, QuizReveal } from '@/components/quiz';
import { Body, Button, Card, Label, Loading, Pill, ProgressBar, Screen, TierBadge } from '@/components/ui';
import { useStrictScreen } from '@/lib/anticheat';
import { getToken, getWsUrl, type QuizQuestion } from '@/lib/api';
import { useAuth, useMe } from '@/lib/auth';
import { colors, radius, space } from '@/constants/theme';

type Team = 'A' | 'B';

interface Player {
  id: number;
  nickname: string;
  level: number;
  rating: number;
  team: Team;
}

interface RoundInfo {
  round: number;
  /** 암송 대결 */
  verse?: { id: string; ref: string; text: string; tier: number };
  /** 성경퀴즈 대결 */
  quiz?: Pick<QuizQuestion, 'question' | 'choices' | 'difficulty' | 'category'>;
  timeLimitSec: number;
  deadlineAt: number;
  serverNow: number;
}

interface State {
  status: 'connecting' | 'queue' | 'room' | 'starting' | 'round' | 'roundEnd' | 'ended' | 'closed';
  room: { code: string; teamSize: number; hostId: number; players: Player[] } | null;
  players: Player[];
  stake: number;
  teamSize: number;
  score: { A: number; B: number };
  round: RoundInfo | null;
  submitted: boolean;
  progress: Record<number, number>;
  done: Record<number, { passed: boolean; timeMs: number }>;
  roundEnd: any | null;
  end: any | null;
  forfeits: Record<number, string>;
  myForfeit: string | null;
  error: string | null;
}

const initial: State = {
  status: 'connecting',
  room: null,
  players: [],
  stake: 0,
  teamSize: 1,
  score: { A: 0, B: 0 },
  round: null,
  submitted: false,
  progress: {},
  done: {},
  roundEnd: null,
  end: null,
  forfeits: {},
  myForfeit: null,
  error: null,
};

function reducer(s: State, m: any): State {
  switch (m.t) {
    case 'queue.waiting':
      return { ...s, status: 'queue', error: null };
    case 'queue.left':
    case 'room.left':
      return { ...s, status: 'closed' };
    case 'room.state':
      return { ...s, status: 'room', room: m.room, error: null };
    case 'match.start':
      return {
        ...s,
        status: 'starting',
        room: null,
        players: m.players,
        stake: m.stake,
        teamSize: m.teamSize,
        score: { A: 0, B: 0 },
        error: null,
      };
    case 'round.start':
      return { ...s, status: 'round', round: m, score: m.score, submitted: false, progress: {}, done: {}, roundEnd: null };
    case 'round.progress':
      return { ...s, progress: { ...s.progress, [m.userId]: m.ratio } };
    case 'round.submitted':
      return { ...s, done: { ...s.done, [m.userId]: { passed: m.passed, timeMs: m.timeMs } } };
    case 'round.end':
      return { ...s, status: s.status === 'ended' ? s.status : 'roundEnd', roundEnd: m, score: m.score };
    case 'player.forfeit':
      return { ...s, forfeits: { ...s.forfeits, [m.userId]: m.reason } };
    case 'match.forfeited':
      return { ...s, myForfeit: m.reason };
    case 'match.end':
      return { ...s, status: 'ended', end: m, score: m.score };
    case 'error':
      return { ...s, error: m.message };
    case '_submitted':
      return { ...s, submitted: true };
    case '_closed':
      return s.status === 'ended' ? s : { ...s, status: 'closed' };
    default:
      return s;
  }
}

const REASON: Record<string, string> = {
  left_screen: '화면 이탈',
  screenshot: '스크린샷',
  disconnected: '연결 끊김',
  gave_up: '기권',
};

export default function BattleMatch() {
  const params = useLocalSearchParams<{
    action: 'random' | 'create' | 'join';
    game?: 'quiz';
    teamSize?: string;
    code?: string;
    n?: string;
  }>();
  const isQuiz = params.game === 'quiz';
  const unit = isQuiz ? '점' : 'P';
  const me = useMe();
  const { refresh } = useAuth();
  const [s, dispatch] = useReducer(reducer, initial);
  const ws = useRef<WebSocket | null>(null);
  const lastRevealed = useRef(-1);
  const answer = useRef('');

  const send = useCallback((msg: object) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify(msg));
  }, []);

  // 접속 → 요청한 동작 실행. 화면을 나가면 연결을 끊는다(대결 중이면 몰수패).
  useEffect(() => {
    const socket = new WebSocket(`${getWsUrl()}?token=${getToken() ?? ''}${params.game === 'quiz' ? '&game=quiz' : ''}`);
    ws.current = socket;
    socket.onmessage = (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.t === 'hello') {
        if (params.action === 'random') send({ t: 'queue.join' });
        else if (params.action === 'create') send({ t: 'room.create', teamSize: Number(params.teamSize ?? 1) });
        else send({ t: 'room.join', code: params.code ?? '' });
        return;
      }
      if (msg.t === 'match.end') refresh();
      dispatch(msg);
    };
    socket.onclose = (ev) => {
      // 다른 기기에서 로그인해 연결이 끊긴 경우: 내 정보를 다시 불러오면 로그아웃 처리된다
      if (ev.code === 4001) refresh();
      dispatch({ t: '_closed' });
    };
    return () => socket.close();
  }, [params.action, params.game, params.teamSize, params.code, params.n, send, refresh]);

  const inMatch = s.status === 'starting' || s.status === 'round' || s.status === 'roundEnd';
  useStrictScreen(inMatch && !s.myForfeit, (reason) => {
    send({ t: 'leave_screen', reason });
    dispatch({ t: 'match.forfeited', reason });
  });

  const myTeam = s.players.find((p) => p.id === me.id)?.team ?? 'A';
  const teamLabel = (t: Team) => {
    if (s.teamSize === 1) return s.players.find((p) => p.team === t)?.nickname ?? t;
    return `${t}팀${t === myTeam ? ' (우리)' : ''}`;
  };

  // ---------- 화면 ----------

  if (s.error && (s.status === 'connecting' || s.status === 'closed')) {
    return (
      <Screen edges={[]}>
        <Card style={{ backgroundColor: colors.dangerSoft }}>
          <Body style={{ color: colors.danger }}>{s.error}</Body>
        </Card>
        {/구독/.test(s.error) ? <Button title="구독 안내 보기" kind="gold" onPress={() => router.replace('/subscribe')} /> : null}
        <Button title="돌아가기" kind="ghost" onPress={() => router.back()} style={{ marginTop: space(2) }} />
      </Screen>
    );
  }

  if (s.status === 'connecting') return <Loading />;

  if (s.status === 'closed') {
    return (
      <Screen edges={[]}>
        <Card style={{ alignItems: 'center' }}>
          <Body>대결 연결이 종료되었어요.</Body>
        </Card>
        <Button title="돌아가기" onPress={() => router.back()} />
      </Screen>
    );
  }

  if (s.status === 'queue') {
    return (
      <Screen edges={[]}>
        <Card style={{ alignItems: 'center', paddingVertical: space(10) }}>
          <Text style={{ fontSize: 48 }}>🔎</Text>
          <Text style={styles.big}>상대를 찾고 있어요</Text>
          <Body style={{ color: colors.inkSoft, marginTop: space(2) }}>
            {isQuiz
              ? '퀴즈 실력이 비슷한 상대와 매칭해요'
              : `레이팅 ${me.rating} 근처의 상대와 매칭해요 · 판돈 ${me.battleStake}P`}
          </Body>
        </Card>
        <Button title="매칭 취소" kind="ghost" onPress={() => router.back()} />
      </Screen>
    );
  }

  if (s.status === 'room' && s.room) {
    const room = s.room;
    const isHost = room.hostId === me.id;
    const mine = room.players.find((p) => p.id === me.id);
    const full = (t: Team) => room.players.filter((p) => p.team === t).length >= room.teamSize;
    return (
      <Screen edges={[]}>
        <Card style={{ alignItems: 'center' }}>
          <Label>방 코드 · {room.teamSize}:{room.teamSize} 대결</Label>
          <Text style={styles.code} testID="room-code">
            {room.code}
          </Text>
          <Button
            title="코드 공유하기"
            kind="secondary"
            onPress={() => Share.share({ message: `MEMORA ${isQuiz ? '성경퀴즈 ' : ''}대결방 코드: ${room.code}` }).catch(() => undefined)}
          />
        </Card>
        <View style={{ flexDirection: 'row', gap: space(3) }}>
          {(['A', 'B'] as Team[]).map((t) => (
            <Card key={t} style={{ flex: 1 }}>
              <Label>{t}팀</Label>
              {Array.from({ length: room.teamSize }).map((_, i) => {
                const p = room.players.filter((x) => x.team === t)[i];
                return (
                  <View key={i} style={styles.slot}>
                    {p ? (
                      <>
                        <TierBadge tier={p.level} />
                        <Text style={styles.slotName} numberOfLines={1}>
                          {p.nickname}
                          {p.id === room.hostId ? ' 👑' : ''}
                        </Text>
                      </>
                    ) : (
                      <Text style={{ color: colors.muted }}>빈 자리</Text>
                    )}
                  </View>
                );
              })}
              {mine && mine.team !== t && !full(t) ? (
                <Button title="이 팀으로" kind="ghost" onPress={() => send({ t: 'room.team', team: t })} />
              ) : null}
            </Card>
          ))}
        </View>
        {s.error ? <Body style={{ color: colors.danger, marginBottom: space(2) }}>{s.error}</Body> : null}
        {isHost ? (
          <Button title="대결 시작" kind="gold" onPress={() => send({ t: 'room.start' })} testID="room-start" />
        ) : (
          <Body style={{ textAlign: 'center', color: colors.inkSoft }}>방장이 대결을 시작하기를 기다리는 중…</Body>
        )}
        <Button title="방 나가기" kind="ghost" onPress={() => router.back()} style={{ marginTop: space(2) }} />
      </Screen>
    );
  }

  if (s.status === 'ended' && s.end) {
    const end = s.end;
    const mineRes = end.results.find((r: any) => r.userId === me.id);
    const won = end.winner === myTeam;
    const draw = end.winner === null;
    return (
      <Screen edges={[]}>
        <Card style={{ alignItems: 'center', paddingVertical: space(8) }}>
          <Text style={{ fontSize: 56 }}>{draw ? '🤝' : won ? '🏆' : '😢'}</Text>
          <Text style={styles.big} testID="match-result">
            {draw ? '무승부' : won ? '승리!' : '패배'}
          </Text>
          <Text style={styles.score}>
            {teamLabel('A')} {end.score.A} : {end.score.B} {teamLabel('B')}
          </Text>
          {end.reason === 'forfeit' ? (
            <Body style={{ color: colors.inkSoft, marginTop: space(1) }}>
              {s.myForfeit ? `${REASON[s.myForfeit] ?? '이탈'}로 몰수패했어요` : '상대의 몰수패로 끝났어요'}
            </Body>
          ) : null}
          {mineRes ? (
            <View style={{ alignItems: 'center', marginTop: space(4), gap: space(1) }}>
              <Text
                style={[styles.delta, { color: mineRes.pointsDelta >= 0 ? colors.success : colors.danger }]}
                testID="points-delta">
                {mineRes.pointsDelta >= 0 ? '+' : ''}
                {mineRes.pointsDelta}
                {unit}
              </Text>
              <Body style={{ color: colors.inkSoft }}>
                레이팅 {mineRes.ratingBefore} → {mineRes.ratingAfter}
              </Body>
            </View>
          ) : null}
        </Card>
        <Card>
          <Label>참가자</Label>
          {end.results.map((r: any) => (
            <View key={r.userId} style={styles.resultRow}>
              <Pill text={`${r.team}팀`} />
              <Text style={styles.slotName}>
                {r.nickname}
                {r.forfeited ? ' (몰수패)' : ''}
              </Text>
              <Text style={{ marginLeft: 'auto', fontWeight: '800', color: r.pointsDelta >= 0 ? colors.success : colors.danger }}>
                {r.pointsDelta >= 0 ? '+' : ''}
                {r.pointsDelta}
                {unit}
              </Text>
            </View>
          ))}
        </Card>
        {params.action === 'random' ? (
          <Button title="다시 대결하기" onPress={() => router.setParams({ n: String(Date.now()) })} testID="rematch" />
        ) : null}
        <Button title="나가기" kind="ghost" onPress={() => router.back()} style={{ marginTop: space(2) }} />
      </Screen>
    );
  }

  // ---------- 대결 진행 ----------
  const others = s.players.filter((p) => p.id !== me.id);
  return (
    <Screen edges={[]}>
      <View style={styles.scoreBar}>
        <Text style={[styles.scoreTeam, myTeam === 'A' && styles.mine]} numberOfLines={1}>
          {teamLabel('A')}
        </Text>
        <Text style={styles.scoreNum} testID="scoreboard">
          {s.score.A} : {s.score.B}
        </Text>
        <Text style={[styles.scoreTeam, { textAlign: 'right' }, myTeam === 'B' && styles.mine]} numberOfLines={1}>
          {teamLabel('B')}
        </Text>
      </View>
      <Body style={{ textAlign: 'center', color: colors.inkSoft, marginBottom: space(3) }}>
        {isQuiz
          ? `${QUIZ_BATTLE.maxRounds}문제 ${QUIZ_BATTLE.roundsToWin}선승 · 먼저 맞히면 승리, 틀리면 다시 답할 수 없어요`
          : `${BATTLE.roundsToWin}선승 · 판돈 ${s.stake}P · 먼저 정확하게 암송하면 라운드 승리`}
      </Body>

      {s.myForfeit ? (
        <Card style={{ backgroundColor: colors.dangerSoft }}>
          <Body style={{ color: colors.danger, fontWeight: '700' }}>
            {REASON[s.myForfeit] ?? '이탈'}로 몰수패 처리되었어요. 대결이 끝나면 결과가 표시돼요.
          </Body>
        </Card>
      ) : (
        <View style={styles.warn}>
          <Text style={styles.warnText}>⚠️ 대결 중 화면을 벗어나거나 스크린샷을 찍으면 즉시 몰수패예요.</Text>
        </View>
      )}

      {s.status === 'starting' ? (
        <Card style={{ alignItems: 'center', paddingVertical: space(8) }}>
          <Text style={{ fontSize: 48 }}>⚔️</Text>
          <Text style={styles.big}>대결 시작!</Text>
          <Body style={{ color: colors.inkSoft, marginTop: space(2) }}>
            {others.map((p) => p.nickname).join(', ')}님과 겨뤄요
          </Body>
        </Card>
      ) : null}

      {/* 상대 진행 상황 */}
      {s.status === 'round' ? (
        <Card>
          {others.map((p) => {
            const d = s.done[p.id];
            return (
              <View key={p.id} style={{ marginBottom: space(2) }}>
                <View style={styles.rowBetween}>
                  <Text style={styles.slotName}>
                    {p.nickname} <Text style={{ color: colors.inkSoft, fontSize: 12 }}>{p.team}팀</Text>
                  </Text>
                  <Text style={{ fontSize: 12, color: s.forfeits[p.id] ? colors.danger : colors.inkSoft }}>
                    {s.forfeits[p.id] ? '몰수패' : d ? (d.passed ? '✓ 완료' : isQuiz ? '✗ 오답' : '✗ 실패') : isQuiz ? '생각 중…' : '입력 중…'}
                  </Text>
                </View>
                {isQuiz ? null : (
                  <ProgressBar
                    value={d?.passed ? 1 : s.progress[p.id] ?? 0}
                    color={p.team === myTeam ? colors.primary : colors.danger}
                  />
                )}
              </View>
            );
          })}
        </Card>
      ) : null}

      {s.status === 'round' && s.round && !s.myForfeit ? (
        <RoundView
          key={s.round.round}
          round={s.round}
          submitted={s.submitted}
          onProgress={(revealed, total) => {
            if (revealed === lastRevealed.current) return;
            lastRevealed.current = revealed;
            send({ t: 'round.progress', revealed, total });
          }}
          onChange={(v) => (answer.current = v)}
          onSubmit={(choice) => {
            if (s.submitted) return;
            dispatch({ t: '_submitted' });
            send({ t: 'round.submit', answer: isQuiz ? (choice ?? null) : answer.current });
            answer.current = '';
            lastRevealed.current = -1;
          }}
        />
      ) : null}

      {s.status === 'roundEnd' && s.roundEnd ? (
        <Card style={{ alignItems: 'center' }}>
          <Label>라운드 {s.roundEnd.round} 결과</Label>
          <Text style={[styles.big, { color: s.roundEnd.winner === myTeam ? colors.success : s.roundEnd.winner ? colors.danger : colors.ink }]}>
            {s.roundEnd.winner === null
              ? '아무도 맞히지 못했어요'
              : s.teamSize === 1
                ? s.roundEnd.winner === myTeam
                  ? '라운드 승리!'
                  : '라운드 패배'
                : `${s.roundEnd.winner}팀 승리`}
          </Text>
          {isQuiz ? (
            <View style={{ width: '100%', marginTop: space(3) }}>
              <QuizReveal r={s.roundEnd.answer} />
            </View>
          ) : (
            <Body style={{ marginTop: space(3), textAlign: 'center' }}>
              {s.roundEnd.answer.ref}
              {'\n'}
              {s.roundEnd.answer.text}
            </Body>
          )}
          <Body style={{ color: colors.inkSoft, marginTop: space(3) }}>잠시 후 다음 라운드가 시작돼요…</Body>
        </Card>
      ) : null}

      <Button
        title="기권하기"
        kind="ghost"
        onPress={() => {
          send({ t: 'match.leave' });
          dispatch({ t: 'match.forfeited', reason: 'gave_up' });
        }}
        disabled={!!s.myForfeit}
        style={{ marginTop: space(3) }}
      />
    </Screen>
  );
}

function RoundView({
  round,
  submitted,
  onProgress,
  onChange,
  onSubmit,
}: {
  round: RoundInfo;
  submitted: boolean;
  onProgress: (revealed: number, total: number) => void;
  onChange: (v: string) => void;
  onSubmit: (choice?: number) => void;
}) {
  const remaining = useCountdown(round.deadlineAt, round.serverNow, !submitted);
  useEffect(() => {
    if (remaining !== null && remaining <= 0 && !submitted) onSubmit();
  }, [remaining, submitted, onSubmit]);

  const quiz = round.quiz;
  const [picked, setPicked] = useState<number | null>(null);
  if (quiz) {
    return (
      <View>
        <View style={[styles.rowBetween, { marginBottom: space(3) }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
            <Text style={{ color: colors.gold, fontWeight: '700' }}>문제 {round.round}</Text>
            <DifficultyPill difficulty={quiz.difficulty} />
          </View>
          {remaining !== null ? <Timer ms={remaining} total={round.timeLimitSec * 1000} /> : null}
        </View>
        <Text style={styles.question} testID="battle-question">
          {quiz.question}
        </Text>
        <Choices
          choices={quiz.choices}
          picked={picked}
          disabled={submitted}
          onPick={(i) => {
            setPicked(i);
            onSubmit(i);
          }}
        />
        {submitted ? <Body style={{ textAlign: 'center', color: colors.inkSoft }}>답을 냈어요. 결과를 기다리는 중…</Body> : null}
      </View>
    );
  }
  const verse = round.verse!;

  return (
    <View>
      <View style={[styles.rowBetween, { marginBottom: space(3) }]}>
        <View>
          <Text style={{ color: colors.gold, fontWeight: '700' }}>라운드 {round.round} · 첫 글자 입력</Text>
          <Text style={styles.ref} testID="battle-ref">
            {verse.ref}
          </Text>
        </View>
        {remaining !== null ? <Timer ms={remaining} total={round.timeLimitSec * 1000} /> : null}
      </View>
      {submitted ? (
        <Card style={{ alignItems: 'center' }}>
          <Body>제출했어요. 다른 사람을 기다리는 중…</Body>
        </Card>
      ) : (
        <>
          <InitialsDrill
            text={verse.text}
            practice={false}
            onChange={onChange}
            onProgress={onProgress}
            onComplete={() => onSubmit()}
          />
          <Button title="제출하기" onPress={() => onSubmit()} style={{ marginTop: space(3) }} testID="battle-submit" />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  big: { fontSize: 24, fontWeight: '900', color: colors.ink, marginTop: space(2), textAlign: 'center' },
  code: { fontSize: 40, fontWeight: '900', letterSpacing: 8, color: colors.primary, marginVertical: space(3) },
  slot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(2),
    paddingVertical: space(2),
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  slotName: { fontSize: 15, fontWeight: '700', color: colors.ink, flexShrink: 1 },
  score: { fontSize: 18, fontWeight: '800', color: colors.inkSoft, marginTop: space(2) },
  delta: { fontSize: 28, fontWeight: '900' },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: space(2), paddingVertical: space(2) },
  scoreBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    borderRadius: radius.lg,
    padding: space(4),
    marginBottom: space(2),
  },
  scoreTeam: { flex: 1, color: '#C9D3EA', fontSize: 15, fontWeight: '700' },
  mine: { color: '#F2D59A' },
  scoreNum: { color: '#fff', fontSize: 32, fontWeight: '900', marginHorizontal: space(3) },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  ref: { fontSize: 22, fontWeight: '800', color: colors.ink },
  question: { fontSize: 21, lineHeight: 31, fontWeight: '800', color: colors.ink, marginBottom: space(4) },
  warn: { backgroundColor: colors.dangerSoft, borderRadius: radius.sm, padding: space(3), marginBottom: space(3) },
  warnText: { color: colors.danger, fontSize: 13, fontWeight: '600' },
});
