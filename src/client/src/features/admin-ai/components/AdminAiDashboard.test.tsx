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

/** The controls start folded; open them as an administrator would. */
async function openControls(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: /^Controls/ }));
}

describe("AdminAiDashboard (specs/003 US3)", () => {
  it("shows the usage figures, the budget meter, the daily chart with its table, and the breakdowns", async () => {
    const { container } = setup();
    expect(await screen.findByRole("heading", { name: "Last 30 days" })).toBeInTheDocument();
    expect(screen.getByRole("meter", { name: /This month/ })).toHaveAttribute("aria-valuenow", "4");
    expect(screen.getByRole("heading", { name: "Requests per day" })).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Topics" })).getByText("Training points")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Outcomes" })).getByText("Refused: off topic")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Most active users" })).getByText("Student One")).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it("saves only the changed settings, with a reason, and records an audit row", async () => {
    const user = userEvent.setup();
    setup();
    await openControls(user);
    const budget = await screen.findByLabelText("Monthly budget (USD)");
    await user.clear(budget);
    await user.type(budget, "7.5");
    await user.click(screen.getByRole("button", { name: "Save 1 change" }));
    expect(await screen.findByText("Give a reason for the change")).toBeInTheDocument();
    expect(screen.getByText("Monthly budget (USD): 5 → 7.5")).toBeInTheDocument();
    await user.type(within(screen.getByRole("form", { name: "Settings" })).getByLabelText(/^Reason/), "New term");
    await user.click(screen.getByRole("button", { name: "Save 1 change" }));
    expect(await screen.findByText("AI settings saved")).toBeInTheDocument();
    const db = readDb();
    expect(db.aiSettings).toEqual({ "ai.monthly_budget_usd": 7.5 });
    expect(db.audit?.at(-1)).toMatchObject({ action: "ai.settings.update", reason: "New term" });
  });

  it("marks an edited field with its saved value and undoes every edit", async () => {
    const user = userEvent.setup();
    setup();
    await openControls(user);
    const budget = await screen.findByLabelText("Monthly budget (USD)");
    expect(screen.getByText("No unsaved changes.")).toBeInTheDocument();
    await user.clear(budget);
    await user.type(budget, "6");
    expect(screen.getByText("Saved value: 5")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Undo changes" }));
    expect(budget).toHaveValue("5");
    expect(screen.queryByText("Saved value: 5")).toBeNull();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
  });

  it("keeps the controls folded until asked, and groups digits by three", async () => {
    const user = userEvent.setup();
    setup();
    const toggle = await screen.findByRole("button", { name: /^Controls/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("form", { name: "Settings" })).toBeNull();
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const week = screen.getByLabelText("Student weekly bar (tokens)");
    expect(week).toHaveValue("1 000 000");
    await user.clear(week);
    await user.type(week, "2500000");
    expect(week).toHaveValue("2 500 000");
    expect(screen.getByText("Student weekly bar (tokens): 1 000 000 → 2 500 000")).toBeInTheDocument();
    await user.click(toggle);
    expect(toggle).toHaveTextContent("Unsaved changes");
  });

  it("reads each day of the chart with the arrow keys", async () => {
    const user = userEvent.setup();
    setup();
    const chart = await screen.findByRole("group", { name: /Requests per day/ });
    chart.focus();
    await user.keyboard("{End}");
    const today = new Date().toISOString().slice(0, 10);
    const label = new Date(`${today}T00:00:00Z`).toLocaleDateString("en", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });
    expect(screen.getByText(new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:`))).toBeInTheDocument();
    await user.keyboard("{ArrowLeft}");
    expect(screen.getByText(/requests, \d+ blocked/)).toBeInTheDocument();
  });

  it("flags a value more than 10 times off and refuses an alert above 100%", async () => {
    const user = userEvent.setup();
    setup();
    await openControls(user);
    const budget = await screen.findByLabelText("Monthly budget (USD)");
    await user.clear(budget);
    await user.type(budget, "500");
    expect(screen.getByText(/more than 10 times different/)).toBeInTheDocument();
    const alert = screen.getByLabelText("Budget alert (%)");
    await user.clear(alert);
    await user.type(alert, "150");
    await user.type(within(screen.getByRole("form", { name: "Settings" })).getByLabelText(/^Reason/), "Typo test");
    await user.click(screen.getByRole("button", { name: "Save 2 changes" }));
    expect(await screen.findByText("Enter a whole number from 1 to 100")).toBeInTheDocument();
    expect(readDb().aiSettings).toEqual({});
  });

  it("switches the assistant off for everyone only after confirming, with a reason", async () => {
    const user = userEvent.setup();
    setup();
    const status = await screen.findByRole("region", { name: "Assistant status" });
    expect(within(status).getByText("Operational")).toBeInTheDocument();
    await user.click(within(status).getByRole("button", { name: "Switch off for everyone" }));
    const dialog = await screen.findByRole("dialog", { name: "Switch the AI assistant off for everyone?" });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(readDb().aiSettings?.["ai.enabled"]).toBeUndefined();
    await user.click(within(status).getByRole("button", { name: "Switch off for everyone" }));
    const again = await screen.findByRole("dialog", { name: "Switch the AI assistant off for everyone?" });
    await user.click(within(again).getByRole("button", { name: "Switch off for everyone" }));
    expect(await within(again).findByText("Give a reason for the change")).toBeInTheDocument();
    await user.type(within(again).getByLabelText(/^Reason/), "Incident");
    await user.click(within(again).getByRole("button", { name: "Switch off for everyone" }));
    await waitFor(() => expect(readDb().aiSettings?.["ai.enabled"]).toBe(false));
    expect(await within(status).findByText("Switched off")).toBeInTheDocument();
  });

  it("looks up one user, says when there is none, and changes their bar size", async () => {
    const user = userEvent.setup();
    setup();
    await openControls(user);
    const lookup = await screen.findByRole("search", { name: "One user's limits" });
    await user.click(within(lookup).getByRole("button", { name: "Look up" }));
    expect(await screen.findByText("Enter a user ID to look up")).toBeInTheDocument();
    await user.type(within(lookup).getByLabelText("User ID"), "nobody");
    await user.click(within(lookup).getByRole("button", { name: "Look up" }));
    expect(await screen.findByText("No user has this ID")).toBeInTheDocument();
    const userId = readDb().users.find((u) => u.role === "student")!.id;
    await user.clear(within(lookup).getByLabelText("User ID"));
    await user.type(within(lookup).getByLabelText("User ID"), userId);
    await user.click(within(lookup).getByRole("button", { name: "Look up" }));
    const size = await screen.findByLabelText("5-hour bar size (tokens)");
    await user.type(size, "80000");
    const panel = screen.getByRole("region", { name: "One user's limits" });
    await user.type(within(panel).getByLabelText(/^Reason/), "Thesis work");
    await user.click(screen.getByRole("button", { name: "Save sizes" }));
    expect(await screen.findByText("User limits saved")).toBeInTheDocument();
    expect(readDb().aiUserQuotas?.[userId]).toMatchObject({ limit5h: 80000, reason: "Thesis work" });
    await user.type(within(panel).getByLabelText(/^Reason/), "Misuse");
    await user.click(within(panel).getByRole("button", { name: "Switch off for this user" }));
    const dialog = await screen.findByRole("dialog", { name: `Switch the assistant off for ${userId}?` });
    expect(readDb().aiUserQuotas?.[userId]?.aiDisabled).not.toBe(true);
    await user.click(within(dialog).getByRole("button", { name: "Switch off for this user" }));
    await waitFor(() => expect(readDb().aiUserQuotas?.[userId]).toMatchObject({ aiDisabled: true, reason: "Misuse" }));
  });
});
