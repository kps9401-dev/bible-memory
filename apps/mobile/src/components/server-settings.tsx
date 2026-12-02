// 테스트용: 앱이 접속할 서버 주소를 바꾼다 (PC에서 켠 서버 ↔ 인터넷에 배포한 서버)
import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { DEFAULT_API_URL, checkServer, getApiUrl, normalizeServerUrl, setApiUrl } from '@/lib/api';
import { colors, radius, space } from '@/constants/theme';
import { Body, Button, Label } from './ui';

export function ServerSettings({ onChanged }: { onChanged?: () => void }) {
  const [current, setCurrent] = useState(getApiUrl());
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const apply = async (raw: string | null) => {
    setBusy(true);
    setMessage(null);
    try {
      const url = raw === null ? DEFAULT_API_URL : normalizeServerUrl(raw);
      await checkServer(url);
      await setApiUrl(raw === null ? null : url);
      setCurrent(url);
      setInput('');
      setMessage({ ok: true, text: '연결되었어요.' });
      onChanged?.();
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <Label>현재 서버</Label>
      <Body style={{ marginBottom: space(3) }} >{current}</Body>
      <TextInput
        value={input}
        onChangeText={setInput}
        placeholder="예) 192.168.0.5 또는 https://주소.fly.dev"
        placeholderTextColor={colors.muted}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        testID="server-input"
        style={{
          backgroundColor: colors.bg,
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: colors.line,
          padding: space(3),
          fontSize: 16,
          color: colors.ink,
        }}
      />
      <View style={{ flexDirection: 'row', gap: space(2), marginTop: space(3) }}>
        <Button
          title="연결 확인 후 저장"
          onPress={() => apply(input)}
          loading={busy}
          disabled={!input.trim()}
          style={{ flex: 1 }}
          testID="server-save"
        />
        {current !== DEFAULT_API_URL ? (
          <Button title="기본값" kind="ghost" onPress={() => apply(null)} disabled={busy} />
        ) : null}
      </View>
      {message ? (
        <Body style={{ color: message.ok ? colors.success : colors.danger, marginTop: space(2) }}>{message.text}</Body>
      ) : null}
      <Body style={{ color: colors.inkSoft, fontSize: 13, marginTop: space(2) }}>
        PC에서 서버를 켰다면 PC의 내부 IP 주소를 입력하세요 (휴대폰과 같은 와이파이). 포트를 적지 않으면 4000번을 써요.
      </Body>
    </View>
  );
}
