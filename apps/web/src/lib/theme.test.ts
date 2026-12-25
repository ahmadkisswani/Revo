import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyTheme, readTheme, saveTheme, resolveTheme } from "./theme";

function mockDevice(light: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: query.includes("light") ? light : !light,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

describe("theme", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    vi.unstubAllGlobals();
    delete document.documentElement.dataset.theme;
  });

  it("is dark by default (the Revo look)", () => {
    expect(readTheme()).toBe("dark");
    mockDevice(true);
    expect(resolveTheme(readTheme())).toBe("dark");
  });

  it("remembers the choice", () => {
    saveTheme("light");
    expect(readTheme()).toBe("light");
    expect(localStorage.getItem("revo.theme")).toBe("light");
  });

  it("ignores a broken saved value", () => {
    localStorage.setItem("revo.theme", "purple");
    expect(readTheme()).toBe("dark");
  });

  it("follows the device when asked", () => {
    mockDevice(true);
    expect(resolveTheme("device")).toBe("light");
    mockDevice(false);
    expect(resolveTheme("device")).toBe("dark");
  });

  it("sets data-theme on the page", () => {
    applyTheme("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    applyTheme("dark");
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });
});
