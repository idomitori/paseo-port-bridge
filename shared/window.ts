export const WINDOWS = [1, 4, 8, 16, 32, 64] as const;
export type Width = typeof WINDOWS[number];
export const TCP_WINDOW = 16;
// Shorter baseline avoids a long-running RPC on slower connections.
export function blocks(width: Width) { return width < 16 ? 32 : 128; }

// Release credit only for the contiguous prefix. Duplicate or stale ACKs
// cannot enlarge the window, even if RPC responses arrive out of order.
export class SendWindow {
  private base = 0;
  private next = 0;
  private received = new Set<number>();
  readonly width: Width;
  constructor(width: Width) { this.width = width; }
  get available() { return this.next - this.base < this.width; }
  take() {
    if (!this.available) throw Error("Window full");
    return this.next++;
  }
  acknowledge(seq: number) {
    if (seq < this.base || seq >= this.next || this.received.has(seq)) return false;
    this.received.add(seq);
    while (this.received.delete(this.base)) this.base++;
    return true;
  }
}
