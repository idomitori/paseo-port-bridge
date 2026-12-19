import { openExternalUrl, useHosts, type PluginScreenProps } from "@getpaseo/plugin/client";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import type { Connections, Row } from "./connections";
import { Editor } from "./editor";
import { slot } from "../shared/routes";
import { TCP_WINDOW } from "../shared/window";

type Props = PluginScreenProps & { connections: Connections; hostError(): string };
function volume(bytes: number) {
  if (bytes < 1024) return bytes + " Б";
  return bytes < 1048576 ? (bytes / 1024).toFixed(1) + " КиБ" : (bytes / 1048576).toFixed(1) + " МиБ";
}
function explain(message: string, port: number) {
  if (/EADDRINUSE/i.test(message)) return "Порт " + port + " занят на хосте назначения. Выберите другой порт.";
  if (/another session/i.test(message)) return "Этот порт уже используется в другом окне Paseo.";
  return message;
}

export function Ports({ theme, layout, connections: c, hostError }: Props) {
  const [, update] = useState(0);
  const [adding, setAdding] = useState(false);
  const [expanded, setExpanded] = useState("");
  const [confirm, setConfirm] = useState("");
  const [width, setWidth] = useState(0);
  const hosts = useHosts();
  useEffect(() => {
    const timer = setInterval(() => update(n => n + 1), 700);
    return () => clearInterval(timer);
  }, []);
  const rows = [...c.rows.values()];
  const count = rows.filter(r => r.tunnel?.active).length;
  const compact = layout.compact || (width > 0 && width < 880);
  const colors = theme.colors;
  const text = { color: colors.foreground, fontSize: theme.fontSize?.base ?? 14 };
  const muted = { color: colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 13 };
  const line = { flexDirection: "row" as const, alignItems: "center" as const, gap: 8 };
  const border = { borderTopWidth: 1, borderTopColor: colors.border };
  const issue = c.error || hostError();
  const label = (id: string) => hosts.find(h => h.serverId === id)?.label || c.labels.get(id) || id;
  const name = (id: string) => [...c.hosts.keys()].some(k => k !== id && label(k) === label(id))
    ? label(id) + " · " + id.slice(-5) : label(id);
  function button(title: string, action: () => void, kind: "primary" | "quiet" | "danger" | "normal" = "normal") {
    return <Pressable accessibilityRole="button" disabled={c.saving}
      onPress={() => { action(); update(n => n + 1); }}
      style={({pressed}) => ({ borderRadius: 7, paddingVertical: 8, paddingHorizontal: 11,
        opacity: c.saving ? 0.5 : pressed ? 0.7 : 1,
        backgroundColor: kind === "primary" ? colors.accent : kind === "normal" ? colors.surface2 : undefined })}>
      <Text style={{ ...muted, textAlign: "center", fontWeight: "600",
        color: kind === "primary" ? colors.accentForeground : kind === "danger" ? colors.statusDanger : colors.foreground }}>
        {title}
      </Text>
    </Pressable>;
  }
  function cells(source: string, port: string, destination: string, mapped: string, header = false) {
    const hostStyle = { ...(header ? muted : text), flex: 1 };
    const numberStyle = { ...(header ? muted : text), width: 63 };
    return <View style={{ ...line, flex: compact ? undefined : 1, flexDirection: compact ? "column" : "row", alignItems: "stretch" }}>
      <View style={{ ...line, flex: compact ? undefined : 1 }}>
        {compact && <Text style={{ ...muted, width: 60 }}>Откуда</Text>}
        <Text style={hostStyle} numberOfLines={1} selectable>{source}</Text>
        <Text style={numberStyle} selectable>{port}</Text>
      </View>
      {!compact && <Text style={{ ...muted, width: 18 }}>{header ? "" : "→"}</Text>}
      <View style={{ ...line, flex: compact ? undefined : 1 }}>
        {compact && <Text style={{ ...muted, width: 60 }}>Куда</Text>}
        <Text style={hostStyle} numberOfLines={1} selectable>{destination}</Text>
        <Text style={numberStyle} selectable>{mapped}</Text>
      </View>
    </View>;
  }
  function render(row: Row) {
    const {route, tunnel: t} = row;
    const id = slot(route);
    const dest = c.hosts.get(route.destination);
    const online = dest && c.hosts.has(route.source);
    const running = t && !t.stopped;
    const active = t?.active;
    const metrics = t?.measurements;
    const stats = t?.stats();
    const address = "127.0.0.1:" + route.mapped;
    const retry = row.retryAt ? Math.max(1, Math.ceil((row.retryAt - Date.now()) / 1000)) : 0;
    const state = active ? "Активен" : !online ? "Нет связи" : running ? "Запуск…" :
      retry ? "Повтор " + retry + " с" : t?.status ? "Ошибка" : "Выкл.";
    const tone = active ? colors.statusSuccess : running || retry || !online ? colors.statusWarning :
      t?.status ? colors.statusDanger : colors.foregroundMuted;
    const show = expanded === id;
    return <View key={id} style={{ ...border, gap: 12, padding: 14 }}>
      <View style={{ ...line, flexDirection: compact ? "column" : "row", alignItems: compact ? "stretch" : "center" }}>
        {cells(name(route.source), String(route.port), name(route.destination), String(route.mapped))}
        <View style={{ ...line, width: compact ? undefined : 307, flexWrap: "wrap" }}>
          <View style={{ ...line, width: 92, gap: 5 }}>
            <View style={{ backgroundColor: tone, borderRadius: 5, width: 7, height: 7 }} />
            <Text style={{ ...muted, color: tone }}>{state}</Text>
          </View>
          <Pressable accessibilityRole="switch" accessibilityLabel={"Автоподключение " + address}
            accessibilityState={{checked: route.auto, disabled: !dest || c.saving}}
            disabled={!dest || c.saving} onPress={() => void c.change(row, "auto")}
            style={{ ...line, opacity: dest ? 1 : 0.45, paddingVertical: 6, width: compact ? 86 : 44 }}>
            {compact && <Text style={muted}>Авто</Text>}
            <View style={{ backgroundColor: route.auto ? colors.accent : colors.border, padding: 3,
              width: 34, borderRadius: 12, alignItems: route.auto ? "flex-end" : "flex-start" }}>
              <View style={{ width: 14, height: 14, borderRadius: 8,
                backgroundColor: route.auto ? colors.accentForeground : colors.foreground }} />
            </View>
          </Pressable>
          <View style={{ ...line, marginLeft: "auto", gap: 3 }}>
            {online && (running || retry ? button("Стоп", () => void c.change(row, "stop"))
              : button("Запустить", () => c.connect(row), "primary"))}
            {button(show ? "Скрыть" : "Ещё", () => { setExpanded(show ? "" : id); setConfirm(""); }, "quiet")}
          </View>
        </View>
      </View>
      {active && <View style={{ ...line, flexWrap: "wrap", gap: 14 }}>
        {dest?.platform === "win32" && [...c.hosts.values()].filter(h => h.platform === "win32").length === 1 ?
          <Pressable accessibilityRole="link" onPress={() => {
            void openExternalUrl("http://" + address + "/").catch(() => {
              c.error = "Откройте " + address + " на хосте назначения.";
            });
          }}><Text style={{ ...muted, color: colors.accent }}>{address} ↗</Text></Pressable> :
          <Text selectable style={muted}>{address} на {name(route.destination)}</Text>}
        {stats && <Text style={muted}>TCP: {stats.count}    ↓ {volume(stats.down)}    ↑ {volume(stats.up)}</Text>}
      </View>}
      {t?.stopped && !!t.status && <Text selectable style={{ ...muted, color: colors.statusWarning }}>
        {explain(t.status, route.mapped)}
      </Text>}
      {show && <View style={{ backgroundColor: colors.surface0, borderRadius: 8, padding: 12, gap: 12 }}>
        <Text selectable style={muted}>{name(route.source)} · {route.source}{"\n"}{name(route.destination)} · {route.destination}</Text>
        {metrics && active && <>
          <Text style={text}>ACK ↓ {metrics.download.ackMs} мс · ↑ {metrics.upload.ackMs} мс</Text>
          {[["Окно", "↓ КиБ/с", "↑ КиБ/с"], ...metrics.download.rates.map((m, i) =>
            [String(m.width), String(m.kibPerSec), String(metrics.upload.rates[i]?.kibPerSec)])].map(cells =>
            <View key={cells[0]} style={line}>{cells.map((v, i) =>
              <Text key={i} style={{ ...text, flex: 1, textAlign: i ? "right" : "left",
                fontWeight: cells[0] === String(TCP_WINDOW) ? "700" : "400" }}>{v}</Text>)}</View>)}
        </>}
        {active && !!t.result && <Text style={muted}>{t.result}</Text>}
        <View style={{ ...line, flexWrap: "wrap" }}>
          {active && !t.busy && button("Тест скорости · 60 МиБ", () => void t.test())}
          {dest && (confirm !== id ? button("Удалить", () => setConfirm(id), "danger") : <>
            {button("Отмена", () => setConfirm(""))}
            {button("Удалить проброс?", () => { setConfirm(""); setExpanded(""); void c.change(row, "delete"); }, "danger")}
          </>)}
        </View>
      </View>}
    </View>;
  }
  return <ScrollView style={{ backgroundColor: colors.surface0 }} onLayout={e => setWidth(e.nativeEvent.layout.width)}
    contentContainerStyle={{ padding: compact ? 10 : 20, alignItems: "center" }}>
    <View style={{ width: "100%", maxWidth: 1320, gap: 14 }}>
      <View style={{ ...line, flexWrap: "wrap", justifyContent: "space-between" }}>
        <View style={{ gap: 4 }}>
          <Text style={{ ...text, fontSize: theme.fontSize?.xl ?? 21, fontWeight: "700" }}>Проброс портов</Text>
          <Text style={muted}>Активно: {count} из {rows.length} · Хостов онлайн: {c.hosts.size}</Text>
        </View>
        {!adding && button("+ Добавить проброс", () => { c.error = ""; setAdding(true); }, "primary")}
      </View>
      {!!issue && <Text selectable style={{ ...text, color: colors.statusDanger }}>{issue}</Text>}
      {c.hosts.size < 2 && <Text style={muted}>Для проброса нужны два подключённых хоста с плагином Ports.</Text>}
      {adding && <Editor c={c} compact={compact} name={name} theme={theme} close={() => setAdding(false)} />}
      <View style={{ borderWidth: 1, borderRadius: 12, borderColor: colors.border, backgroundColor: colors.surface1 }}>
        {!compact && <View style={{ ...line, padding: 14 }}>
          {cells("Откуда", "Порт", "Куда", "Порт", true)}
          <View style={{ ...line, width: 307 }}>
            <Text style={{ ...muted, width: 92 }}>Статус</Text>
            <Text style={muted}>Авто</Text>
            <Text style={{ ...muted, marginLeft: "auto" }}>Действия</Text>
          </View>
        </View>}
        {rows.length ? rows.map(render) :
          <Text style={{ ...muted, padding: 20 }}>Добавьте проброс, чтобы открыть сервис на другом хосте.</Text>}
      </View>
      <Text style={muted}>Авто подключает порт при появлении обоих хостов. «Стоп» выключает авто, но сохраняет строку.</Text>
    </View>
  </ScrollView>;
}
