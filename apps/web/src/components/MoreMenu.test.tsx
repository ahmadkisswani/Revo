import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MoreMenu } from "./MoreMenu";

describe("MoreMenu", () => {
  it("focuses the first item on open and returns focus on Escape", async () => {
    const user = userEvent.setup();
    render(<MoreMenu label="More options" items={[{ label: "Edit", onSelect: vi.fn() }]} />);
    const trigger = screen.getByRole("button", { name: "More options" });
    await user.click(trigger);
    expect(screen.getByRole("menuitem", { name: "Edit" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it("returns focus to the button after choosing an item", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<MoreMenu label="More options" items={[{ label: "Edit", onSelect }]} />);
    await user.click(screen.getByRole("button", { name: "More options" }));
    await user.click(screen.getByRole("menuitem", { name: "Edit" }));
    expect(onSelect).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "More options" })).toHaveFocus();
  });

  it("shows nothing when there are no actions", () => {
    const { container } = render(<MoreMenu label="More options" items={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
