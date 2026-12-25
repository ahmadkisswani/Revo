import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { EmptyState } from "./EmptyState";

describe("EmptyState", () => {
  it("shows a title, a line of text and one action", () => {
    render(
      <MemoryRouter>
        <EmptyState
          icon="bookmark"
          title="Nothing saved yet"
          text="Tap the bookmark."
          action={{ to: "/home", label: "Find posts" }}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: "Nothing saved yet" })).toBeInTheDocument();
    expect(screen.getByText("Tap the bookmark.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Find posts" })).toHaveAttribute("href", "/home");
  });

  it("works without text or action", () => {
    render(
      <MemoryRouter>
        <EmptyState icon="people" title="No groups yet" />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: "No groups yet" })).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
