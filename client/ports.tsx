import { openExternalUrl, type PluginScreenProps } from "@getpaseo/plugin/client";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import type { Connections } from "./connections";
import { TCP_WINDOW } from "../shared/window";

const address = "127.0.0.1:18080";
function volume(bytes: number) {
  if (bytes < 1024) return bytes + " Б";
  return bytes < 1048576 ? (bytes / 1024).toFixed(1) + " КиБ" : (bytes / 1048576).toFixed(1) + " МиБ";
}
function explain(message: string) {
  if (/EADDRINUSE/i.test(message)) return "Порт 18080 занят на Windows. Освободите его или остановите другой туннель.";
  if (/another session/i.test(message)) return "Туннель уже используется в другом окне Paseo.";
  return message;
}
type Props = PluginScreenProps & { connections: Connections; hostError(): string };

export function Ports({ theme, layout, connections: c, hostError }: Props) {
  const [, update] = useState(0);
  const [details, setDetails] = useState(false);
  const [browserError, setBrowserError] = useState("");
  useEffect(() => {
    const timer = setInterval(() => update(n => n + 1), 600);
    return () => clearInterval(timer);
  }, []);
  const colors = theme.colors;
  const text = { color: colors.foreground, fontSize: theme.fontSize?.base ?? 14 };
  const muted = { color: colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 13 };
  const row = { flexDirection: "row" as const, alignItems: "center" as const, gap: 10 };
  const line = { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 16 };
  const hosts = [...c.hosts.values()];
  const locals = hosts.filter(h => h.platform === "win32");
  const targets = hosts.filter(h => h.platform === "linux");
  const t = c.tunnel;
  const metrics = t?.measurements;
  const stats = t?.stats();
  const compact = layout.compact;
  const issue = c.error || hostError() || browserError;
  function button(label: string, press: () => void, primary = false) {
    return <Pressable accessibilityRole="button" disabled={c.saving}
      onPress={() => { setBrowserError(""); press(); update(n => n + 1); }}
      style={({ pressed }) => ({ paddingHorizontal: 15, paddingVertical: 10, borderRadius: 8,
        opacity: c.saving ? 0.5 : pressed ? 0.75 : 1,
        backgroundColor: primary ? colors.accent : colors.surface2 })}>
      <Text style={{ ...text, fontWeight: "600", textAlign: "center",
        color: primary ? colors.accentForeground : colors.foreground }}>{label}</Text>
    </Pressable>;
  }
  function open() {
    void openExternalUrl("http://" + address + "/").catch(() =>
      setBrowserError("Скопируйте адрес и откройте его в браузере на Windows."));
  }
  return <ScrollView style={{ backgroundColor: colors.surface0 }}
    contentContainerStyle={{ padding: compact ? 14 : 26, alignItems: "center" }}>
    <View style={{ width: "100%", maxWidth: 820, gap: 16 }}>
      <Text style={{ ...text, fontSize: theme.fontSize?.xl ?? 21, fontWeight: "700" }}>Проброс портов</Text>
      {!!issue && <Text selectable style={{ ...text, color: colors.statusDanger }}>{explain(issue)}</Text>}
      {!locals.length && <Text style={muted}>Ожидание Windows. Проверьте подключение локального хоста и плагин Ports.</Text>}
      {locals.map(local => {
        const choices = local.target ? [local.target] : targets.map(h => h.id);
        if (!choices.length) return <Text key={local.id} style={muted}>Ожидание Linux. Подключите хост с плагином Ports.</Text>;
        return choices.map(target => {
          const remote = targets.find(h => h.id === target);
          const session = t?.local === local && t.remote.id === target ? t : undefined;
          const active = session?.active;
          const running = session && !session.stopped;
          const auto = local.target === target;
          const retry = session && c.retryAt ? Math.max(1, Math.ceil((c.retryAt - Date.now()) / 1000)) : 0;
          const other = t && !t.stopped && !session;
          const state = active ? "Подключено" : !remote ? "Ожидание Linux" :
            running ? "Подключение…" : retry ? "Повтор через " + retry + " с" : "Выключено";
          const tone = active ? colors.statusSuccess : running || retry || !remote ?
            colors.statusWarning : colors.foregroundMuted;
          return <View key={local.id + ":" + target} style={{ borderWidth: 1, borderColor: colors.border,
            backgroundColor: colors.surface1, borderRadius: 14, padding: compact ? 14 : 20, gap: 17 }}>
            <View style={{ ...row, flexWrap: "wrap", justifyContent: "space-between" }}>
              <View style={{ flexShrink: 1, gap: 5 }}>
                <Text selectable style={{ ...text, fontSize: theme.fontSize?.lg ?? 18, fontWeight: "600" }}>{address}</Text>
                <Text selectable style={muted}>Windows → {remote?.label ?? target}:18080</Text>
              </View>
              <View style={{ ...row, gap: 6 }}>
                <View style={{ backgroundColor: tone, borderRadius: 5, width: 8, height: 8 }} />
                <Text style={{ ...muted, color: tone, fontWeight: "600" }}>{state}</Text>
              </View>
            </View>
            {session?.stopped && !!session.status &&
              <Text selectable style={{ ...muted, color: colors.statusWarning }}>{explain(session.status)}</Text>}
            {active && stats && <View style={{ ...row, gap: 16, flexWrap: "wrap" }}>
              <Text style={muted}>TCP: {stats.count}</Text>
              <Text style={muted}>↓ {volume(stats.down)}</Text>
              <Text style={muted}>↑ {volume(stats.up)}</Text>
            </View>}
            {other ? <Text style={muted}>Порт уже используется для другого хоста.</Text> :
              <View style={{ ...row, flexWrap: "wrap" }}>
                {active && button("Открыть в браузере ↗", open, true)}
                {remote && !running && button(retry ? "Повторить сейчас" : "Подключить",
                  () => c.connect(local, remote), true)}
                {(running || !!retry) && button("Остановить", () => void c.stop())}
              </View>}
            {!other && <View style={{ ...line, ...row }}>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={{ ...text, fontWeight: "600" }}>Автоподключение</Text>
                <Text style={muted}>{auto ? "При запуске Paseo и после обрыва связи. Остановка отключит автоподключение."
                  : "Подключать этот порт, когда оба хоста доступны."}</Text>
              </View>
              <Pressable accessibilityLabel="Автоподключение" accessibilityRole="switch"
                accessibilityState={{ checked: auto, disabled: c.saving }} disabled={c.saving}
                onPress={() => void c.setAuto(local, auto ? null : target)}
                style={{ paddingVertical: 8, opacity: c.saving ? 0.5 : 1 }}>
                <View style={{ width: 44, height: 25, borderRadius: 15, padding: 3,
                  alignItems: auto ? "flex-end" : "flex-start", backgroundColor: auto ? colors.accent : colors.border }}>
                  <View style={{ width: 19, height: 19, borderRadius: 10,
                    backgroundColor: auto ? colors.accentForeground : colors.foreground }} />
                </View>
              </Pressable>
            </View>}
            <Pressable style={{ ...line, ...row, justifyContent: "space-between" }}
              onPress={() => setDetails(!details)} accessibilityRole="button" accessibilityState={{ expanded: details }}>
              <Text style={{ ...text, fontWeight: "600" }}>Диагностика</Text>
              <Text style={muted}>{session?.busy ? session.result : details ? "Свернуть −" : "Показать +"}</Text>
            </Pressable>
            {details && <>
              <Text selectable style={muted}>{local.label} · {local.id}{"\n"}Linux · {target}{"\n"}Окно TCP: {TCP_WINDOW} · Только 127.0.0.1</Text>
              {active && metrics && <>
                <Text style={text}>ACK ↓ {metrics.download.ackMs} мс · ↑ {metrics.upload.ackMs} мс</Text>
                <View style={{ gap: 8 }}>
                  {[["Окно", "↓ КиБ/с", "↑ КиБ/с"], ...metrics.download.rates.map((m, i) =>
                    [String(m.width), String(m.kibPerSec), String(metrics.upload.rates[i]?.kibPerSec)])].map(cells =>
                    <View key={cells[0]} style={row}>{cells.map((v, i) =>
                      <Text key={i} style={{ ...text, flex: 1, textAlign: i ? "right" : "left",
                        fontWeight: cells[0] === String(TCP_WINDOW) ? "700" : "400" }}>{v}</Text>)}</View>)}
                </View>
              </>}
              {active && !session.busy && <>
                {!!session.result && <Text selectable style={muted}>{session.result}</Text>}
                {button("Измерить скорость · 60 МиБ", () => void session.test())}
              </>}
            </>}
          </View>;
        });
      })}
    </View>
  </ScrollView>;
}
