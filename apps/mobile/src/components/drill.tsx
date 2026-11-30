// 암송 드릴: 순서 맞추기 / 첫 글자 입력 / 전체 타이핑
// 시간 제한은 서버가 정한 마감 시각 기준, 인증·복습·승급 중 앱을 벗어나면 즉시 실패 처리한다.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { MODE_LABEL, PASS_THRESHOLD, gradeVoice, initialsProgress, splitWords } from '@bm/core';
import { looksPasted, useStrictScreen, type LeaveReason } from '@/lib/anticheat';
import { api, type AttemptResult, type AttemptStart } from '@/lib/api';
import { abortListening, startListening, stopListening } from '@/lib/speech';
import { colors, radius, space } from '@/constants/theme';
import { Body, Button, Card, Label, Pill } from './ui';

export type DrillOutcome =
  | { kind: 'result'; result: AttemptResult; answer: string | string[] }
  | { kind: 'left'; reason: LeaveReason }
  | { kind: 'gave_up' };

interface Props {
  start: AttemptStart;
  /** 결과 화면 아래에 보여줄 버튼들 */
  renderFooter: (outcome: DrillOutcome) => ReactNode;
  onOutcome?: (outcome: DrillOutcome) => void;
}

const PURPOSE_LABEL = {
  practice: '연습',
  certify: '암송 인증',
  review: '복습',
  promotion: '승급 시험',
} as const;

export function Drill({ start, renderFooter, onOutcome }: Props) {
  const { verse, mode, purpose } = start;
  const strict = purpose !== 'practice';
  const [outcome, setOutcome] = useState<DrillOutcome | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const answerRef = useRef<string | string[]>(mode === 'order' ? [] : '');
  const finishedRef = useRef(false);

  const finish = useCallback(
    (o: DrillOutcome) => {
      finishedRef.current = true;
      setOutcome(o);
      onOutcome?.(o);
    },
    [onOutcome],
  );

  const submit = useCallback(async () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setSubmitting(true);
    setError(null);
    const answer = answerRef.current;
    try {
      const result = await api.submit(start.attemptId, answer);
      finish({ kind: 'result', result, answer });
    } catch (e) {
      finishedRef.current = false;
      setError((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  }, [finish, start.attemptId]);

  const giveUp = useCallback(async () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    await api.abort(start.attemptId, 'gave_up').catch(() => undefined);
    finish({ kind: 'gave_up' });
  }, [finish, start.attemptId]);

  // ---- 커닝 방지: 화면 이탈·스크린샷 감지, 캡처 차단 ----
  useStrictScreen(strict, (reason) => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    api.abort(start.attemptId, 'left_screen').catch(() => undefined);
    finish({ kind: 'left', reason });
  });

  // ---- 타이머 (서버 시계 기준) ----
  const remaining = useCountdown(start.deadlineAt, start.serverNow, !outcome);
  useEffect(() => {
    if (remaining !== null && remaining <= 0 && !finishedRef.current) submit();
  }, [remaining, submit]);

  if (outcome) {
    return (
      <View>
        <ResultView outcome={outcome} start={start} />
        {renderFooter(outcome)}
      </View>
    );
  }

  return (
    <View>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.purpose}>
            {PURPOSE_LABEL[purpose]} · {MODE_LABEL[mode]}
          </Text>
          <Text style={styles.ref} testID="drill-ref">
            {verse.ref}
          </Text>
        </View>
        {remaining !== null ? <Timer ms={remaining} total={(start.timeLimitSec ?? 1) * 1000} /> : null}
      </View>

      {strict ? (
        <View style={styles.warn}>
          <Text style={styles.warnText}>⚠️ 이 화면을 벗어나면(앱 전환·홈 버튼·알림창) 즉시 실패로 처리됩니다.</Text>
        </View>
      ) : null}

      {mode === 'order' ? (
        <OrderDrill text={verse.text} answerRef={answerRef} onComplete={submit} />
      ) : mode === 'initials' ? (
        <InitialsDrill
          text={verse.text}
          onChange={(v) => (answerRef.current = v)}
          onComplete={submit}
          practice={!strict}
        />
      ) : mode === 'voice' ? (
        <VoiceDrill
          text={verse.text}
          onChange={(v) => {
            answerRef.current = v;
          }}
          practice={!strict}
        />
      ) : (
        <FullDrill text={verse.text} answerRef={answerRef} practice={!strict} />
      )}

      {error ? <Body style={{ color: colors.danger, marginTop: space(2) }}>{error}</Body> : null}

      <View style={{ gap: space(2), marginTop: space(4) }}>
        {mode !== 'order' ? (
          <Button title="제출하기" onPress={submit} loading={submitting} testID="drill-submit" />
        ) : null}
        {strict ? <Button title="포기하기" kind="ghost" onPress={giveUp} /> : null}
      </View>
      <Text style={styles.passHint}>통과 기준: 정확도 {Math.round(PASS_THRESHOLD[mode] * 100)}% 이상</Text>
    </View>
  );
}

// ---------------- 순서 맞추기 ----------------

function OrderDrill({
  text,
  answerRef,
  onComplete,
}: {
  text: string;
  answerRef: React.MutableRefObject<string | string[]>;
  onComplete: () => void;
}) {
  const words = useMemo(() => splitWords(text), [text]);
  const [chips] = useState(() => shuffle(words.map((w, i) => ({ key: i, word: w }))));
  const [used, setUsed] = useState<Set<number>>(new Set());
  const [placed, setPlaced] = useState<string[]>([]);
  const [wrongKey, setWrongKey] = useState<number | null>(null);
  const [errors, setErrors] = useState(0);

  const tap = (key: number, word: string) => {
    const taps = answerRef.current as string[];
    taps.push(word);
    if (word === words[placed.length]) {
      const next = [...placed, word];
      setPlaced(next);
      setUsed(new Set(used).add(key));
      setWrongKey(null);
      if (next.length === words.length) onComplete();
    } else {
      setWrongKey(key);
      setErrors((n) => n + 1);
    }
  };

  return (
    <View>
      <Card style={{ minHeight: 120 }}>
        <Text style={styles.verseText}>
          {placed.join(' ')}
          <Text style={{ color: colors.muted }}>{placed.length < words.length ? ' ▍' : ''}</Text>
        </Text>
      </Card>
      <View style={styles.rowBetween}>
        <Label>
          {placed.length} / {words.length} 어절
        </Label>
        <Label style={{ color: errors ? colors.danger : colors.inkSoft }}>틀린 횟수 {errors}</Label>
      </View>
      <View style={styles.chips}>
        {chips
          .filter((c) => !used.has(c.key))
          .map((c) => (
            <Pressable
              key={c.key}
              onPress={() => tap(c.key, c.word)}
              style={({ pressed }) => [
                styles.chip,
                wrongKey === c.key && styles.chipWrong,
                pressed && { transform: [{ scale: 0.96 }] },
              ]}>
              <Text style={styles.chipText}>{c.word}</Text>
            </Pressable>
          ))}
      </View>
    </View>
  );
}

// ---------------- 첫 글자 입력 ----------------

export function InitialsDrill({
  text,
  onChange: onInput,
  onComplete,
  onProgress,
  practice,
  disabled,
}: {
  text: string;
  onChange: (value: string) => void;
  onComplete: () => void;
  onProgress?: (revealed: number, total: number) => void;
  practice: boolean;
  disabled?: boolean;
}) {
  const words = useMemo(() => splitWords(text), [text]);
  const [input, setInput] = useState('');
  const [hintAt, setHintAt] = useState<number | null>(null);
  const [pasteWarn, setPasteWarn] = useState(false);
  const progress = initialsProgress(text, input);

  const onChange = (v: string) => {
    // 붙여넣기 차단 (연습 모드 제외)
    if (!practice && looksPasted(input, v)) {
      setPasteWarn(true);
      return;
    }
    setPasteWarn(false);
    setInput(v);
    onInput(v);
    const p = initialsProgress(text, v);
    onProgress?.(p.revealed, words.length);
    if (p.revealed === words.length && !p.wrong) onComplete();
  };

  return (
    <View>
      <Card style={{ minHeight: 120 }}>
        <Text style={styles.verseText}>
          {words.map((w, i) => {
            const shown = i < progress.revealed;
            const isNext = i === progress.revealed;
            const hinted = hintAt === i && !shown;
            return (
              <Text key={i}>
                <Text
                  style={
                    shown
                      ? undefined
                      : hinted
                        ? { color: colors.gold }
                        : isNext
                          ? progress.wrong
                            ? styles.blankWrong
                            : styles.blankNext
                          : styles.blank
                  }>
                  {shown || hinted ? w : '○'.repeat(Array.from(w).length)}
                </Text>
                {i < words.length - 1 ? ' ' : ''}
              </Text>
            );
          })}
        </Text>
      </Card>
      <Label>
        각 어절의 첫 글자(또는 초성)를 순서대로 입력하세요. 예) 태초에 하나님이 → 태하 / ㅌㅎ
      </Label>
      <TextInput
        testID="initials-input"
        value={input}
        onChangeText={onChange}
        editable={!disabled}
        autoFocus
        autoCorrect={false}
        autoCapitalize="none"
        spellCheck={false}
        contextMenuHidden
        style={[styles.input, progress.wrong && { borderColor: colors.danger }]}
        placeholder="첫 글자 입력"
        placeholderTextColor={colors.muted}
      />
      <View style={styles.rowBetween}>
        <Label style={{ color: progress.wrong || pasteWarn ? colors.danger : colors.inkSoft, flex: 1 }}>
          {pasteWarn
            ? '붙여넣기는 사용할 수 없어요. 직접 입력해 주세요.'
            : progress.wrong
              ? '다음 어절의 첫 글자가 틀렸어요. 지우고 다시 입력하세요.'
              : ' '}
        </Label>
        <Label>
          {progress.revealed} / {words.length}
        </Label>
      </View>
      {practice ? (
        <Button
          title="힌트: 다음 어절 보기"
          kind="secondary"
          onPress={() => setHintAt(progress.revealed)}
          style={{ marginTop: space(2) }}
        />
      ) : null}
    </View>
  );
}

// ---------------- 전체 타이핑 ----------------

function FullDrill({
  text,
  answerRef,
  practice,
}: {
  text: string;
  answerRef: React.MutableRefObject<string | string[]>;
  practice: boolean;
}) {
  const [input, setInput] = useState('');
  const [peek, setPeek] = useState(false);
  const [pasteWarn, setPasteWarn] = useState(false);
  const target = Array.from(text.replace(/[^\p{L}\p{N}]/gu, '')).length;
  const typed = Array.from(input.replace(/[^\p{L}\p{N}]/gu, '')).length;

  return (
    <View>
      {practice && peek ? (
        <Card style={{ backgroundColor: colors.goldSoft }}>
          <Text style={styles.verseText}>{text}</Text>
        </Card>
      ) : null}
      <TextInput
        testID="full-input"
        value={input}
        onChangeText={(v) => {
          if (!practice && looksPasted(input, v)) {
            setPasteWarn(true);
            return;
          }
          setPasteWarn(false);
          setInput(v);
          answerRef.current = v;
        }}
        multiline
        autoFocus
        autoCorrect={false}
        spellCheck={false}
        contextMenuHidden
        textAlignVertical="top"
        style={[styles.input, { minHeight: 160, fontSize: 17, lineHeight: 26 }]}
        placeholder="구절 전체를 입력하세요 (띄어쓰기·문장부호는 채점하지 않아요)"
        placeholderTextColor={colors.muted}
      />
      <View style={styles.rowBetween}>
        <Label style={{ color: pasteWarn ? colors.danger : colors.inkSoft }}>
          {pasteWarn ? '붙여넣기는 사용할 수 없어요.' : '입력 글자'}
        </Label>
        <Label>
          {typed} / 약 {target}자
        </Label>
      </View>
      {practice ? (
        <Button
          title={peek ? '본문 숨기기' : '본문 잠깐 보기'}
          kind="secondary"
          onPress={() => setPeek((p) => !p)}
          style={{ marginTop: space(2) }}
        />
      ) : null}
    </View>
  );
}

// ---------------- 음성 암송 ----------------

export function VoiceDrill({
  text,
  onChange,
  practice,
}: {
  text: string;
  onChange: (transcript: string) => void;
  practice: boolean;
}) {
  const [listening, setListening] = useState(false);
  const [finalText, setFinalText] = useState('');
  const [interim, setInterim] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [peek, setPeek] = useState(false);
  const cleanup = useRef<(() => void) | null>(null);
  const finalRef = useRef('');

  const heard = `${finalText} ${interim}`.trim();
  useEffect(() => {
    onChange(heard);
  }, [heard, onChange]);

  // 화면을 떠나면 인식 중지
  useEffect(
    () => () => {
      cleanup.current?.();
      abortListening();
    },
    [],
  );

  const start = () => {
    setError(null);
    setListening(true);
    cleanup.current?.();
    cleanup.current = startListening(splitWords(text), {
      onResult: (transcript, isFinal) => {
        if (isFinal) {
          finalRef.current = `${finalRef.current} ${transcript}`.trim();
          setFinalText(finalRef.current);
          setInterim('');
        } else {
          setInterim(transcript);
        }
      },
      onEnd: () => {
        setListening(false);
        // 끝날 때 남은 중간 결과도 확정
        setInterim((rest) => {
          if (rest) {
            finalRef.current = `${finalRef.current} ${rest}`.trim();
            setFinalText(finalRef.current);
          }
          return '';
        });
      },
      onError: (message) => {
        setError(message);
        setListening(false);
      },
    });
  };

  const stop = () => {
    stopListening();
  };

  const reset = () => {
    abortListening();
    cleanup.current?.();
    finalRef.current = '';
    setFinalText('');
    setInterim('');
    setListening(false);
  };

  const live = practice && heard ? Math.round(gradeVoice(text, heard).accuracy * 100) : null;

  return (
    <View>
      {practice && peek ? (
        <Card style={{ backgroundColor: colors.goldSoft }}>
          <Text style={styles.verseText}>{text}</Text>
        </Card>
      ) : null}

      <Card style={{ minHeight: 140 }}>
        <Label>{listening ? '🔴 듣고 있어요…' : '인식된 내용'}</Label>
        <Text style={styles.verseText} testID="voice-transcript">
          {finalText}
          {interim ? <Text style={{ color: colors.muted }}> {interim}</Text> : null}
          {!heard ? <Text style={{ color: colors.muted }}>마이크 버튼을 누르고 구절을 소리 내어 암송하세요.</Text> : null}
        </Text>
      </Card>

      <Pressable
        testID="voice-mic"
        accessibilityRole="button"
        accessibilityLabel={listening ? '말하기 멈추기' : '말하기 시작'}
        onPress={listening ? stop : start}
        style={({ pressed }) => [styles.mic, listening && styles.micOn, pressed && { transform: [{ scale: 0.96 }] }]}>
        <Text style={styles.micIcon}>{listening ? '⏹' : '🎙️'}</Text>
        <Text style={[styles.micText, listening && { color: '#fff' }]}>
          {listening ? '멈추기' : heard ? '이어서 말하기' : '말하기 시작'}
        </Text>
      </Pressable>

      {error ? <Body style={{ color: colors.danger, marginTop: space(2) }}>{error}</Body> : null}

      <View style={[styles.rowBetween, { alignItems: 'center' }]}>
        <Pressable onPress={reset} disabled={!heard && !listening}>
          <Label style={{ color: heard ? colors.primary : colors.muted }}>↺ 처음부터 다시</Label>
        </Pressable>
        {live !== null ? <Label>일치도 약 {live}%</Label> : null}
      </View>

      {practice ? (
        <Button
          title={peek ? '본문 숨기기' : '본문 잠깐 보기'}
          kind="secondary"
          onPress={() => setPeek((p) => !p)}
          style={{ marginTop: space(2) }}
        />
      ) : null}
      <Body style={{ color: colors.inkSoft, marginTop: space(2), fontSize: 13 }}>
        조용한 곳에서 또박또박 말해 주세요. 띄어쓰기·맞춤법·옛말 표기(예: 볼찌어다 → 볼지어다)는 채점에 거의 영향이 없어요.
      </Body>
    </View>
  );
}

// ---------------- 결과 ----------------

function ResultView({ outcome, start }: { outcome: DrillOutcome; start: AttemptStart }) {
  if (outcome.kind !== 'result') {
    const left = outcome.kind === 'left';
    const shot = outcome.kind === 'left' && outcome.reason === 'screenshot';
    return (
      <Card style={{ alignItems: 'center', paddingVertical: space(8) }}>
        <Text style={{ fontSize: 48 }}>{left ? '🚫' : '🏳️'}</Text>
        <Text style={styles.resultTitle}>
          {shot ? '스크린샷이 감지되어 실패했어요' : left ? '화면을 벗어나 실패했어요' : '포기했어요'}
        </Text>
        <Body style={{ textAlign: 'center', color: colors.inkSoft }}>
          {left
            ? '공정한 암송을 위해 인증·복습·승급 시험 중에는 다른 화면으로 이동할 수 없어요.'
            : '충분히 연습한 뒤 다시 도전해 보세요.'}
        </Body>
      </Card>
    );
  }
  const { result, answer } = outcome;
  const title = result.passed
    ? '암송 성공!'
    : result.result === 'timeout'
      ? '시간 초과'
      : result.result === 'suspicious'
        ? '입력이 너무 빨라 인정되지 않았어요'
        : '조금 더 연습해요';
  return (
    <View>
      <Card style={{ alignItems: 'center', paddingVertical: space(6) }}>
        <Text style={{ fontSize: 48 }}>{result.passed ? '🎉' : result.result === 'timeout' ? '⏰' : '📖'}</Text>
        <Text style={styles.resultTitle} testID="result-title">
          {title}
        </Text>
        <Text style={styles.accuracy}>정확도 {Math.round(result.accuracy * 100)}%</Text>
        {result.awards.length ? (
          <View style={{ marginTop: space(3), gap: space(1), alignItems: 'center' }}>
            {result.awards.map((a, i) => (
              <Pill key={i} text={`+${a.amount}P  ${a.reason}`} color={colors.gold} bg={colors.goldSoft} />
            ))}
          </View>
        ) : start.purpose === 'practice' ? (
          <Body style={{ color: colors.inkSoft, marginTop: space(2) }}>연습 모드는 포인트가 없어요.</Body>
        ) : null}
      </Card>
      <Card>
        <Label>정답 · {start.verse.ref}</Label>
        <Text style={styles.verseText}>{result.correctText}</Text>
        {typeof answer === 'string' && answer.trim() ? (
          <>
            <Label style={{ marginTop: space(3) }}>내 입력</Label>
            <Body>{answer}</Body>
          </>
        ) : null}
      </Card>
    </View>
  );
}

// ---------------- 타이머 ----------------

export function useCountdown(deadlineAt: number | null, serverNow: number, running: boolean): number | null {
  // 기기 시계와 서버 시계 차이 보정
  const offset = useRef(serverNow - Date.now()).current;
  const calc = () => (deadlineAt === null ? null : deadlineAt - (Date.now() + offset));
  const [remaining, setRemaining] = useState<number | null>(calc);
  useEffect(() => {
    if (deadlineAt === null || !running) return;
    const t = setInterval(() => setRemaining(calc()), 250);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deadlineAt, running]);
  return remaining;
}

export function Timer({ ms, total }: { ms: number; total: number }) {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  const urgent = ms < total * 0.25;
  return (
    <View style={[styles.timer, urgent && { backgroundColor: colors.dangerSoft }]}>
      <Text style={[styles.timerText, urgent && { color: colors.danger }]} testID="timer">
        {Math.floor(sec / 60)}:{String(sec % 60).padStart(2, '0')}
      </Text>
    </View>
  );
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: space(3) },
  purpose: { fontSize: 13, fontWeight: '700', color: colors.gold },
  ref: { fontSize: 24, fontWeight: '800', color: colors.ink, marginTop: 2 },
  warn: {
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.sm,
    padding: space(3),
    marginBottom: space(3),
  },
  warnText: { color: colors.danger, fontSize: 13, fontWeight: '600' },
  verseText: { fontSize: 18, lineHeight: 30, color: colors.ink },
  blank: { color: colors.line },
  blankNext: { color: colors.primary, textDecorationLine: 'underline' },
  blankWrong: { color: colors.danger, textDecorationLine: 'underline' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', marginTop: space(2) },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space(2), marginTop: space(3) },
  chip: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.sm,
    paddingHorizontal: space(3),
    paddingVertical: space(2),
  },
  chipWrong: { borderColor: colors.danger, backgroundColor: colors.dangerSoft },
  chipText: { fontSize: 16, color: colors.ink },
  input: {
    backgroundColor: colors.card,
    borderWidth: 2,
    borderColor: colors.line,
    borderRadius: radius.md,
    padding: space(3),
    fontSize: 20,
    color: colors.ink,
  },
  timer: {
    backgroundColor: colors.primarySoft,
    borderRadius: radius.md,
    paddingHorizontal: space(3),
    paddingVertical: space(2),
    minWidth: 76,
    alignItems: 'center',
  },
  timerText: { fontSize: 22, fontWeight: '800', color: colors.primary, fontVariant: ['tabular-nums'] },
  resultTitle: { fontSize: 24, fontWeight: '800', color: colors.ink, marginTop: space(2) },
  accuracy: { fontSize: 16, color: colors.inkSoft, marginTop: space(1) },
  passHint: { textAlign: 'center', color: colors.muted, fontSize: 12, marginTop: space(3) },
  mic: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space(2),
    backgroundColor: colors.primarySoft,
    borderRadius: radius.pill,
    paddingVertical: space(4),
    marginTop: space(1),
  },
  micOn: { backgroundColor: colors.danger },
  micIcon: { fontSize: 24 },
  micText: { fontSize: 17, fontWeight: '800', color: colors.primary },
});
