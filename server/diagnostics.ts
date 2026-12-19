import { randomBytes } from "node:crypto";
import { ACK, DATA, PROBE, frame } from "../shared/wire.ts";

// Reserved IDs never enter the TCP socket table. Each sample has its own ID
// so a late ACK cannot satisfy the next measurement.
export function diagnostics(key: Uint8Array, push: (bytes: Uint8Array) => Promise<void>,
  timeoutMs = 5000) {
  let seq = PROBE;
  let pending: { id: number; finish(error?: Error): void } | undefined;

  function receive(id: number, op: number) {
    if (op === ACK && pending?.id === id) pending.finish();
    if (op !== ACK && op !== DATA) throw Error("Unexpected probe");
  }
  async function sample(size: number) {
    if (pending) throw Error("Measurement already running");
    const id = ++seq;
    const bytes = frame(key, DATA, id, randomBytes(size));
    const start = performance.now();
    return new Promise<number>((resolve, reject) => {
      const timer = setTimeout(() => finish(Error("Probe timeout")), timeoutMs);
      function finish(error?: Error) {
        if (pending?.id !== id) return;
        clearTimeout(timer);
        pending = undefined;
        if (error) reject(error);
        else resolve(performance.now() - start);
      }
      pending = { id, finish };
      void push(bytes).catch(e => finish(e));
    });
  }
  return { receive, sample, stop: () => pending?.finish(Error("Tunnel stopped")) };
}
