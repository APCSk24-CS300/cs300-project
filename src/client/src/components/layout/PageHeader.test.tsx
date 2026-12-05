import { describe, expect, it } from "vitest";
import { PageHeader } from "@/components/layout/PageHeader";
import { render, screen } from "../../../tests/test-utils";

describe("PageHeader", () => {
  it("renders the title, description and each action exactly once", () => {
    render(<PageHeader title="Activities" description="Browse open activities" actions={<button type="button">Create</button>} />);
    expect(screen.getAllByRole("heading", { level: 1, name: "Activities" })).toHaveLength(1);
    expect(screen.getAllByText("Browse open activities")).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Create" })).toHaveLength(1);
  });

  it("renders the actions once when there is no description", () => {
    render(<PageHeader title="Activities" actions={<button type="button">Create</button>} />);
    expect(screen.getAllByRole("button", { name: "Create" })).toHaveLength(1);
  });

  it("renders the description once when there are no actions", () => {
    render(<PageHeader title="Activities" description="Browse open activities" />);
    expect(screen.getAllByText("Browse open activities")).toHaveLength(1);
  });
});
