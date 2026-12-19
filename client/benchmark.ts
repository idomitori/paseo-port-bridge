import { blocks, WINDOWS, type Width } from "../shared/window.ts";

export type Sample = (key: string, size: 32 | 65536, width: Width) => Promise<number>;

export async function benchmark(key: string, sample: Sample, progress: (label: string) => void) {
  const delays: number[] = [];
  for (let i = 0; i < 5; i++) {
    progress("ACK " + (i + 1) + "/5");
    delays.push(await sample(key, 32, 1));
  }
  delays.sort((a, b) => a - b);
  const rates = [];
  for (const width of WINDOWS) {
    progress("window " + width);
    // One sender-side clock from the first push through the last ACK.
    const ms = await sample(key, 65536, width);
    rates.push({ width, kibPerSec: Math.round(blocks(width) * 64000 / Math.max(ms, 0.001)) });
  }
  return { ackMs: Math.round(delays[2]! * 10) / 10, rates };
}
