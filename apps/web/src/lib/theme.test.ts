import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import {
  applyStartTheme,
  applyTheme,
  readTheme,
  saveTheme,
  resolveTheme,
  useDarkOutsideApp,
  useThemeChoice,
} from "./theme";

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

  it("starts light on app pages before the first screen, never on the landing or sign-in", () => {
    localStorage.setItem("revo.theme", "light");
    applyStartTheme("/");
    expect(document.documentElement.dataset.theme).toBeUndefined();
    applyStartTheme("/sign-in");
    expect(document.documentElement.dataset.theme).toBeUndefined();
    applyStartTheme("/home");
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("follows a change made in another tab", () => {
    const { result } = renderHook(() => useThemeChoice());
    expect(result.current[0]).toBe("dark");
    act(() => {
      localStorage.setItem("revo.theme", "light");
      window.dispatchEvent(new StorageEvent("storage", { key: "revo.theme" }));
    });
    expect(result.current[0]).toBe("light");
  });

  it("puts dark back outside the app, e.g. a signed-out visitor sent from /home to the landing", () => {
    localStorage.setItem("revo.theme", "light");
    applyStartTheme("/home");
    expect(document.documentElement.dataset.theme).toBe("light");
    renderHook(() => useDarkOutsideApp(true));
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });

  it("leaves the theme alone inside the app", () => {
    applyTheme("light");
    renderHook(() => useDarkOutsideApp(false));
    expect(document.documentElement.dataset.theme).toBe("light");
  });
});
