export type Sample = (key: string, size: 32 | 65536) => Promise<number>;

export async function benchmark(key: string, sample: Sample, progress: (n: number) => void) {
  const delays: number[] = [];
  let elapsed = 0;
  for (let i = 0; i < 13; i++) {
    progress(i + 1);
    // The sender's clock covers push → peer RPC → ACK, not the control RPC.
    const ms = await sample(key, i < 5 ? 32 : 65536);
    if (i < 5) delays.push(ms);
    else elapsed += ms;
  }
  delays.sort((a, b) => a - b);
  return {
    ackMs: Math.round(delays[2]! * 10) / 10,
    kibPerSec: Math.round(512000 / Math.max(elapsed, 0.001)),
  };
}
