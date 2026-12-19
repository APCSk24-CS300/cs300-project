import { describe, expect, it } from "vitest";
import { render, screen } from "../../../../tests/test-utils";
import { ManagerActivityTabs } from "./ManagerActivityTabs";

describe("ManagerActivityTabs", () => {
  it("links Activity Discovery and Activity Management and marks the open one", () => {
    render(<ManagerActivityTabs current="/manager/activity-discovery" />);
    expect(screen.getByRole("navigation", { name: "Activity sections" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Activity Discovery" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Activity Management" })).toHaveAttribute("href", "/manager/activities");
    expect(screen.getByRole("link", { name: "Activity Management" })).not.toHaveAttribute("aria-current");
  });
});
