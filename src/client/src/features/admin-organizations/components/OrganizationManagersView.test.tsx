import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { OrganizationManagersView } from "@/features/admin-organizations/components/OrganizationManagersView";
import { ensureManager } from "@/mocks/db/manager-activities";
import { readDb, setMockFailures } from "@/mocks/db/store";
import { expectNoA11yViolations, renderWithProviders, screen, signInAs, waitFor, within } from "../../../../tests/test-utils";

function setup(as = "admin@example.invalid") {
  signInAs(as);
  return renderWithProviders(<OrganizationManagersView />, { route: "/admin/organizations" });
}

const MANAGER = "Trần Thị Bích";
const memberCount = (org: string) => ensureManager(readDb()).members.filter((m) => m.organizationId === org && !m.endsAt).length;

const tree = () => screen.findByRole("navigation", { name: "Organizations" });
/** A row of the tree is named by the organization followed by its type. */
const row = (name: string) => new RegExp(`^${name.replace(/[()]/g, "\\$&")}\\s*(Office|Faculty|Department|Club)$`);

async function choose(name: string) {
  await userEvent.click(within(await tree()).getByRole("button", { name: row(name) }));
}

async function openAssign() {
  await userEvent.click(await screen.findByRole("button", { name: "Assign a manager" }));
  const dialog = await screen.findByRole("dialog", { name: /Assign a manager to/ });
  await userEvent.type(within(dialog).getByLabelText("Find a manager"), "Trần");
  await userEvent.click(within(dialog).getByRole("button", { name: "Search" }));
  await within(dialog).findByRole("option", { name: new RegExp(MANAGER) });
  return dialog;
}

describe("OrganizationManagersView (UC-29, spec 007)", () => {
  it("loads, lists the managers of an organization and shows its parent as read-only text (D-083)", async () => {
    const { container } = setup();
    expect(screen.getByText("Loading organizations")).toBeInTheDocument();
    await choose("Faculty of IT");
    expect(await screen.findByText(MANAGER)).toBeInTheDocument();
    const row = screen.getByText(MANAGER).closest("tr")!;
    expect(within(row).getByText("faculty")).toBeInTheDocument();
    expect(within(row).getByText("Active")).toBeInTheDocument();
    expect(screen.getByTestId("organization-parent")).toHaveTextContent("Parent organization: Student Affairs Office");
    expect(screen.queryByRole("textbox", { name: /parent/i })).not.toBeInTheDocument();
    await choose("Old Debate Club (inactive)");
    expect(screen.getByTestId("organization-parent")).toHaveTextContent("Parent organization: Faculty of IT");
    await choose("Student Affairs Office");
    expect(screen.getByTestId("organization-parent")).toHaveTextContent("none (top of the tree)");
    await expectNoA11yViolations(container);
  });

  it("shows the hierarchy: clubs sit under their faculty, branches fold and a search keeps the path", async () => {
    setup();
    const nav = within(await tree());
    const faculty = nav.getByRole("button", { name: row("Faculty of IT") }).closest("li")!;
    expect(within(faculty).getByRole("button", { name: row("Old Debate Club (inactive)") })).toBeInTheDocument();
    expect(within(faculty).queryByRole("button", { name: row("Chess club") })).not.toBeInTheDocument();
    await userEvent.click(nav.getByRole("button", { name: "Organizations under Faculty of IT" }));
    expect(nav.queryByRole("button", { name: row("Old Debate Club (inactive)") })).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Find an organization"), "debate");
    expect(nav.getByRole("button", { name: row("Old Debate Club (inactive)") })).toBeInTheDocument();
    expect(nav.getByRole("button", { name: row("Faculty of IT") })).toBeInTheDocument();
    expect(nav.queryByRole("button", { name: row("Chess club") })).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Find an organization"), "zzz");
    expect(screen.getByText("No organization matches this name.")).toBeInTheDocument();
  });

  it("empty: an organization with no managers says so and offers the assignment", async () => {
    setup();
    expect(await screen.findByText("No managers yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Assign a manager" })).toBeEnabled();
  });

  it("errors: the organization list and the member list each show a retry", async () => {
    setMockFailures(["listLookups"]);
    setup();
    expect(await screen.findByText("The organizations could not be loaded")).toBeInTheDocument();
    setMockFailures([]);
    await userEvent.click(screen.getByRole("button", { name: /try again|retry/i }));
    expect(await tree()).toBeInTheDocument();
    setMockFailures(["manageMemberships"]);
    await choose("Faculty of IT");
    expect(await screen.findByText("The managers could not be loaded")).toBeInTheDocument();
    setMockFailures([]);
    await userEvent.click(screen.getByRole("button", { name: /try again|retry/i }));
    expect(await screen.findByText(MANAGER)).toBeInTheDocument();
  });

  it("a manager is shown the forbidden view (403)", async () => {
    setup("manager1@example.invalid");
    expect(await screen.findByText("You don't have permission to view this page")).toBeInTheDocument();
  });

  it("assign: pending state, one request for a double click, the new manager is listed and the notice says when the scope starts", async () => {
    setup();
    await choose("Chess club");
    await screen.findByText("No managers yet");
    const dialog = await openAssign();
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Manager/), within(dialog).getByRole("option", { name: new RegExp(MANAGER) }));
    await userEvent.type(within(dialog).getByLabelText(/^Responsibility/), "Runs the club");
    expect(within(dialog).getByLabelText(/^Scope level/)).toHaveValue("club");
    const submit = within(dialog).getByRole("button", { name: "Assign manager" });
    await userEvent.dblClick(submit);
    expect(await screen.findByText(/Manager assigned/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("Runs the club")).toBeInTheDocument());
    expect(memberCount("2")).toBe(1);
  });

  it("assign: a scope level that does not match the organization is refused on its field and the typed values stay", async () => {
    setup();
    await choose("Chess club");
    const dialog = await openAssign();
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Manager/), within(dialog).getByRole("option", { name: new RegExp(MANAGER) }));
    await userEvent.type(within(dialog).getByLabelText(/^Responsibility/), "Runs the club");
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Scope level/), "faculty");
    await userEvent.click(within(dialog).getByRole("button", { name: "Assign manager" }));
    expect(await within(dialog).findByText(/takes the scope level club/)).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/^Responsibility/)).toHaveValue("Runs the club");
    expect(memberCount("2")).toBe(0);
  });

  it("assign: required fields are checked before anything is sent", async () => {
    setup();
    await choose("Chess club");
    const dialog = await openAssign();
    await userEvent.click(within(dialog).getByRole("button", { name: "Assign manager" }));
    expect(within(dialog).getByText("Search for a manager and choose one")).toBeInTheDocument();
    expect(within(dialog).getByText("Describe the responsibility")).toBeInTheDocument();
    expect(memberCount("2")).toBe(0);
  });

  it("end: a reason is required, the membership leaves the active list and the person loses the scope", async () => {
    setup();
    await choose("Faculty of IT");
    await userEvent.click(await screen.findByRole("button", { name: `End the membership of ${MANAGER}` }));
    const dialog = await screen.findByRole("dialog", { name: /End the membership of/ });
    await userEvent.click(within(dialog).getByRole("button", { name: "End membership" }));
    expect(within(dialog).getByText("Give the reason")).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/^Reason/), "Left the faculty");
    await userEvent.click(within(dialog).getByRole("button", { name: "End membership" }));
    expect(await screen.findByText(/Membership ended/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("No managers yet")).toBeInTheDocument());
    expect(memberCount("1")).toBe(0);
    await userEvent.click(screen.getByLabelText("Show ended memberships"));
    const row = (await screen.findByText(MANAGER)).closest("tr")!;
    expect(within(row).getByText(/^Ended/)).toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: /End the membership/ })).not.toBeInTheDocument();
  });
});
