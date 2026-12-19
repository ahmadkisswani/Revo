import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../i18n";
import { Gallery } from "./Gallery";

const setup = (onDoubleTap = vi.fn(() => "liked" as const)) => {
  const view = render(
    <I18nProvider>
      <Gallery
        urls={["/api/v1/photos/0b7d9a52-1c1e-4f0e-9a51-3f3b2c1d0e9f"]}
        fallback="car"
        onDoubleTap={onDoubleTap}
      />
    </I18nProvider>,
  );
  const track = view.container.querySelector(".gallery__track")!;
  const tap = (x = 100) => {
    fireEvent.pointerDown(track, { clientX: x, clientY: 100 });
    fireEvent.pointerUp(track, { clientX: x, clientY: 100 });
  };
  return { view, tap, onDoubleTap };
};

describe("double tap on a post photo", () => {
  it("likes on a quick double tap and shows the heart", () => {
    const { view, tap, onDoubleTap } = setup();
    tap();
    tap();
    expect(onDoubleTap).toHaveBeenCalledTimes(1);
    expect(view.container.querySelector(".gallery__burst--liked")).not.toBeNull();
  });

  it("does nothing on a single tap", () => {
    const { tap, onDoubleTap } = setup();
    tap();
    expect(onDoubleTap).not.toHaveBeenCalled();
  });

  it("doesn't count a swipe between photos as a tap", () => {
    const { view, onDoubleTap } = setup();
    const track = view.container.querySelector(".gallery__track")!;
    for (let i = 0; i < 2; i++) {
      fireEvent.pointerDown(track, { clientX: 300, clientY: 100 });
      fireEvent.pointerUp(track, { clientX: 100, clientY: 100 });
    }
    expect(onDoubleTap).not.toHaveBeenCalled();
  });
});
