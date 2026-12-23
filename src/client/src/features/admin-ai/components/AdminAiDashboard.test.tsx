import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { AdminAiDashboard } from "@/features/admin-ai/components/AdminAiDashboard";
import { readDb, updateDb } from "@/mocks/db/store";
import { expectNoA11yViolations, renderWithProviders, screen, signInAs, waitFor, within } from "../../../../tests/test-utils";

function setup() {
  updateDb((db) => {
    db.aiSettings = {};
    db.aiUserQuotas = {};
  });
  signInAs("admin@example.invalid");
  return renderWithProviders(<AdminAiDashboard />, { route: "/admin/ai" });
}

describe("AdminAiDashboard (specs/003 US3)", () => {
  it("shows the usage figures, the budget meter, the daily chart with its table, and the breakdowns", async () => {
    const { container } = setup();
    expect(await screen.findByRole("heading", { name: "Last 30 days" })).toBeInTheDocument();
    expect(screen.getByRole("meter", { name: /This month/ })).toHaveAttribute("aria-valuenow", "4");
    expect(screen.getByRole("heading", { name: "Requests per day" })).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Topics" })).getByText("training_points")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Most active users" })).getByText("Student One")).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it("saves only the changed settings, with a reason, and records an audit row", async () => {
    const user = userEvent.setup();
    setup();
    const budget = await screen.findByLabelText("Monthly budget (USD)");
    await user.clear(budget);
    await user.type(budget, "7.5");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Give a reason for the change")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Reason"), "New term");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("AI settings saved")).toBeInTheDocument();
    const db = readDb();
    expect(db.aiSettings).toEqual({ "ai.monthly_budget_usd": 7.5 });
    expect(db.audit?.at(-1)).toMatchObject({ action: "ai.settings.update", reason: "New term" });
  });

  it("switches the assistant off for everyone", async () => {
    const user = userEvent.setup();
    setup();
    await user.click(await screen.findByRole("switch", { name: "AI assistant on" }));
    await user.type(screen.getByLabelText("Reason"), "Incident");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(readDb().aiSettings?.["ai.enabled"]).toBe(false));
  });

  it("looks up one user, says when there is none, and changes their bar size", async () => {
    const user = userEvent.setup();
    setup();
    const lookup = await screen.findByRole("search", { name: "One user's limits" });
    await user.type(within(lookup).getByLabelText("User ID"), "nobody");
    await user.click(within(lookup).getByRole("button", { name: "Look up" }));
    expect(await screen.findByText("No user has this ID")).toBeInTheDocument();
    const userId = readDb().users.find((u) => u.role === "student")!.id;
    await user.clear(within(lookup).getByLabelText("User ID"));
    await user.type(within(lookup).getByLabelText("User ID"), userId);
    await user.click(within(lookup).getByRole("button", { name: "Look up" }));
    const size = await screen.findByLabelText("5-hour bar size");
    await user.type(size, "80000");
    const panel = screen.getByRole("region", { name: "One user's limits" });
    await user.type(within(panel).getByLabelText("Reason"), "Thesis work");
    await user.click(screen.getByRole("button", { name: "Save sizes" }));
    expect(await screen.findByText("User limits saved")).toBeInTheDocument();
    expect(readDb().aiUserQuotas?.[userId]).toMatchObject({ limit5h: 80000, reason: "Thesis work" });
  });
});
