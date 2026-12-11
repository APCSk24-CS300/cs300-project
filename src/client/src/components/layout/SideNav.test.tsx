import { tEnglish } from "../../../tests/english";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { act } from "@testing-library/react";
import { refreshTestLocale } from "../../../tests/intl";
import { LOCALE_COOKIE } from "@/i18n/config";
import { SideNav } from "@/components/layout/SideNav";
import { NAVIGATION, flattenNav, navigationForRole } from "@/libs/navigation";
import { ROLE_CODES } from "@/libs/roles";
import { setMockRoute } from "../../../tests/navigation-mock";
import { render, screen, within } from "../../../tests/test-utils";

describe("SideNav (FR-024)", () => {
  it.each(ROLE_CODES)("renders exactly the %s items and no other role's items", (role) => {
    const { container } = render(<SideNav items={NAVIGATION[role]} currentPath={NAVIGATION[role][0].href} />);
    const labels = Array.from(container.querySelectorAll("[data-nav-label]")).map((el) => el.textContent);
    // A group lists its own label, then its sub-items.
    expect(labels).toEqual(NAVIGATION[role].flatMap((i) => [
      tEnglish(i.label),
      ...(i.children ?? []).map((c) => tEnglish(c.label)),
    ]));
    for (const other of ROLE_CODES.filter((r) => r !== role)) {
      for (const item of NAVIGATION[other].filter((i) => !NAVIGATION[role].some((m) => m.label === i.label))) {
        expect(screen.queryByText(tEnglish(item.label))).not.toBeInTheDocument();
      }
    }
  });

  it("marks the current page and makes only available items links", () => {
    render(<SideNav items={NAVIGATION.administrator} currentPath="/admin/users/new" />);
    expect(screen.getByRole("link", { name: "User Management" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Dashboard" })).not.toHaveAttribute("aria-current");
    expect(screen.getAllByRole("link")).toHaveLength(
      NAVIGATION.administrator.filter((i) => i.status === "available").length,
    );
  });

  it("coming-soon items have no href, are aria-disabled, skipped by Tab and labelled", async () => {
    render(<SideNav items={NAVIGATION.student} currentPath="/student/dashboard" />);
    expect(screen.getByRole("link", { name: "Calendar" })).toHaveAttribute("href", "/student/calendar");
    const drs = screen.getByText("DRS Management").closest("[aria-disabled]");
    expect(drs).toHaveAttribute("aria-disabled", "true");
    expect(drs?.closest("a")).toBeNull();
    const available = NAVIGATION.student.filter((i) => i.status === "available");
    expect(screen.getAllByText("Coming soon")).toHaveLength(NAVIGATION.student.length - available.length);

    // Tab visits only the available items, in order, then leaves the nav.
    for (const item of available) {
      await userEvent.tab();
      expect(screen.getByRole("link", { name: tEnglish(item.label) })).toHaveFocus();
    }
    await userEvent.tab();
    expect(document.body).toHaveFocus();
  });

  it.each([
    ["student", "score.read_own", "/student/participation-history", "Participation History", "Lịch sử tham gia"],
    ["manager", "score.submit", "/manager/non-activity-training-scores", "Non-Activity Training Scores", "Điểm rèn luyện ngoài hoạt động"],
    ["student", "score.read_own", "/student/training-scores", "My Training Scores", "Điểm rèn luyện của tôi"],
  ] as const)("localizes %s participation navigation from the global locale (%s, %s)", (role, permission, path, english, vietnamese) => {
    const items = path === "/student/participation-history" ? NAVIGATION.student : navigationForRole(role, true, [permission]);
    const setLanguage = (locale: "en" | "vi") => {
      document.cookie = `${LOCALE_COOKIE}=${locale}; Path=/`;
      act(() => refreshTestLocale());
    };
    vi.stubEnv("NODE_ENV", "development");
    try {
      setMockRoute(`${path}?lang=en`);
      setLanguage("vi");
      render(<SideNav items={items} currentPath={path} collapsed />);
      const link = screen.getByRole("link", { name: vietnamese });
      expect(link).toHaveAttribute("href", path);
      expect(link).toHaveAttribute("aria-current", "page");
      expect(link).toHaveAttribute("aria-label", vietnamese);

      setLanguage("en");
      expect(screen.getByRole("link", { name: english })).toBe(link);
      expect(link).toHaveAttribute("href", path);
      expect(link).toHaveAttribute("aria-label", english);
      expect(link).toHaveAttribute("aria-current", "page");

      setLanguage("vi");
      expect(screen.getByRole("link", { name: vietnamese })).toBe(link);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  describe("collapsed rail", () => {
    it("keeps every link's accessible name and the current page", () => {
      render(<SideNav items={NAVIGATION.student} currentPath="/student/dashboard" collapsed />);
      for (const item of NAVIGATION.student.filter((i) => i.status === "available")) {
        const label = tEnglish(item.label);
        expect(screen.getByRole("link", { name: label })).toHaveAttribute("aria-label", label);
      }
      expect(screen.getByRole("link", { name: "Dashboard" })).toHaveAttribute("aria-current", "page");
    });

    it("shows the label in a tooltip on keyboard focus and hides it on Escape or blur", async () => {
      render(<SideNav items={NAVIGATION.student} currentPath="/student/dashboard" collapsed />);
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
      await userEvent.tab();
      expect(screen.getByRole("tooltip")).toHaveTextContent(tEnglish(NAVIGATION.student[0].label));
      await userEvent.keyboard("{Escape}");
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
      await userEvent.tab();
      await userEvent.tab();
      expect(screen.getAllByRole("tooltip")).toHaveLength(1);
    });

    it("shows the label and the Coming soon badge for a coming-soon item on hover, and it stays unclickable", async () => {
      render(<SideNav items={NAVIGATION.student} currentPath="/student/dashboard" collapsed />);
      const drs = screen.getByText("DRS Management").closest("[aria-disabled]") as HTMLElement;
      await userEvent.hover(drs);
      const tooltip = screen.getByRole("tooltip");
      expect(tooltip).toHaveTextContent("DRS Management");
      expect(tooltip).toHaveTextContent("Coming soon");
      expect(drs.closest("a")).toBeNull();
      await userEvent.unhover(drs);
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    });

    it("shows no tooltips when expanded", async () => {
      render(<SideNav items={NAVIGATION.student} currentPath="/student/dashboard" />);
      await userEvent.tab();
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    });
  });

  describe("manager Activities group", () => {
    const manager = NAVIGATION.manager;

    it("opens in place and lists Discovery, Management and Reports", async () => {
      render(<SideNav items={manager} currentPath="/manager/dashboard" />);
      const group = screen.getByRole("button", { name: "Activities" });
      expect(group).toHaveAttribute("aria-expanded", "false");
      await userEvent.click(group);
      expect(group).toHaveAttribute("aria-expanded", "true");
      expect(screen.getByRole("link", { name: "Activity Discovery" })).toHaveAttribute("href", "/manager/activity-discovery");
      expect(screen.getByRole("link", { name: "Activity Management" })).toHaveAttribute("href", "/manager/activities");
      expect(screen.getByRole("link", { name: "Activity Reports" })).toHaveAttribute("href", "/manager/reports");
    });

    it("starts open on a sub-page, marking only that sub-item as current", () => {
      render(<SideNav items={manager} currentPath="/manager/activities/ACT-1" />);
      expect(screen.getByRole("button", { name: "Activities" })).toHaveAttribute("aria-expanded", "true");
      expect(screen.getByRole("link", { name: "Activity Management" })).toHaveAttribute("aria-current", "page");
      expect(screen.getByRole("link", { name: "Activity Discovery" })).not.toHaveAttribute("aria-current");
    });

    it("on the collapsed rail, shows the sub-items in a flyout on focus and closes it with Escape", async () => {
      render(<SideNav items={manager} currentPath="/manager/dashboard" collapsed />);
      const group = screen.getByRole("button", { name: "Activities" });
      expect(screen.queryByRole("group", { name: "Activities" })).not.toBeInTheDocument();
      await userEvent.tab(); // Dashboard
      await userEvent.tab(); // the group
      expect(group).toHaveFocus();
      const flyout = screen.getByRole("group", { name: "Activities" });
      expect(flyout.querySelectorAll("a")).toHaveLength(3);
      await userEvent.keyboard("{Escape}");
      expect(screen.queryByRole("group", { name: "Activities" })).not.toBeInTheDocument();
    });

    it("on the collapsed rail, opens the flyout on hover and keeps it while the pointer is over it", async () => {
      render(<SideNav items={manager} currentPath="/manager/dashboard" collapsed />);
      await userEvent.hover(screen.getByRole("button", { name: "Activities" }));
      const link = within(screen.getByRole("group", { name: "Activities" })).getByRole("link", { name: "Activity Reports" });
      await userEvent.hover(link);
      expect(screen.getByRole("group", { name: "Activities" })).toBeInTheDocument();
      await userEvent.unhover(link);
      expect(screen.queryByRole("group", { name: "Activities" })).not.toBeInTheDocument();
    });

    it("flattenNav lists the sub-items in place of the group", () => {
      expect(flattenNav(manager).some((i) => i.id === "activities")).toBe(false);
      expect(flattenNav(manager).filter((i) => i.href === "/manager/activity-discovery")).toHaveLength(1);
    });
  });
});
