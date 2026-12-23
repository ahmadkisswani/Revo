/**
 * Loudness bars for a voice note's waveform (ADR 0037): the recording split into `count` parts,
 * each the loudest moment scaled to 0–31. Worked out on the phone right after recording, so the
 * server only stores small numbers. Returns undefined if the phone can't read the recording.
 */
export async function voicePeaks(blob: Blob, count = 40): Promise<number[] | undefined> {
  try {
    const Context =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const context = new Context();
    const audio = await context.decodeAudioData(await blob.arrayBuffer());
    void context.close();
    const data = audio.getChannelData(0);
    const size = Math.max(1, Math.floor(data.length / count));
    const raw: number[] = [];
    for (let i = 0; i < count; i++) {
      let max = 0;
      for (let j = i * size; j < Math.min(data.length, (i + 1) * size); j++)
        max = Math.max(max, Math.abs(data[j] ?? 0));
      raw.push(max);
    }
    const top = Math.max(...raw, 0.01);
    return raw.map((v) => Math.round((v / top) * 31));
  } catch {
    return undefined;
  }
}

/** Bars for old voice notes without stored loudness: a steady made-up shape from the id. */
export function placeholderPeaks(seed: string, count = 40): number[] {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return Array.from({ length: count }, (_, i) => {
    h = (h * 1103515245 + 12345) >>> 0;
    return 8 + ((h >> 16) % 20) - Math.round(6 * Math.abs(Math.sin(i / 3)));
  });
}
