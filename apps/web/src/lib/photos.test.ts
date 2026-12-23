import { afterEach, describe, expect, it } from "vitest";
import { photoSources, setPhotoCdn } from "./photos";

const url = "/api/v1/photos/0b7d9a52-1c1e-4f0e-9a51-3f3b2c1d0e9f";

describe("photoSources", () => {
  afterEach(() => setPhotoCdn(null));

  it("loads through the Worker when there is no photo domain", () => {
    const sources = photoSources(url, "100vw");
    expect(sources.src).toBe(`${url}?w=640`);
    expect("onError" in sources).toBe(false);
  });

  it("loads resized copies from the photo domain, with the Worker as a fallback", () => {
    setPhotoCdn("https://photos.example.com");
    const sources = photoSources(url, "100vw");
    expect(sources.src).toBe(
      "https://photos.example.com/variants/0b7d9a52-1c1e-4f0e-9a51-3f3b2c1d0e9f/640.webp",
    );
    expect(sources.srcSet).toContain("/1600.webp 1600w");
    expect("onError" in sources).toBe(true);
  });

  it("leaves picked files alone", () => {
    setPhotoCdn("https://photos.example.com");
    expect(photoSources("blob:abc", "100vw")).toEqual({ src: "blob:abc" });
  });

  it("loads only the small copy on a slow network", () => {
    Object.defineProperty(navigator, "connection", { value: { effectiveType: "3g" }, configurable: true });
    expect(photoSources(url, "100vw")).toEqual({ src: `${url}?w=320` });
    Object.defineProperty(navigator, "connection", { value: undefined, configurable: true });
  });
});
