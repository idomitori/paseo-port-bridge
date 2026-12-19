export const WINDOWS = [1, 4, 8, 16, 32, 64] as const;
export const LIMITS = [32, 64, 128, 256, "auto"] as const;
export type Width = typeof WINDOWS[number] | typeof LIMITS[number];
export type Mode = number | "auto";
export const MAX_WINDOW = 256;
export const AUTO_MAX = 128;
export const INITIAL_WINDOW = 16;
export function blocks(width: Width, extended = false) {
  return extended ? 512 : typeof width === "number" && width < 16 ? 32 : 128;
}

// Per socket, per direction. Evaluate one window of ACKs at a time.
// Don't grow on idle traffic or immediately react to one late packet.
export class SendWindow {
  private base = 0;
  private next = 0;
  private sent = new Map<number, number>();
  private mode: Mode;
  private delays: number[] = [];
  private baseline = Infinity;
  private saturated = false;
  private hold = 0;
  private clock: () => number;
  width: number;
  constructor(mode: Mode, clock = () => performance.now()) {
    this.mode = mode;
    this.width = mode === "auto" ? INITIAL_WINDOW : mode;
    this.clock = clock;
  }
  configure(mode: Mode) {
    if (mode === this.mode) return;
    this.mode = mode;
    this.width = mode === "auto" ? INITIAL_WINDOW : mode;
    this.delays = [];
    this.saturated = false;
    this.baseline = Infinity;
    this.hold = 0;
  }
  get available() { return this.next - this.base < this.width; }
  get outstanding() { return this.sent.size; }
  take() {
    if (!this.available) throw Error("Window full");
    const seq = this.next++;
    this.sent.set(seq, this.clock());
    if (!this.available) this.saturated = true;
    return seq;
  }
  acknowledge(seq: number) {
    const start = this.sent.get(seq);
    if (start === undefined) return false;
    this.sent.delete(seq);
    while (this.base < this.next && !this.sent.has(this.base)) this.base++;
    if (this.mode === "auto") this.observe(Math.max(1, this.clock() - start));
    return true;
  }
  private observe(ms: number) {
    this.delays.push(ms);
    if (this.delays.length < this.width) return;
    const batch = this.delays.sort((a, b) => a - b);
    const median = batch[Math.floor(batch.length / 2)]!;
    const busy = this.saturated;
    this.saturated = false;
    this.delays = [];
    if (!busy) return;
    this.baseline = Math.min(median, this.baseline * 1.04);
    if (median > this.baseline * 1.6 + 25) {
      this.width = Math.max(8, this.width / 2);
      this.hold = 2;
    } else if (this.hold) this.hold--;
    else if (median <= this.baseline * 1.25 + 15) this.width = Math.min(AUTO_MAX, this.width * 2);
  }
}
