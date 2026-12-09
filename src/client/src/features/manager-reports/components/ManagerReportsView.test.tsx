import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ManagerReportsView, periodErrors } from "@/features/manager-reports/components/ManagerReportsView";
import { english } from "../../../../tests/english";
import { setToken } from "@/libs/token-store";
import { ensureManager } from "@/mocks/db/manager-activities";
import { setMockFailures, updateDb } from "@/mocks/db/store";
import { expectNoA11yViolations, fireEvent, mockRouter, renderWithProviders, screen, signInAs, waitFor, within } from "../../../../tests/test-utils";

function setup(as = "manager1@example.invalid") {
  signInAs(as);
  return renderWithProviders(<ManagerReportsView />, { route: "/manager/reports" });
}

async function showDepartment(from = "2026-12-01", to = "2026-12-31") {
  await screen.findByRole("form", { name: "Report filters" });
  fireEvent.change(screen.getByLabelText("From"), { target: { value: from } });
  fireEvent.change(screen.getByLabelText("To"), { target: { value: to } });
  await userEvent.click(screen.getByRole("button", { name: "Show report" }));
}

afterEach(() => vi.restoreAllMocks());

/** The English text of each message reference periodErrors returns. */
const said = (errors: ReturnType<typeof periodErrors>) => Object.fromEntries(Object.entries(errors).map(([field, text]) => [field, english(text)]));

describe("periodErrors", () => {
  it("needs both days, in order, within 366 days", () => {
    expect(said(periodErrors("", ""))).toEqual({ from: "Enter the first day", to: "Enter the last day" });
    expect(said(periodErrors("2026-12-31", "2026-12-01")).to).toBe("The last day must not be before the first day");
    expect(said(periodErrors("2025-01-01", "2026-12-31")).to).toBe("Choose a period of at most 366 days");
    expect(periodErrors("2026-01-01", "2027-01-02")).toEqual({});
  });
});

describe("ManagerReportsView (UC-20)", () => {
  it("starts with no report and asks for a scope and a period; no axe violations", async () => {
    const { container } = setup();
    expect(await screen.findByText("Choose a scope and a period")).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it("an invalid period is stopped on screen and no report is requested (A2)", async () => {
    const spy = vi.spyOn(globalThis, "fetch");
    setup();
    await showDepartment("2026-12-31", "2026-12-01");
    expect(await screen.findByText("The last day must not be before the first day")).toBeInTheDocument();
    expect(spy.mock.calls.some(([url]) => String(url).includes("/manager/reports"))).toBe(false);
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
  });

  it("department: the activities area shows totals, the status breakdown and a table, with export buttons", async () => {
    const { container } = setup();
    await showDepartment();
    const table = await screen.findByRole("table", { name: "Activities in the period" });
    expect(within(table).getByText("Open Day")).toBeInTheDocument();
    expect(within(table).queryByText("Draft workshop")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download CSV" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Download PDF" })).toBeEnabled();
    await expectNoA11yViolations(container);
  });

  it("registrations: confirmed, waitlisted and cancelled are separate numbers, with attendance and verified participation", async () => {
    setup();
    await showDepartment();
    await userEvent.click(await screen.findByRole("tab", { name: "Registrations and participation" }));
    const table = await screen.findByRole("table", { name: "Registrations by activity" });
    const row = within(table).getByText("Open Day").closest("tr")!;
    expect(within(row).getAllByRole("cell").map((c) => c.textContent).slice(1, 7)).toEqual(["3", "1", "1", "2", "1", "1"]);
    expect(screen.getByText("Confirmed, waitlisted and cancelled registrations are counted separately and never added together.")).toBeInTheDocument();
  });

  it("training scores: five fixed bands, verified awards only", async () => {
    setup();
    await showDepartment();
    await userEvent.click(await screen.findByRole("tab", { name: "Training-score distribution" }));
    const table = await screen.findByRole("table", { name: "Training-score distribution" });
    expect(within(table).getAllByRole("row")).toHaveLength(6);
    expect(screen.getByText("Verified awards").nextSibling).toHaveTextContent("1");
  });

  it("one activity as scope shows that activity only", async () => {
    setup();
    await screen.findByRole("form", { name: "Report filters" });
    await userEvent.click(screen.getByLabelText("One activity"));
    await userEvent.selectOptions(screen.getByLabelText("Activity"), "ACT-1");
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-12-01" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-12-31" } });
    await userEvent.click(screen.getByRole("button", { name: "Show report" }));
    const table = await screen.findByRole("table", { name: "Activities in the period" });
    expect(within(table).getAllByRole("row")).toHaveLength(2);
  });

  it("an empty period shows a clear zero state, never an estimate (A3)", async () => {
    setup();
    await showDepartment("2025-01-01", "2025-01-31");
    expect(await screen.findByText("No activities in this period")).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Activities in the period" })).not.toBeInTheDocument();
  });

  it("a manager with no activities at all sees the same empty state, not an error", async () => {
    updateDb((db) => {
      ensureManager(db).activities = [];
    });
    setup();
    await showDepartment();
    expect(await screen.findByText("No activities in this period")).toBeInTheDocument();
  });

  it("error: a failed report shows an error with retry and no figures; retry brings them back (A5)", async () => {
    setup();
    await showDepartment();
    await screen.findByRole("table", { name: "Activities in the period" });
    setMockFailures(["viewManagerReport"]);
    await userEvent.click(screen.getByRole("tab", { name: "Registrations and participation" }));
    expect(await screen.findByText("The report could not be produced")).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Registrations by activity" })).not.toBeInTheDocument();
    setMockFailures([]);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("table", { name: "Registrations by activity" })).toBeInTheDocument();
  });

  it("403: a student sees the forbidden state", async () => {
    setup("student1@example.invalid");
    expect(await screen.findByText("You don't have permission to view this page")).toBeInTheDocument();
  });

  it("401: an invalid session sends the user to sign in", async () => {
    signInAs("manager1@example.invalid");
    setToken("not-a-valid-token");
    renderWithProviders(<ManagerReportsView />, { route: "/manager/reports" });
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
    expect(String(mockRouter.replace.mock.calls[0][0])).toContain("/login");
  });

  it("error: the filters failing to load shows an error with retry", async () => {
    setMockFailures(["listManagerActivities"]);
    setup();
    expect(await screen.findByText("The filters could not be loaded")).toBeInTheDocument();
    setMockFailures([]);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("form", { name: "Report filters" })).toBeInTheDocument();
  });
});

describe("export buttons (UC-20 A6, A7)", () => {
  function stubDownload() {
    URL.createObjectURL = vi.fn(() => "blob:report");
    URL.revokeObjectURL = vi.fn();
    return vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  }

  it("CSV and PDF download with the server's file names, and the figures come from the same query as the screen", async () => {
    const click = stubDownload();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    setup();
    await showDepartment();
    await screen.findByRole("table", { name: "Activities in the period" });
    await userEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    expect(await screen.findByText("activity-report-activities-department-2026-12-01_2026-12-31.csv was downloaded.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Download PDF" }));
    expect(await screen.findByText("activity-report-activities-department-2026-12-01_2026-12-31.pdf was downloaded.")).toBeInTheDocument();
    expect(click).toHaveBeenCalledTimes(2);
    const urls = fetchSpy.mock.calls.map(([u]) => String(u));
    expect(urls.some((u) => u.includes("/manager/reports/activities/export") && u.includes("format=csv") && u.includes("organizationId=1&from=2026-12-01&to=2026-12-31"))).toBe(true);
  });

  it("a failed export shows an error with retry, saves nothing, and the retry works (A7)", async () => {
    const click = stubDownload();
    setup();
    await showDepartment();
    await screen.findByRole("table", { name: "Activities in the period" });
    setMockFailures(["exportManagerReport"]);
    await userEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(click).not.toHaveBeenCalled();
    setMockFailures([]);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/was downloaded/)).toBeInTheDocument();
    expect(click).toHaveBeenCalledOnce();
  });
});
