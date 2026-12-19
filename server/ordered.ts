import type { Socket } from "node:net";
import { TCP_WINDOW } from "../shared/window.ts";

// Socket.write preserves call order. Each RPC completes on its own write
// callback, so the sender cannot fill the receiver with unlimited data.
export function orderedWriter(socket: Socket) {
  let next = 0;
  const waiting = new Map<number, { data: Uint8Array; done(): void }>();
  socket.once("close", () => {
    for (const entry of waiting.values()) entry.done();
    waiting.clear();
  });
  return (seq: number, data: Uint8Array) => {
    if (seq < next || seq >= next + TCP_WINDOW || waiting.has(seq))
      throw Error("Invalid TCP sequence");
    return new Promise<void>(done => {
      waiting.set(seq, { data, done });
      while (waiting.has(next)) {
        const entry = waiting.get(next)!;
        waiting.delete(next++);
        socket.write(entry.data, () => entry.done());
      }
    });
  };
}
