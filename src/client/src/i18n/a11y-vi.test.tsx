import { beforeEach, describe, expect, it } from "vitest";
import type { ReactElement } from "react";
import LoginForm from "@/features/auth/components/LoginForm";
import { UserListView } from "@/features/admin-users/components/UserListView";
import { ActivityList } from "@/features/manager-activities/components/ActivityList";
import { MyRegistrationsView } from "@/features/registrations/components/MyRegistrationsView";
import { OpenActivitiesView } from "@/features/registrations/components/OpenActivitiesView";
import vi from "@/messages/vi.json";
import { expectNoA11yViolations, renderWithProviders, screen, signInAs } from "../../tests/test-utils";

const content = vi.registrations.content;

const SCREENS: [string, string | null, string, ReactElement, () => Promise<unknown>][] = [
  ["login", null, "/login", <LoginForm key="login" />, () => screen.findByRole("button", { name: /đăng nhập/i })],
  ["open activities", "student1@example.invalid", "/student/activities", <OpenActivitiesView key="open" />, () => screen.findByRole("list", { name: content.openActivities.listLabel })],
  ["my registrations", "student1@example.invalid", "/student/registrations", <MyRegistrationsView key="mine" />, () => screen.findByRole("list", { name: content.myRegistrations.listLabel })],
  ["managed activities", "manager1@example.invalid", "/manager/activities", <ActivityList key="managed" />, () => screen.findByRole("table")],
  ["user list", "admin@example.invalid", "/admin/users", <UserListView key="users" />, () => screen.findByRole("table")],
];

describe("accessibility in Vietnamese on representative screens (SC-006)", () => {
  beforeEach(() => {
    document.cookie = "locale=vi; Path=/";
  });

  it.each(SCREENS)("%s has no serious violation", async (_name, email, route, ui, loaded) => {
    if (email) signInAs(email);
    const { container } = renderWithProviders(ui, { route });
    await loaded();
    expect(container.textContent).not.toContain("i18n::");
    await expectNoA11yViolations(container);
  });
});
