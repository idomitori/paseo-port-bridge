import { ACK, DATA, OPEN, PROBE, frame, parse } from "../shared/wire.ts";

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
      if (id < PROBE) observe?.(id, op, data.length);
      const ready = opening.get(id);
      const writes = pending.get(id) ?? new Set<Promise<void>>();
      if (op === OPEN) {
        const started = write(bytes);
        opening.set(id, started);
        void started.finally(() => opening.delete(id)).catch(fail);
      } else if (op === DATA) {
        const task = (async () => {
          if (ready) await ready;
          await write(bytes);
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
