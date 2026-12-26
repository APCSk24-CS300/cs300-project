import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ConfigurationView } from "@/features/admin-config/components/ConfigurationView";
import { ensureConfig } from "@/mocks/db/config";
import { readDb, setMockFailures, updateDb } from "@/mocks/db/store";
import { setToken } from "@/libs/token-store";
import { expectNoA11yViolations, mockRouter, fireEvent, renderWithProviders, screen, signInAs, waitFor, within } from "../../../../tests/test-utils";

/** The modal dialog that is open now, if any (a closed native dialog stays in the page). */
const openDialog = () => document.querySelector("dialog[open]");

function setup(as = "admin@example.invalid") {
  signInAs(as);
  return renderWithProviders(<ConfigurationView />, { route: "/admin/configuration" });
}

describe("ConfigurationView (UC-30)", () => {
  it("loading, then categories with usage and criteria with their rule versions and effective semester", async () => {
    const { container } = setup();
    expect(screen.getAllByRole("table")[0]).toHaveAttribute("aria-busy", "true");
    expect(await screen.findByText("Volunteering")).toBeInTheDocument();
    const categories = screen.getByRole("table", { name: "Activity categories" });
    expect(within(categories).getAllByRole("row")).toHaveLength(3);
    const versions = await screen.findByRole("table", { name: "Scoring rule versions of Community engagement" });
    expect(within(versions).getByText("20261")).toBeInTheDocument();
    expect(within(versions).getByText(/0–10 points, weight 1, cap 30/)).toBeInTheDocument();
    expect(within(versions).getByText("Active")).toBeInTheDocument();
    expect(within(versions).getByText(/used by awards, never changes/)).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it("adds a category and refuses a duplicate name", async () => {
    setup();
    await screen.findByText("Volunteering");
    const form = screen.getByRole("form", { name: "Add a category" });
    await userEvent.type(within(form).getByLabelText(/^Name/), "Sports");
    await userEvent.click(within(form).getByRole("button", { name: "Add category" }));
    expect(await screen.findByText('Category "Sports" added.')).toBeInTheDocument();
    expect(await screen.findByText("Sports")).toBeInTheDocument();
    await userEvent.type(within(form).getByLabelText(/^Name/), "sports");
    await userEvent.click(within(form).getByRole("button", { name: "Add category" }));
    expect(await within(form).findByText("Already used")).toBeInTheDocument();
    expect(readDb().config!.categories.filter((c) => c.name.toLowerCase() === "sports")).toHaveLength(1);
  });

  it("a category that activities use cannot be deactivated; an unused one can", async () => {
    setup();
    await screen.findByText("Volunteering");
    await userEvent.click(screen.getByRole("button", { name: "Deactivate Volunteering" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Deactivate" }));
    expect(await screen.findByText("This category is used by activities, so it cannot be removed.")).toBeInTheDocument();
    expect(ensureConfig(readDb()).categories[0].active).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Deactivate Research" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Deactivate" }));
    expect(await screen.findByText(/Category "Research" deactivated/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Research")).not.toBeInTheDocument());
  });

  it("renames a category and reports a change made by someone else", async () => {
    setup();
    await screen.findByText("Volunteering");
    await userEvent.click(within(screen.getByRole("table", { name: "Activity categories" })).getAllByRole("button", { name: "Edit" })[1]);
    const form = await screen.findByRole("form", { name: "Edit category" });
    updateDb((db) => {
      const c = ensureConfig(db).categories[1];
      c.version += 1;
    });
    const name = within(form).getByLabelText(/^Name/);
    await userEvent.clear(name);
    await userEvent.type(name, "Research and innovation");
    await userEvent.click(within(form).getByRole("button", { name: "Save category" }));
    expect(await screen.findByText("Changed by someone else")).toBeInTheDocument();
  });

  it("Edit opens a pop-up over the page with the name focused; Cancel and Escape close it without saving", async () => {
    setup();
    await screen.findByText("Volunteering");
    await userEvent.click(within(screen.getByRole("table", { name: "Activity categories" })).getAllByRole("button", { name: "Edit" })[0]);
    const dialog = await screen.findByRole("dialog", { name: "Edit category" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    const name = within(dialog).getByLabelText(/^Name/);
    expect(name).toHaveFocus();
    expect(name).toHaveValue("Volunteering");
    await userEvent.clear(name);
    await userEvent.type(name, "Changed but not saved");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(openDialog()).toBeNull());
    expect(ensureConfig(readDb()).categories[0].name).toBe("Volunteering");
    await userEvent.click(within(screen.getByRole("table", { name: "Activity categories" })).getAllByRole("button", { name: "Edit" })[0]);
    const again = await screen.findByRole("dialog", { name: "Edit category" });
    expect(within(again).getByLabelText(/^Name/)).toHaveValue("Volunteering");
    // Escape makes the browser fire "cancel" on the native dialog (jsdom does not do it on a key press)
    fireEvent(again, new Event("cancel", { cancelable: true }));
    await waitFor(() => expect(openDialog()).toBeNull());
  });

  it("edits a criterion's name and description, and reports a change made by someone else", async () => {
    setup();
    await screen.findByRole("table", { name: "Scoring rule versions of Community engagement" });
    await userEvent.click(screen.getByRole("button", { name: "Edit Community engagement" }));
    const form = await screen.findByRole("dialog", { name: "Edit Community engagement" });
    const name = within(form).getByLabelText(/^Name/);
    expect(name).toHaveFocus();
    await userEvent.clear(name);
    await userEvent.type(name, "Community and service");
    await userEvent.click(within(form).getByRole("button", { name: "Save criterion" }));
    expect(await screen.findByText('Criterion "Community and service" saved.')).toBeInTheDocument();
    await waitFor(() => expect(openDialog()).toBeNull());
    expect(ensureConfig(readDb()).criteria[0].name).toBe("Community and service");
    expect(ensureConfig(readDb()).versions).toHaveLength(2);

    await userEvent.click(await screen.findByRole("button", { name: "Edit Community and service" }));
    const second = await screen.findByRole("dialog", { name: "Edit Community and service" });
    updateDb((db) => {
      ensureConfig(db).criteria[0].version += 1;
    });
    await userEvent.type(within(second).getByLabelText(/^Name/), " 2");
    await userEvent.click(within(second).getByRole("button", { name: "Save criterion" }));
    expect(await within(second).findByText("Changed by someone else")).toBeInTheDocument();
    await userEvent.click(within(second).getByRole("button", { name: "Load the latest values" }));
    await waitFor(() => expect(openDialog()).toBeNull());
  });

  it("adds a criterion and shows it with its code and description, clearing the form", async () => {
    setup();
    await screen.findByText("Volunteering");
    const form = screen.getByRole("form", { name: "Add a criterion" });
    await userEvent.type(within(form).getByLabelText(/^Code/), "SVC");
    await userEvent.type(within(form).getByLabelText(/^Name/), "Service learning");
    await userEvent.type(within(form).getByLabelText(/^Description/), "Community projects");
    await userEvent.click(within(form).getByRole("button", { name: "Add criterion" }));
    expect(await screen.findByRole("heading", { name: /Service learning \(SVC\)/ })).toBeInTheDocument();
    const created = ensureConfig(readDb()).criteria.find((c) => c.code === "SVC")!;
    expect(created.name).toBe("Service learning");
    expect(created.description).toBe("Community projects");
    expect(created.active).toBe(true);
    expect(within(form).getByLabelText(/^Code/)).toHaveValue("");
    expect(within(form).getByLabelText(/^Name/)).toHaveValue("");
    expect(within(form).getByLabelText(/^Description/)).toHaveValue("");
  });

  it("deactivates a criterion and shows it again only when inactive criteria are included", async () => {
    setup();
    const criteria = screen.getByRole("region", { name: "Training-score criteria" });
    await within(criteria).findByRole("heading", { name: /Academic development/ });
    await userEvent.click(within(criteria).getByRole("button", { name: "Deactivate Academic development" }));
    const dialog = await screen.findByRole("dialog", { name: "Deactivate this criterion?" });
    expect(within(dialog).getByText(/can no longer be used for new awards/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Deactivate" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: /Academic development/ })).not.toBeInTheDocument());
    expect(ensureConfig(readDb()).criteria.find((c) => c.name === "Academic development")?.active).toBe(false);

    await userEvent.click(within(criteria).getByRole("checkbox", { name: "Show inactive" }));
    const heading = await screen.findByRole("heading", { name: /Academic development/ });
    const card = heading.closest("div")!.parentElement!.parentElement!;
    expect(within(card).getByText("Inactive")).toBeInTheDocument();
  });

  it("a rule version is created as a draft, its impact is previewed, and activating a future rule keeps the current one in force", async () => {
    setup();
    await screen.findByRole("table", { name: "Scoring rule versions of Community engagement" });
    const card = screen.getByRole("heading", { name: /Community engagement/ }).closest("div")!.parentElement!.parentElement!;
    await userEvent.click(within(card).getByRole("button", { name: "Add a rule version" }));
    const form = await screen.findByRole("form", { name: "Add a rule version to Community engagement" });
    await within(form).findByRole("option", { name: "Q1/2027" });
    await userEvent.selectOptions(within(form).getByLabelText(/^Semester(?! cap)/), "20262");
    await userEvent.type(within(form).getByLabelText(/Effective from/), "2027-02-01T00:00");
    await userEvent.clear(within(form).getByLabelText(/Maximum points/));
    await userEvent.type(within(form).getByLabelText(/Maximum points/), "20");
    await userEvent.click(within(form).getByRole("button", { name: "Save as draft" }));
    expect(await screen.findByText(/saved as a draft/)).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: "Preview impact of the 20262 rule" }));
    expect(await screen.findByText("Impact of activating this rule")).toBeInTheDocument();
    expect(screen.getByText(/Awards already made \(5\) keep the rule they were made under/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Activate the 20262 rule" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Activate" }));
    expect(await screen.findByText(/takes effect on its date; the current rules stay active until then/)).toBeInTheDocument();
    const cfg = ensureConfig(readDb());
    expect(cfg.versions.find((v) => v.id === "1")!.activatedAt).not.toBeNull();
    expect(cfg.awardsByCriterion["1"]).toBe(5);
  });

  it("a conflicting range is explained on the field and nothing is saved", async () => {
    setup();
    await screen.findByRole("table", { name: "Scoring rule versions of Community engagement" });
    const card = screen.getByRole("heading", { name: /Community engagement/ }).closest("div")!.parentElement!.parentElement!;
    await userEvent.click(within(card).getByRole("button", { name: "Add a rule version" }));
    const form = await screen.findByRole("form", { name: "Add a rule version to Community engagement" });
    await within(form).findByRole("option", { name: "Q1/2027" });
    await userEvent.selectOptions(within(form).getByLabelText(/^Semester(?! cap)/), "20262");
    await userEvent.type(within(form).getByLabelText(/Effective from/), "2027-02-01T00:00");
    await userEvent.clear(within(form).getByLabelText(/Minimum points/));
    await userEvent.type(within(form).getByLabelText(/Minimum points/), "12");
    await userEvent.click(within(form).getByRole("button", { name: "Save as draft" }));
    expect(await within(form).findByText("The minimum must not be above the maximum")).toBeInTheDocument();
    expect(ensureConfig(readDb()).versions).toHaveLength(2);
  });

  it("imports categories from a file: review shows the impact and a used category cannot be deactivated", async () => {
    setup();
    await screen.findByText("Volunteering");
    const section = screen.getByRole("region", { name: "Import from a file" });
    await userEvent.upload(within(section).getByLabelText(/^File/), new File(["name,isActive\nVolunteering,false\nSports,true"], "c.csv", { type: "text/csv" }));
    await userEvent.click(within(section).getByRole("button", { name: "Check file" }));
    expect(await within(section).findByText(/2 rows: 1 valid, 1 invalid/)).toBeInTheDocument();
    expect(within(section).getByText(/Activities use this category \(3\)/)).toBeInTheDocument();
    expect(within(section).getByTestId("import-impact")).toHaveTextContent("0 existing records affected");
    await userEvent.click(within(section).getByRole("button", { name: "Confirm 1 row" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Confirm import" }));
    expect(await within(section).findByText("Import applied")).toBeInTheDocument();
    expect(ensureConfig(readDb()).categories.some((c) => c.name === "Sports")).toBe(true);
    expect(ensureConfig(readDb()).categories[0].active).toBe(true);
  });

  it("imports criteria: a conflicting range is flagged, the impact lists the semester and the used version is untouched", async () => {
    setup();
    await screen.findByText("Volunteering");
    const section = screen.getByRole("region", { name: "Import from a file" });
    await userEvent.selectOptions(within(section).getByLabelText(/What to import/), "score-criteria");
    const csv = [
      "code,name,description,semesterId,activationAt,weight,minPoints,maxPoints,semesterCap",
      "SEED-COMMUNITY,Community engagement,,20261,2026-12-01T00:00:00+07:00,1,0,10,30",
      "SEED-ACADEMIC,Academic development,,20261,2026-12-15T00:00:00+07:00,1,12,8,30",
    ].join("\n");
    await userEvent.upload(within(section).getByLabelText(/^File/), new File([csv], "k.csv", { type: "text/csv" }));
    await userEvent.click(within(section).getByRole("button", { name: "Check file" }));
    expect(await within(section).findByText(/2 rows: 1 valid, 1 invalid/)).toBeInTheDocument();
    expect(within(section).getByText(/The minimum must not be above the maximum/)).toBeInTheDocument();
    expect(within(section).getByTestId("import-impact")).toHaveTextContent("semesters 20261");
    await userEvent.click(within(section).getByRole("button", { name: "Confirm 1 row" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Confirm import" }));
    await within(section).findByText("Import applied");
    const cfg = ensureConfig(readDb());
    expect(cfg.versions).toHaveLength(3);
    expect(cfg.versions[2].activatedAt).toBeNull();
    expect(cfg.versions[0].activatedAt).not.toBeNull();
    expect(cfg.awardsByCriterion["1"]).toBe(5);
  });

  it("error: shows the failure and retries", async () => {
    setMockFailures(["manageConfig"]);
    setup();
    expect(await screen.findByText("The categories could not be loaded")).toBeInTheDocument();
    expect(await screen.findByText("The criteria could not be loaded")).toBeInTheDocument();
    setMockFailures([]);
    await userEvent.click(screen.getAllByRole("button", { name: /try again|retry/i })[0]);
    expect(await screen.findByText("Volunteering")).toBeInTheDocument();
  });

  it("empty: no categories and no criteria", async () => {
    updateDb((db) => {
      const cfg = ensureConfig(db);
      cfg.categories = [];
      cfg.criteria = [];
      cfg.versions = [];
    });
    setup();
    expect(await screen.findByText("No categories")).toBeInTheDocument();
    expect(await screen.findByText("No criteria")).toBeInTheDocument();
  });

  it("403: a manager sees the forbidden state", async () => {
    setup("manager1@example.invalid");
    expect((await screen.findAllByText("You don't have permission to view this page")).length).toBeGreaterThan(0);
  });

  it("401: an invalid session sends the user to sign in", async () => {
    signInAs("admin@example.invalid");
    setToken("not-a-valid-token");
    renderWithProviders(<ConfigurationView />, { route: "/admin/configuration" });
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalled());
    expect(String(mockRouter.replace.mock.calls[0][0])).toContain("/login");
  });
});
