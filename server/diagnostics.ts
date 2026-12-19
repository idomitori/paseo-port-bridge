import { randomBytes } from "node:crypto";
import { ACK, DATA, PROBE, frame } from "../shared/wire.ts";
import { blocks, SendWindow, type Width } from "../shared/window.ts";

// One synthetic stream per run. It uses the TCP sender's credit rules and
// Desktop pipe, but the destination discards DATA instead of opening a socket.
export function diagnostics(key: Uint8Array, push: (bytes: Uint8Array) => Promise<void>,
  timeoutMs = 12000) {
  let serial = PROBE;
  let active: { id: number; ack(seq: number): void; finish(error?: Error): void } | undefined;

  function receive(id: number, op: number, seq: number) {
    if (op === ACK && active?.id === id) active.ack(seq);
    if (op !== ACK && op !== DATA) throw Error("Unexpected probe");
  }
  async function sample(size: 32 | 65536, width: Width = 1) {
    if (active) throw Error("Measurement already running");
    const id = ++serial;
    const window = new SendWindow(width);
    const count = size === 32 ? 1 : blocks(width);
    const packets = Array.from({ length: count }, (_, n) =>
      frame(key, DATA, id, randomBytes(size), n));
    let sent = 0, received = 0;
    return new Promise<number>((resolve, reject) => {
      const start = performance.now();
      const timer = setTimeout(() => finish(Error("Probe timeout")), timeoutMs);
      function finish(error?: Error) {
        if (active?.id !== id) return;
        clearTimeout(timer);
        active = undefined;
        if (error) reject(error);
        else resolve(performance.now() - start);
      }
      function pump() {
        while (sent < count && window.available && active?.id === id) {
          window.take();
          void push(packets[sent++]!).catch(e => finish(e));
        }
      }
      function ack(seq: number) {
        if (!window.acknowledge(seq)) return;
        timer.refresh();
        if (++received === count) finish();
        else pump();
      }
      active = { id, ack, finish };
      pump();
    });
  }
  return { receive, sample, stop: () => active?.finish(Error("Tunnel stopped")) };
}
