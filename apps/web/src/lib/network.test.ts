import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { reportNetworkFailure, reportNetworkOk, useOnline } from "./network";

describe("network state", () => {
  it("goes offline after two failed requests, and back online after an answer", () => {
    const { result } = renderHook(() => useOnline());
    expect(result.current).toBe(true);
    act(() => reportNetworkFailure());
    expect(result.current).toBe(true);
    act(() => reportNetworkFailure());
    expect(result.current).toBe(false);
    act(() => reportNetworkOk());
    expect(result.current).toBe(true);
  });
});
