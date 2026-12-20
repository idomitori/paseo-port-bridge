import { Platform } from "react-native";

export function sessionKey() {
  if (Platform.OS !== "web") throw Error("Use Paseo Desktop");
  return globalThis.crypto.getRandomValues(new Uint8Array(16));
}

// React Native Web does not forward the browser's title prop on Pressable.
export function setTooltip(node: unknown, title: string) {
  if (Platform.OS === "web")
    (node as { setAttribute?(key: string, value: string): void } | null)?.setAttribute?.("title", title);
}

type PickerEvent = { target: unknown; key?: string; preventDefault(): void; stopPropagation(): void };
type PickerListener = (event: PickerEvent) => void;
type WebView = {
  ownerDocument: {
    addEventListener(type: string, handler: PickerListener, capture: boolean): void;
    removeEventListener(type: string, handler: PickerListener, capture: boolean): void;
  };
  contains(target: unknown): boolean;
  getBoundingClientRect(): { top: number; bottom: number };
};

// React Native Web exposes the backing elements on View refs. Keep the
// listeners local to this open menu and its document (not the whole app).
export function watchPicker(trigger: unknown, popup: unknown, viewport: unknown,
    place: (above: boolean, room: number) => void, close: (restoreFocus: boolean) => void) {
  if (Platform.OS !== "web" || !trigger || !popup || !viewport) return;
  const field = trigger as WebView, list = popup as WebView;
  const rect = field.getBoundingClientRect();
  const bounds = (viewport as WebView).getBoundingClientRect();
  const above = rect.top - bounds.top - 8;
  const below = bounds.bottom - rect.bottom - 8;
  const flip = below < 240 && above > below;
  place(flip, Math.max(0, Math.floor(flip ? above : below)));

  return watchDismiss(list, close, field, viewport);
}

export function watchDismiss(container: unknown, close: (restoreFocus: boolean) => void,
    trigger?: WebView, viewport?: unknown) {
  if (Platform.OS !== "web" || !container) return;
  const list = container as WebView;
  const doc = list.ownerDocument;
  const outside: PickerListener = e => {
    if (!trigger?.contains(e.target) && !list.contains(e.target)) close(false);
  };
  const escape: PickerListener = e => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    close(list.contains(e.target));
  };
  const scroll: PickerListener = e => { if (viewport && e.target === viewport) close(false); };
  const handlers: [string, PickerListener][] = [
    ["pointerdown", outside], ["focusin", outside], ["keydown", escape], ["scroll", scroll],
  ];
  for (const [type, handler] of handlers) doc.addEventListener(type, handler, true);
  return () => {
    for (const [type, handler] of handlers) doc.removeEventListener(type, handler, true);
  };
}
