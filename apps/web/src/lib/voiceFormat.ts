/**
 * Voice notes in a format every phone can play: MP4/AAC where the browser can record it (iPhone
 * Safari, newer Chrome and Edge), else the browser's own (WebM/Opus on older Android Chrome).
 * 32 kbit/s is plenty for a voice and keeps files small.
 */
const FORMATS = ["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/webm;codecs=opus"];

export function voiceFormat(): MediaRecorderOptions {
  const supported = (type: string) =>
    typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported?.(type) === true;
  const mimeType = FORMATS.find(supported);
  return { audioBitsPerSecond: 32_000, ...(mimeType ? { mimeType } : {}) };
}
