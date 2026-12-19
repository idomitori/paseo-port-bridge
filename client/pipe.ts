import { ACK, DATA, OPEN, OPEN_DATA, PROBE, frame, parse } from "../shared/wire.ts";

// OPEN is a barrier. DATA RPCs overlap; the receiver orders socket writes.
// Never submit FIN or RESET until the outstanding writes have settled.
export function pipe(key: Uint8Array, write: (b: Uint8Array) => Promise<boolean>,
  reply: (b: Uint8Array) => Promise<boolean>, fail: (e: unknown) => void,
  observe?: (id: number, op: number, size: number) => void) {
  const opening = new Map<number, Promise<boolean>>();
  const pending = new Map<number, Set<Promise<void>>>();
  return (bytes: Uint8Array) => {
    try {
      const { id, op, data, seq } = parse(key, bytes);
      if (id < PROBE) {
        if (op === OPEN_DATA) observe?.(id, OPEN, 0);
        observe?.(id, op === OPEN_DATA ? DATA : op, data.length);
      }
      const ready = opening.get(id);
      const writes = pending.get(id) ?? new Set<Promise<void>>();
      const started = op === OPEN || op === OPEN_DATA ? write(bytes) : undefined;
      if (started) {
        opening.set(id, started);
        void started.finally(() => opening.delete(id)).catch(fail);
      }
      if (op === OPEN) return;
      if (op === DATA || op === OPEN_DATA) {
        const task = (async () => {
          if (ready) await ready;
          await (started ?? write(bytes));
          await reply(frame(key, ACK, id, undefined, seq));
        })().catch(fail).finally(() => {
          writes.delete(task);
          if (!writes.size) pending.delete(id);
        });
        writes.add(task);
        pending.set(id, writes);
      } else {
        void Promise.all([ready, ...writes]).then(() => write(bytes)).catch(fail);
      }
    } catch (e) { fail(e); }
  };
}
