import { randomBytes } from "node:crypto";
import { ACK, DATA, PROBE, frame } from "../shared/wire.ts";
import { blocks, SendWindow, type Width } from "../shared/window.ts";

type Result = { ms: number; loadedMs: number; peak: number };
export function diagnostics(key: Uint8Array, push: (bytes: Uint8Array) => Promise<void>,
  timeoutMs = 12000) {
  let serial = PROBE;
  let active: { id: number; ack(id: number, seq: number): void; finish(error?: Error): void } | undefined;

  function receive(id: number, op: number, seq: number) {
    if (op === ACK && active && (active.id === id || active.id + 1 === id)) active.ack(id, seq);
    if (op !== ACK && op !== DATA) throw Error("Unexpected probe");
  }
  async function sample(size: 32 | 65536, width: Width = 1, extended = false) {
    if (active) throw Error("Measurement already running");
    const id = serial + 1;
    serial += 2;
    const window = new SendWindow(width);
    const count = size === 32 ? 1 : blocks(width, extended);
    const pings = new Map<number, number>();
    const delays: number[] = [];
    let sent = 0, received = 0, elapsed = 0, peak = 0;
    return new Promise<Result>((resolve, reject) => {
      const start = performance.now();
      const timer = setTimeout(() => finish(Error("Probe timeout")), timeoutMs);
      function finish(error?: Error) {
        if (active?.id !== id) return;
        clearTimeout(timer);
        active = undefined;
        if (error) reject(error);
        else {
          delays.sort((a,b) => a - b);
          resolve({ ms: elapsed, loadedMs: Math.round(delays[Math.floor(delays.length / 2)] ?? 0), peak });
        }
      }
      function pump() {
        while (sent < count && window.available && active?.id === id) {
          const seq = window.take();
          sent++;
          peak = Math.max(peak, window.width);
          void push(frame(key, DATA, id, randomBytes(size), seq)).catch(e => finish(e));
          // Separate small messages share the same channel, not the bulk
          // stream's credit. Keep their drain time out of the throughput rate.
          if (extended && size === 65536 && sent % 32 === 16) {
            pings.set(seq, performance.now());
            void push(frame(key, DATA, id + 1, randomBytes(32), seq)).catch(e => finish(e));
          }
        }
      }
      function ack(stream: number, seq: number) {
        if (stream !== id) {
          const when = pings.get(seq);
          if (when === undefined) return;
          pings.delete(seq);
          delays.push(performance.now() - when);
        } else {
          if (!window.acknowledge(seq)) return;
          if (++received === count) elapsed = performance.now() - start;
          else pump();
        }
        timer.refresh();
        if (received === count && !pings.size) finish();
      }
      active = { id, ack, finish };
      pump();
    });
  }
  return { receive, sample, stop: () => active?.finish(Error("Tunnel stopped")) };
}
