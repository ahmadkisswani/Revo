import { afterEach, describe, expect, it, vi } from "vitest";
import { voiceFormat } from "./voiceFormat";

describe("voice note format", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("prefers MP4/AAC, which every phone can play", () => {
    vi.stubGlobal("MediaRecorder", { isTypeSupported: () => true });
    expect(voiceFormat()).toEqual({ audioBitsPerSecond: 32_000, mimeType: "audio/mp4;codecs=mp4a.40.2" });
  });

  it("falls back to WebM/Opus on browsers that can't record MP4", () => {
    vi.stubGlobal("MediaRecorder", { isTypeSupported: (t: string) => t.startsWith("audio/webm") });
    expect(voiceFormat().mimeType).toBe("audio/webm;codecs=opus");
  });

  it("lets the browser choose when it supports none of them", () => {
    vi.stubGlobal("MediaRecorder", { isTypeSupported: () => false });
    expect(voiceFormat()).toEqual({ audioBitsPerSecond: 32_000 });
  });
});
