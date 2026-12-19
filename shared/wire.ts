// A random 16-byte session capability, operation, and big-endian connection id and sequence.
export const OPEN = 1, DATA = 2, FIN = 3, RESET = 4, ACK = 5, OPEN_DATA = 6;
export const PROBE = 0x80000000;
export const HEADER = 25;
export function frame(key: Uint8Array, op: number, id: number, data?: Uint8Array, seq = 0) {
  const bytes = new Uint8Array(HEADER + (data?.length ?? 0));
  bytes.set(key);
  bytes[16] = op;
  new DataView(bytes.buffer).setUint32(17, id);
  new DataView(bytes.buffer).setUint32(21, seq);
  if (data) bytes.set(data, HEADER);
  return bytes;
}

export function parse(key: Uint8Array, bytes: Uint8Array) {
  if (bytes.length < HEADER || bytes.length > HEADER + 65536 ||
      key.some((v, i) => bytes[i] !== v)) throw Error("Invalid session or size");
  const op = bytes[16]!;
  const id = new DataView(bytes.buffer, bytes.byteOffset, bytes.length).getUint32(17);
  if (!id || op < OPEN || op > OPEN_DATA || (op === DATA || op === OPEN_DATA) !== (bytes.length > HEADER))
    throw Error("Invalid frame");
  const seq = new DataView(bytes.buffer, bytes.byteOffset, bytes.length).getUint32(21);
  return { op, id, seq, data: bytes.subarray(HEADER) };
}
