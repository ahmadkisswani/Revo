import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { I18nProvider } from "../i18n";
import { reportNetworkFailure, reportNetworkOk } from "../lib/network";
import { NetworkGate } from "./NetworkGate";

describe("no internet screen", () => {
  it("replaces the app while offline and offers Try again", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider>
          <NetworkGate>
            <p>the app</p>
          </NetworkGate>
        </I18nProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByText("the app")).toBeTruthy();
    act(() => {
      reportNetworkFailure();
      reportNetworkFailure();
    });
    expect(screen.getByRole("heading", { name: "No internet connection" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    act(() => reportNetworkOk());
    expect(screen.getByText("the app")).toBeTruthy();
  });
});
