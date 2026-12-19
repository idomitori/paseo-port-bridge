// Reserve a full 64 KiB slot even for a short TCP read. FIFO waiters share
// one outbound budget across all live sockets in this plugin process.
export class Budget {
  private remaining: number;
  private queue = new Set<() => void>();
  constructor(slots = 1024) { this.remaining = slots; }
  acquire(wake: () => void) {
    if (!this.remaining || (this.queue.size && this.queue.values().next().value !== wake)) {
      this.queue.add(wake);
      return false;
    }
    this.queue.delete(wake);
    this.remaining--;
    return true;
  }
  release(count = 1) {
    this.remaining += count;
    if (this.queue.size) queueMicrotask(() => {
      while (this.remaining && this.queue.size) {
        const wake = this.queue.values().next().value!;
        // A successful acquire removes the waiter. The pump may requeue
        // itself behind other waiters before returning.
        const before = this.remaining;
        wake();
        if (before === this.remaining) this.queue.delete(wake);
      }
    });
  }
  cancel(wake: () => void) { this.queue.delete(wake); }
}
export const tcpBudget = new Budget();
