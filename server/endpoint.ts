import { createServer, createConnection, type Socket } from "node:net";
import { ACK, DATA, FIN, OPEN, PROBE, RESET, frame, parse } from "../shared/wire.ts";
import { diagnostics } from "./diagnostics.ts";

const host = "127.0.0.1";
type Peer = { socket: Socket; waiting: boolean; reset: boolean; pump(): void };

export function endpoint(side: "listen" | "connect", key: Uint8Array,
  push: (bytes: Uint8Array) => Promise<void>, port = 18080) {
  const probes = diagnostics(key, push);
  const peers = new Map<number, Peer>();
  let next = 0, closed = false;
  function attach(id: number, socket: Socket) {
    const peer: Peer = { socket, waiting: false, reset: false, pump };
    peers.set(id, peer);
    const emit = (op: number, data?: Uint8Array) => {
      if (!closed && !peer.reset) void push(frame(key, op, id, data)).catch(() => socket.destroy());
    };
    socket.setTimeout(120_000, () => socket.destroy());
    socket.on("error", () => socket.destroy());
    socket.on("close", () => {
      peers.delete(id);
      if (!socket.readableEnded || !socket.writableFinished) emit(RESET);
    });
    socket.on("end", () => emit(FIN));
    if (side === "listen") emit(OPEN);
    // One chunk per socket in flight. Resume only after the other backend wrote it.
    function pump() {
      if (peer.waiting || socket.destroyed) return;
      // A single Node read can exceed the wire limit, especially after a pause.
      const chunk = socket.read(Math.min(socket.readableLength, 65536));
      if (!chunk) return;
      peer.waiting = true;
      emit(DATA, chunk);
    }
    socket.on("readable", pump);
  }

  const listener = side === "listen" ? createServer({ allowHalfOpen: true }, socket => {
    if (closed || peers.size >= 24 || next >= PROBE - 1) return socket.destroy();
    attach(++next, socket);
  }) : undefined;
  function stop() {
    closed = true;
    probes.stop();
    listener?.close();
    for (const { socket } of peers.values()) socket.destroy();
    peers.clear();
  }
  async function start() {
    if (!listener) return;
    await new Promise<void>((resolve, reject) => {
      listener.once("error", reject);
      listener.listen({ host, port, exclusive: true }, () => {
        listener.off("error", reject);
        listener.on("error", stop);
        resolve();
      });
    });
  }
  async function receive(bytes: Uint8Array) {
    if (closed) throw Error("Session closed");
    const { id, op, data } = parse(key, bytes);
    if (id >= PROBE) {
      probes.receive(id, op);
      return true;
    }
    const peer = peers.get(id);
    if (op === OPEN) {
      if (side !== "connect" || peer || peers.size >= 24) throw Error("Unexpected connection");
      attach(id, createConnection({ host, port, allowHalfOpen: true }));
    } else if (peer) {
      const { socket } = peer;
      if (op === RESET) {
        peer.reset = true;
        socket.destroy();
      } else if (op === FIN) socket.end();
      else if (op === ACK) {
        if (peer.waiting) {
          peer.waiting = false;
          peer.pump();
        }
      } else if (!socket.destroyed) {
        await new Promise<void>(resolve => socket.write(data, () => resolve()));
      }
    }
    return true;
  }
  function checkSession(token: string) {
    if (closed || Buffer.from(key).toString("hex") !== token) throw Error("Session changed");
  }
  return { start, receive, stop, checkSession, sample: probes.sample, address: () => listener?.address() };
}
