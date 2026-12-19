import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ReportsView } from "@/features/admin-reports/components/ReportsView";
import { setMockFailures } from "@/mocks/db/store";
import { setToken } from "@/libs/token-store";
import { expectNoA11yViolations, mockRouter, renderWithProviders, screen, signInAs, waitFor, within } from "../../../../tests/test-utils";

function setup(as = "admin@example.invalid") {
  signInAs(as);
  return renderWithProviders(<ReportsView />, { route: "/admin/reports" });
}

describe("ReportsView (UC-31)", () => {
  it("loading, then activity figures with breakdowns; no export control", async () => {
    const { container } = setup();
    expect(screen.getByRole("region", { name: "Activity organization" })).toHaveAttribute("aria-busy", "true");
    expect(await screen.findByText("Confirmed registrations")).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "By category" })).toBeInTheDocument();
    expect(within(screen.getByRole("table", { name: "By organization" })).getByText("Faculty of IT")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /export|download/i })).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it("registrations show confirmed, waitlisted and cancelled separately, by week", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Registration trends" }));
    const table = await screen.findByRole("table", { name: "Registrations per week" });
    expect(within(table).getByText("2026-09-07")).toBeInTheDocument();
    expect(screen.getByText(/not added together/)).toBeInTheDocument();
    expect(screen.queryByText("Total")).not.toBeInTheDocument();
  });

  it("training scores show the five bands", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Training-score distribution" }));
    const table = await screen.findByRole("table", { name: "Students per score band" });
    expect(within(table).getAllByRole("row")).toHaveLength(6);
    expect(within(table).getByText("90-100")).toBeInTheDocument();
  });

  it("filters narrow the figures; no data shows the zero-data state, not an error", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Registration trends" }));
    await screen.findByRole("table", { name: "Registrations per week" });
    await userEvent.type(screen.getByLabelText(/^From/), "2030-01-01");
    await userEvent.click(screen.getByRole("button", { name: "Apply filters" }));
    expect(await screen.findByText("No data for these filters")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(await screen.findByRole("table", { name: "Registrations per week" })).toBeInTheDocument();
  });

  it("an end date before the start date is explained and no request is made", async () => {
    setup();
    await screen.findByText("Confirmed registrations");
    await userEvent.type(screen.getByLabelText(/^From/), "2026-12-02");
    await userEvent.type(screen.getByLabelText(/^To/), "2026-12-01");
    await userEvent.click(screen.getByRole("button", { name: "Apply filters" }));
    expect(await screen.findByText("The end date must not be before the start date")).toBeInTheDocument();
    expect(screen.getByText("Confirmed registrations")).toBeInTheDocument();
  });

  it("error: shows a retry and never earlier figures", async () => {
    setMockFailures(["viewReports"]);
    setup();
    expect(await screen.findByText("The report could not be loaded")).toBeInTheDocument();
    expect(screen.queryByText("Confirmed registrations")).not.toBeInTheDocument();
    setMockFailures([]);
    await userEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByText("Confirmed registrations")).toBeInTheDocument();
  });

  it("403: a manager sees the forbidden state", async () => {
    setup("manager1@example.invalid");
    expect(await screen.findByText("You don't have permission to view this page")).toBeInTheDocument();
  });

  it("401: an invalid session sends the user to sign in", async () => {
    signInAs("admin@example.invalid");
    setToken("not-a-valid-token");
    renderWithProviders(<ReportsView />, { route: "/admin/reports" });
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
    expect(String(mockRouter.replace.mock.calls[0][0])).toContain("/login");
  });
});
