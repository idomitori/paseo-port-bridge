import { ACK, DATA, frame, parse } from "../shared/wire.ts";

// Serialize a single TCP connection without blocking unrelated connections.
export function pipe(key: Uint8Array, write: (b: Uint8Array) => Promise<boolean>,
  reply: (b: Uint8Array) => Promise<boolean>, fail: (e: unknown) => void) {
  const pending = new Map<number, Promise<void>>();
  return (bytes: Uint8Array) => {
    try {
      const { id, op } = parse(key, bytes);
      const task = (pending.get(id) ?? Promise.resolve()).then(async () => {
        await write(bytes);
        if (op === DATA) await reply(frame(key, ACK, id));
      }).catch(fail).finally(() => {
        if (pending.get(id) === task) pending.delete(id);
      });
      pending.set(id, task);
    } catch (e) { fail(e); }
  };
}
