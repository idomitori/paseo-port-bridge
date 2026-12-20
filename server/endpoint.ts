import { createServer, createConnection, type Socket } from "node:net";
import { ACK, DATA, FIN, OPEN, OPEN_DATA, PROBE, RESET, frame, parse } from "../shared/wire.ts";
import { diagnostics } from "./diagnostics.ts";

import { tcpBudget } from "./budget.ts";
import { SendWindow, type Mode } from "../shared/window.ts";
import { orderedWriter } from "./ordered.ts";

const host = "127.0.0.1";
type Peer = { socket: Socket; window: SendWindow; write: ReturnType<typeof orderedWriter>; reset: boolean; pump(): void };

export function endpoint(side: "listen" | "connect", key: Uint8Array,
  push: (bytes: Uint8Array) => Promise<void>, port = 18080, mode: Mode = "auto", onFailure?: () => void) {
  const probes = diagnostics(key, push);
  const peers = new Map<number, Peer>();
  let next = 0, closed = false;
  function attach(id: number, socket: Socket) {
    const peer: Peer = { socket, window: new SendWindow(mode), write: orderedWriter(socket), reset: false, pump };
    peers.set(id, peer);
    const emit = (op: number, data?: Uint8Array, seq = 0) => {
      if (!closed && !peer.reset) void push(frame(key, op, id, data, seq)).catch(() => socket.destroy());
    };
    // Give client-first protocols one short turn to supply their first bytes.
    // Server-first protocols still get a standalone OPEN after the deadline.
    let first = side === "listen";
    function open() {
      if (first) emit(OPEN);
      first = false;
    }
    const deadline = first ? setTimeout(open, 15) : undefined;
    socket.setTimeout(120_000, () => socket.destroy());
    socket.on("error", () => socket.destroy());
    socket.on("close", () => {
      clearTimeout(deadline);
      tcpBudget.cancel(pump);
      tcpBudget.release(peer.window.outstanding);
      peers.delete(id);
      if (!socket.readableEnded || !socket.writableFinished) emit(RESET);
    });
    socket.on("end", () => { open(); emit(FIN); });
    function pump() {
      while (peer.window.available && !socket.destroyed && !closed) {
        if (!socket.readableLength) { socket.read(0); break; }
        if (!tcpBudget.acquire(pump)) break;
        const chunk = socket.read(Math.min(socket.readableLength, 65536));
        if (!chunk) { tcpBudget.release(); break; }
        emit(first ? OPEN_DATA : DATA, chunk, peer.window.take());
        first = false;
      }
    }
    socket.on("readable", pump);
  }

  function makeListener() {
    const server = createServer({ allowHalfOpen: true }, socket => {
      // A replacement may be bound while settings are being saved. Only
      // the committed listener may attach new sockets to this session.
      if (closed || server !== listener || peers.size >= 24 || next >= PROBE - 1) return socket.destroy();
      attach(++next, socket);
    });
    return server;
  }
  let listener = side === "listen" ? makeListener() : undefined;
  let staged: ReturnType<typeof makeListener> | undefined;
  function stop() {
    if (closed) return;
    closed = true;
    probes.stop();
    staged?.close();
    listener?.close();
    for (const { socket } of peers.values()) socket.destroy();
    peers.clear();
  }
  async function start(signal?: AbortSignal) {
    if (signal?.aborted) stop();
    if (closed) throw Error("Listener startup canceled");
    if (listener) await bind(listener, port, signal);
  }
  async function bind(server: ReturnType<typeof makeListener>, target: number, signal?: AbortSignal) {
    await new Promise<void>((resolve, reject) => {
      function cleanup() {
        server.off("listening", ready);
        server.off("close", canceled);
        server.off("error", failed);
        signal?.removeEventListener("abort", stop);
      }
      function failed(error: Error) { cleanup(); reject(error); }
      function canceled() { failed(Error("Listener startup canceled")); }
      function ready() {
        if (closed) return canceled();
        cleanup();
        server.on("error", () => {
          if (server !== listener) { server.close(); return; }
          if (!closed) { stop(); onFailure?.(); }
        });
        resolve();
      }
      signal?.addEventListener("abort", stop, { once: true });
      server.once("close", canceled);
      server.once("error", failed);
      server.once("listening", ready);
      try { server.listen({ host, port: target, exclusive: true }); }
      catch (e) { cleanup(); reject(e); }
    });
  }
  async function prepareMove(target: number) {
    if (!listener?.listening || staged || closed) throw Error("Listener changed. Refresh and retry.");
    const previous = listener;
    const candidate = staged = makeListener();
    function cancel() {
      if (staged !== candidate) return;
      staged = undefined;
      if (candidate.listening) candidate.close();
    }
    try { await bind(candidate, target); }
    catch (e) { cancel(); throw e; }
    return {
      cancel,
      commit() {
        if (closed || staged !== candidate || !candidate.listening) return false;
        staged = undefined;
        listener = candidate;
        // close() stops accepting immediately, but leaves accepted TCP
        // connections attached to the existing session until they drain.
        previous.close();
        return true;
      },
    };
  }
  async function receive(bytes: Uint8Array) {
    if (closed) throw Error("Session closed");
    const { id, op, data, seq } = parse(key, bytes);
    if (id >= PROBE) {
      probes.receive(id, op, seq);
      return true;
    }
    if (op === OPEN || op === OPEN_DATA) {
      const peer = peers.get(id);
      if (side !== "connect" || peer || peers.size >= 24) throw Error("Unexpected connection");
      attach(id, createConnection({ host, port, allowHalfOpen: true }));
      if (op === OPEN) return true;
    }
    const peer = peers.get(id);
    if (peer) {
      const { socket } = peer;
      if (op === RESET) {
        peer.reset = true;
        socket.destroy();
      } else if (op === FIN) socket.end();
      else if (op === ACK) {
        if (peer.window.acknowledge(seq)) {
          tcpBudget.release();
          peer.pump();
        }
      } else if (!socket.destroyed) {
        await peer.write(seq, data);
      }
    }
    return true;
  }
  function checkSession(token: string) {
    if (closed || Buffer.from(key).toString("hex") !== token) throw Error("Session changed");
  }
  function configure(next: Mode) {
    mode = next;
    for (const peer of peers.values()) {
      peer.window.configure(mode);
      peer.pump();
    }
  }
  return { start, prepareMove, receive, stop, checkSession, configure, sample: probes.sample, address: () => listener?.address() };
}
