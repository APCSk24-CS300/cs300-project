import { tEnglish } from "../../../../tests/english";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { UNIVERSITY_LINKS_CONTENT, UniversityLinks } from "@/features/services/components/UniversityLinks";
import { HUB_CONTENT } from "@/features/services/config/content";
import { NAVIGATION } from "@/libs/navigation";
import { readDb } from "@/mocks/db/store";
import { expectNoA11yViolations, renderWithProviders, screen, signInAs, waitFor, within } from "../../../../tests/test-utils";

// One University Links page for every role; the administrator manages the links on the same page (no second tab).
// Answers come from the MSW hub handlers; the mock DB is reset before each test.
function setup(as: string, initialManage = false) {
  signInAs(as);
  return renderWithProviders(<UniversityLinks initialManage={initialManage} />, { route: "/services" });
}

describe("UniversityLinks", () => {
  it("is the only navigation item for the hub, for every role", () => {
    for (const items of Object.values(NAVIGATION)) {
      expect(items.filter((i) => i.href === "/services").map((i) => tEnglish(i.label))).toEqual(["University Links"]);
    }
    expect(NAVIGATION.administrator.some((i) => tEnglish(i.label) === "Service Links" || i.href === "/admin/services")).toBe(false);
  });

  it("students and managers see the links and no management control", async () => {
    for (const email of ["student1@example.invalid", "manager1@example.invalid"]) {
      const { unmount } = setup(email);
      expect(screen.getByRole("heading", { level: 1, name: HUB_CONTENT.title })).toHaveTextContent("University Links");
      await screen.findByRole("link", { name: /Moodle/ });
      expect(screen.queryByRole("button", { name: UNIVERSITY_LINKS_CONTENT.manage })).not.toBeInTheDocument();
      unmount();
    }
  });

  it("an administrator sees the links first, then manages them on the same page and goes back", async () => {
    const { container } = setup("admin@example.invalid");
    await screen.findByRole("link", { name: /Moodle/ });
    const manage = screen.getByRole("button", { name: UNIVERSITY_LINKS_CONTENT.manage });
    expect(manage).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(manage);

    const table = await screen.findByRole("table", { name: "Service Links" });
    expect(within(table).getByText("Moodle", { selector: "p" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add service" })).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("button", { name: UNIVERSITY_LINKS_CONTENT.back })).toHaveAttribute("aria-pressed", "true");
    await expectNoA11yViolations(container);

    await userEvent.click(screen.getByRole("button", { name: UNIVERSITY_LINKS_CONTENT.back }));
    expect(await screen.findByRole("link", { name: /Moodle/ })).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Service Links" })).not.toBeInTheDocument();
  });

  it("an edit made while managing shows on the links view", async () => {
    setup("admin@example.invalid", true);
    await userEvent.click(await screen.findByRole("button", { name: "Edit Moodle" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Moodle" });
    const name = within(dialog).getByLabelText(/^Name/);
    await userEvent.clear(name);
    await userEvent.type(name, "Moodle LMS");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Saved “Moodle LMS”.")).toBeInTheDocument();
    expect(readDb().serviceLinks.some((l) => l.name === "Moodle LMS")).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: UNIVERSITY_LINKS_CONTENT.back }));
    await waitFor(() => expect(screen.getByRole("link", { name: /Moodle LMS/ })).toBeInTheDocument());
  });

  it("opens in the manage view when asked to (the old /admin/services address)", async () => {
    setup("admin@example.invalid", true);
    expect(await screen.findByRole("table", { name: "Service Links" })).toBeInTheDocument();
  });

  it("a non-administrator never gets the manage view, even when asked for", async () => {
    setup("student1@example.invalid", true);
    await screen.findByRole("link", { name: /Moodle/ });
    expect(screen.queryByRole("table", { name: "Service Links" })).not.toBeInTheDocument();
  });
});
