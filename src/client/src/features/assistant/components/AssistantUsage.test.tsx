import { describe, expect, it } from "vitest";
import { LimitNotice } from "@/features/assistant/components/LimitNotice";
import { SourceList } from "@/features/assistant/components/SourceList";
import { UsageMeter } from "@/features/assistant/components/UsageMeter";
import { render, screen } from "../../../../tests/test-utils";

describe("UsageMeter (FR-018)", () => {
  it("shows both bars, turns amber from 80 %, and says when a bar starts", () => {
    render(
      <UsageMeter
        quota={{
          fiveHour: { used: 32, limit: 40, resetsAt: new Date("2026-12-21T05:00:00.000Z") },
          week: { used: 10, limit: 200, resetsAt: null },
          pausedUntil: null,
          enabled: true,
        }}
      />,
    );
    const fiveHour = screen.getByRole("progressbar", { name: "5-hour limit" });
    expect(fiveHour).toHaveAttribute("aria-valuenow", "80");
    expect(screen.getByText("80% used")).toHaveClass("text-warning");
    expect(screen.getByRole("progressbar", { name: "Weekly limit" })).toHaveAttribute("aria-valuenow", "5");
    expect(screen.getByText("5% used")).not.toHaveClass("text-warning");
    expect(screen.getByText("Starts with your next question")).toBeInTheDocument();
    expect(screen.getByText(/^Resets /)).toBeInTheDocument();
  });
});

describe("SourceList (FR-034)", () => {
  it("lists policy sections and handbook passages, and nothing when there are none", () => {
    const { container, rerender } = render(
      <SourceList sources={[{ kind: "policy", sectionKey: "1.1", label: "x" }, { kind: "handbook", ref: "h1", label: "Student handbook: Chapter 2 > Appeals" }]} />,
    );
    expect(screen.getByRole("list", { name: "Sources" })).toBeInTheDocument();
    expect(screen.getByText("Training policy, section 1.1")).toBeInTheDocument();
    expect(screen.getByText("Student handbook: Chapter 2 > Appeals")).toBeInTheDocument();
    rerender(<SourceList sources={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("LimitNotice (FR-017, FR-020)", () => {
  it("explains a pause with and without an end, and a full bar", () => {
    const { rerender } = render(<LimitNotice limit={{ kind: "paused", resumesAt: new Date("2026-12-22T09:00:00.000Z") }} />);
    expect(screen.getByText("The assistant is paused for your account")).toBeInTheDocument();
    expect(screen.getByText(/paused until/)).toBeInTheDocument();
    rerender(<LimitNotice limit={{ kind: "paused", resumesAt: null }} />);
    expect(screen.getByText(/An administrator turned the assistant off/)).toBeInTheDocument();
    rerender(<LimitNotice limit={{ kind: "quota", bar: "5h", resetsAt: null }} />);
    expect(screen.getByText("You have reached your 5-hour limit")).toBeInTheDocument();
    expect(screen.getByText("You can ask again later.")).toBeInTheDocument();
  });
});
