import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SideNav } from "@/components/layout/SideNav";
import { NAVIGATION, navigationForRole } from "@/libs/navigation";
import { ROLE_CODES } from "@/libs/roles";
import { setMockRoute } from "../../../tests/navigation-mock";
import { render, screen, within } from "../../../tests/test-utils";

describe("SideNav (FR-024)", () => {
  it.each(ROLE_CODES)("renders exactly the %s items and no other role's items", (role) => {
    render(<SideNav items={NAVIGATION[role]} currentPath={NAVIGATION[role][0].href} />);
    const labels = screen.getAllByRole("listitem").map((li) => within(li).getByText(/./, { selector: "a > span, span > span > span:last-child" }).textContent);
    expect(labels).toEqual(NAVIGATION[role].map((i) => i.ucId === "UC-23" ? "Lịch sử tham gia" : i.label));
    for (const other of ROLE_CODES.filter((r) => r !== role)) {
      for (const item of NAVIGATION[other].filter((i) => !NAVIGATION[role].some((m) => m.label === i.label))) {
        expect(screen.queryByText(item.label)).not.toBeInTheDocument();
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
    const training = screen.getByText("DRS Management").closest("[aria-disabled]");
    expect(training).toHaveAttribute("aria-disabled", "true");
    expect(training?.closest("a")).toBeNull();
    const available = NAVIGATION.student.filter((i) => i.status === "available");
    expect(screen.getAllByText("Coming soon")).toHaveLength(NAVIGATION.student.length - available.length);

    // Tab visits only the available items, in order, then leaves the nav.
    for (const item of available) {
      await userEvent.tab();
      expect(screen.getByRole("link", { name: item.ucId === "UC-23" ? "Lịch sử tham gia" : item.label })).toHaveFocus();
    }
    await userEvent.tab();
    expect(document.body).toHaveFocus();
  });

  it("keeps the UC-23 language when navigating with the existing development preview", () => {
    vi.stubEnv("NODE_ENV", "development");
    try {
      setMockRoute("/student/dashboard?lang=en");
      render(<SideNav items={NAVIGATION.student} currentPath="/student/dashboard" />);
      expect(screen.getByRole("link", { name: "Participation History" })).toHaveAttribute("href", "/student/participation-history?lang=en");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("localizes the mock UC-22 link and keeps the English development preference", () => {
    const path = "/manager/non-activity-training-scores";
    const items = navigationForRole("manager", true, ["score.submit"]);
    const { unmount } = render(<SideNav items={items} currentPath={path} />);
    expect(screen.getByRole("link", { name: "Điểm rèn luyện ngoài hoạt động" })).toHaveAttribute("aria-current", "page");
    unmount();
    vi.stubEnv("NODE_ENV", "development");
    try {
      setMockRoute("/manager/dashboard?lang=en");
      render(<SideNav items={items} currentPath="/manager/dashboard" />);
      expect(screen.getByRole("link", { name: "Non-Activity Training Scores" })).toHaveAttribute("href", `${path}?lang=en`);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("localizes the mock UC-24 link and keeps the English development preference", () => {
    const path = "/student/training-scores";
    const items = navigationForRole("student", true, ["score.read_own"]);
    const { unmount } = render(<SideNav items={items} currentPath={path} />);
    expect(screen.getByRole("link", { name: "Điểm rèn luyện của tôi" })).toHaveAttribute("aria-current", "page");
    unmount();
    vi.stubEnv("NODE_ENV", "development");
    try {
      setMockRoute("/student/dashboard?lang=en");
      render(<SideNav items={items} currentPath="/student/dashboard" />);
      expect(screen.getByRole("link", { name: "My Training Scores" })).toHaveAttribute("href", `${path}?lang=en`);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
