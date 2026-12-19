import { blocks, LIMITS, WINDOWS, type Width } from "../shared/window.ts";

export type Sample = (key: string, size: 32 | 65536, width: Width, extended: boolean) =>
  Promise<{ ms: number; loadedMs: number; peak: number }>;

export async function benchmark(key: string, sample: Sample, progress: (label: string) => void,
  extended = false) {
  const delays: number[] = [];
  for (let i = 0; i < 5; i++) {
    progress("ACK " + (i + 1) + "/5");
    delays.push((await sample(key, 32, 1, false)).ms);
  }
  delays.sort((a, b) => a - b);
  const rates = [];
  for (const width of extended ? LIMITS : WINDOWS) {
    progress("window " + width);
    const { ms, loadedMs, peak } = await sample(key, 65536, width, extended);
    const kibPerSec = Math.round(blocks(width, extended) * 64000 / Math.max(ms, 0.001));
    rates.push({ width, kibPerSec, loadedMs, peak });
  }
  return { ackMs: Math.round(delays[2]! * 10) / 10, rates };
}
