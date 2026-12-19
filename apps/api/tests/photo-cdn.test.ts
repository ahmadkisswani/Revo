import { describe, expect, it } from "vitest";
import { photoCdnUrl } from "../src/lib/photos";

describe("photo domain setting", () => {
  it("is used only when it is an https address, without a trailing slash", () => {
    expect(photoCdnUrl({})).toBeNull();
    expect(photoCdnUrl({ PHOTO_CDN_URL: "" })).toBeNull();
    expect(photoCdnUrl({ PHOTO_CDN_URL: "http://photos.example.com" })).toBeNull();
    expect(photoCdnUrl({ PHOTO_CDN_URL: "https://photos.example.com/" })).toBe("https://photos.example.com");
    expect(photoCdnUrl({ PHOTO_CDN_URL: " https://photos.example.com " })).toBe("https://photos.example.com");
  });
});
