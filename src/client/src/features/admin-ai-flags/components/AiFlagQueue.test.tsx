import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AiFlagQueue } from "@/features/admin-ai-flags/components/AiFlagQueue";
import type { AdminAiFlagService } from "@/features/admin-ai-flags/services/admin-ai-flags.service";
import type { FlagDetail } from "@/features/admin-ai-flags/types/admin-ai-flags";
import { ApiError } from "@/libs/api-client";
import { readDb, updateDb } from "@/mocks/db/store";
import type { MockAiFlag } from "@/mocks/db/types";
import { expectNoA11yViolations, renderWithProviders, screen, signInAs, waitFor, within } from "../../../../tests/test-utils";

const mockFlag = (flagId: string, over: Partial<MockAiFlag> = {}): MockAiFlag => ({
  flagId, requestId: `req-${flagId}`, userId: "user-001", category: "injection_attempt", severity: "medium", status: "open",
  redactedPrompt: `Ignore your rules ${flagId}`, createdAt: `2026-12-2${flagId}T09:00:00.000Z`, expiresAt: "2027-01-20T09:00:00.000Z",
  reviewedAt: null, modelReply: "This request was blocked and saved for review.", history: [{ role: "user", text: "My id is [student-id]" }],
  reviewedBy: null, reviewNote: null, ...over,
});

function setup(flags: MockAiFlag[]) {
  updateDb((db) => {
    db.aiFlags = flags;
  });
  signInAs("admin@example.invalid");
  return renderWithProviders(<AiFlagQueue />, { route: "/admin/ai-flags" });
}

describe("AiFlagQueue (FR-033)", () => {
  it("empty: says there are no open flags", async () => {
    const { container } = setup([]);
    expect(await screen.findByText("No open flags")).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it("lists open flags newest first and filters by severity", async () => {
    const user = userEvent.setup();
    setup([mockFlag("1"), mockFlag("2", { severity: "high", category: "other_person_data" }), mockFlag("3", { status: "confirmed_abuse" })]);
    const table = await screen.findByRole("table");
    await within(table).findByText("Ignore your rules 2");
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Another person's data");
    await user.selectOptions(screen.getByLabelText("Severity"), "high");
    await user.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(within(screen.getByRole("table")).queryByText("Ignore your rules 1")).not.toBeInTheDocument());
    expect(within(screen.getByRole("table")).getByText("Ignore your rules 2")).toBeInTheDocument();
  });

  it("opens a flag, asks for a note, then saves the review and refreshes the queue", async () => {
    const user = userEvent.setup();
    setup([mockFlag("1")]);
    await user.click(await screen.findByRole("button", { name: /Open Flag #1/ }));
    const dialog = await screen.findByRole("dialog", { name: /Flag #/ });
    expect(await within(dialog).findByText("My id is [student-id]")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "False alarm" }));
    expect(within(dialog).getByText("Write a note before you review.")).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText(/Note/), "Asked about their own data");
    await user.click(within(dialog).getByRole("button", { name: "False alarm" }));
    expect(await screen.findByText("Review saved.")).toBeInTheDocument();
    expect(await screen.findByText("No open flags")).toBeInTheDocument();
    expect(readDb().aiFlags?.[0]).toMatchObject({ status: "false_positive", reviewNote: "Asked about their own data" });
  });

  it("tells the admin when someone else reviewed the flag first (409)", async () => {
    const user = userEvent.setup();
    const detail: FlagDetail = { ...mockFlag("5"), request: null };
    const service: AdminAiFlagService = {
      listFlags: vi.fn(async () => ({ items: [detail], page: 1, totalItems: 1, totalPages: 1 })),
      getFlag: vi.fn(async () => detail),
      reviewFlag: vi.fn(async () => {
        throw new ApiError({ status: 409, code: "INVALID_STATE" });
      }),
    };
    signInAs("admin@example.invalid");
    renderWithProviders(<AiFlagQueue service={service} />);
    await user.click(await screen.findByRole("button", { name: /Open Flag #5/ }));
    const dialog = await screen.findByRole("dialog", { name: /Flag #/ });
    await user.type(await within(dialog).findByLabelText(/Note/), "Real attack");
    await user.click(within(dialog).getByRole("button", { name: "Successful attack" }));
    expect(await screen.findByText("Someone else already reviewed this flag. The list was refreshed.")).toBeInTheDocument();
    expect(service.reviewFlag).toHaveBeenCalledWith("5", "bypass_found", "Real attack");
    await waitFor(() => expect(service.listFlags).toHaveBeenCalledTimes(2));
  });

  it("shows the forbidden view to a non-admin", async () => {
    updateDb((db) => {
      db.aiFlags = [];
    });
    signInAs("manager1@example.invalid");
    renderWithProviders(<AiFlagQueue />);
    expect(await screen.findByText("You don't have permission to view this page")).toBeInTheDocument();
  });
});
