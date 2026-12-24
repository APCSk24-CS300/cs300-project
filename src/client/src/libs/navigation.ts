import type { MessageKey } from "@/i18n/message";
import { getRoleForPath, isRoleCode, type RoleCode } from "@/libs/roles";

export type NavItemStatus = "available" | "coming-soon";

export interface NavItem {
  id: string;
  /** Message key of the label (specs/009-i18n). */
  label: MessageKey;
  href: string;
  status: NavItemStatus;
  /** Use case the destination traces to. */
  ucId: string;
  /** Sub-items of a group; the group itself is not a destination. */
  children?: NavItem[];
}

/** The destinations of a list: a group's sub-items stand in for the group. */
export function flattenNav(items: NavItem[]): NavItem[] {
  return items.flatMap((item) => (item.children ? flattenNav(item.children) : [item]));
}

/**
 * Role navigation (spec FR-024, user-flow.md §1.5; its second list is the manager's).
 * University Links (`/services`, UC-07) is shared by every role; the administrator manages the
 * links on that same page (BR-ADM-01), so there is no separate Service Links item. Profile (`/profile`, UC-03) is shared by every
 * role too (plan 006). docs-changes DOC-11. Settings closes every list (specs/008-user-settings, D-030).
 * Only destinations built in this phase are `available`; switching an item on later
 * is a one-line change here (FR-024, FR-024a).
 */
export const NAVIGATION: Record<RoleCode, NavItem[]> = {
  student: [
    { id: "dashboard", label: "nav.dashboard", href: "/student/dashboard", status: "available", ucId: "UC-32" },
    { id: "activities", label: "nav.activities", href: "/student/activities", status: "available", ucId: "UC-04" },
    { id: "drs", label: "nav.drs", href: "/student/drs", status: "coming-soon", ucId: "UC-24" },
    { id: "registrations", label: "nav.myRegistrations", href: "/student/registrations", status: "available", ucId: "UC-12" },
    { id: "participation-history", label: "nav.participationHistory", href: "/student/participation-history", status: "available", ucId: "UC-23" },
    { id: "requests", label: "nav.myRequests", href: "/student/requests", status: "available", ucId: "UC-27" },
    { id: "notifications", label: "nav.notifications", href: "/notifications", status: "available", ucId: "UC-17" },
    { id: "calendar", label: "nav.calendar", href: "/student/calendar", status: "available", ucId: "UC-15" },
    { id: "assistant", label: "nav.assistant", href: "/student/assistant", status: "available", ucId: "UC-06" },
    { id: "services", label: "nav.universityLinks", href: "/services", status: "available", ucId: "UC-07" },
    { id: "profile", label: "nav.profile", href: "/profile", status: "available", ucId: "UC-03" },
    { id: "settings", label: "nav.settings", href: "/settings", status: "available", ucId: "UC-03" },
  ],
  manager: [
    { id: "dashboard", label: "nav.dashboard", href: "/manager/dashboard", status: "available", ucId: "UC-32" },
    {
      id: "activities",
      label: "nav.activities",
      href: "/manager/activities",
      status: "available",
      ucId: "UC-18",
      children: [
        { id: "activity-discovery", label: "nav.activityDiscovery", href: "/manager/activity-discovery", status: "available", ucId: "UC-04" },
        { id: "activity-management", label: "nav.activityManagement", href: "/manager/activities", status: "available", ucId: "UC-18" },
        { id: "activity-reports", label: "nav.activityReports", href: "/manager/reports", status: "available", ucId: "UC-20" },
      ],
    },
    { id: "registrations", label: "nav.registrationManagement", href: "/manager/registrations", status: "available", ucId: "UC-14" },
    { id: "notifications", label: "nav.notifications", href: "/notifications", status: "available", ucId: "UC-17" },
    { id: "attendance", label: "nav.attendance", href: "/manager/attendance-result", status: "available", ucId: "UC-21" },
    { id: "appeals", label: "nav.appeals", href: "/manager/appeals", status: "available", ucId: "UC-28" },
    { id: "assistant", label: "nav.assistant", href: "/manager/assistant", status: "available", ucId: "UC-06" },
    { id: "services", label: "nav.universityLinks", href: "/services", status: "available", ucId: "UC-07" },
    { id: "profile", label: "nav.profile", href: "/profile", status: "available", ucId: "UC-03" },
    { id: "settings", label: "nav.settings", href: "/settings", status: "available", ucId: "UC-03" },
  ],
  administrator: [
    { id: "dashboard", label: "nav.dashboard", href: "/admin/dashboard", status: "available", ucId: "UC-32" },
    { id: "users", label: "nav.userManagement", href: "/admin/users", status: "available", ucId: "UC-29" },
    { id: "organizations", label: "nav.organizationManagers", href: "/admin/organizations", status: "available", ucId: "UC-29" },
    { id: "calendars", label: "nav.programsCalendars", href: "/admin/calendars", status: "available", ucId: "UC-30" },
    { id: "locations", label: "nav.locations", href: "/admin/locations", status: "available", ucId: "UC-30" },
    { id: "categories", label: "nav.activityCategories", href: "/admin/categories", status: "coming-soon", ucId: "UC-30" },
    { id: "configuration", label: "nav.configuration", href: "/admin/configuration", status: "available", ucId: "UC-30" },
    { id: "reports", label: "nav.reports", href: "/admin/reports", status: "available", ucId: "UC-31" },
    { id: "audit", label: "nav.auditLogs", href: "/admin/audit-logs", status: "available", ucId: "UC-29" },
    { id: "ai-flags", label: "nav.aiFlags", href: "/admin/ai-flags", status: "available", ucId: "UC-29" },
    { id: "ai-monitoring", label: "nav.adminAi", href: "/admin/ai", status: "available", ucId: "UC-29" },
    { id: "services", label: "nav.universityLinks", href: "/services", status: "available", ucId: "UC-07" },
    { id: "profile", label: "nav.profile", href: "/profile", status: "available", ucId: "UC-03" },
    { id: "settings", label: "nav.settings", href: "/settings", status: "available", ucId: "UC-03" },
  ],
};

export function getDashboardPath(role?: RoleCode | null): string {
  if (!isRoleCode(role)) {
    return "/login";
  }
  return NAVIGATION[role].find((item) => item.id === "dashboard")?.href ?? "/login";
}

export function navigationForRole(role: RoleCode, _mockMode: boolean, permissions: string[]): NavItem[] {
  const items = NAVIGATION[role];
  if (role === "student" && permissions.includes("score.read_own")) {
    return items.map(item => item.ucId === "UC-24" ? {
      ...item, label: "nav.myTrainingScores", href: "/student/training-scores", status: "available",
    } : item);
  }
  if (role !== "manager" || !permissions.includes("score.submit")) return items;
  const insertAt = items.findIndex(item => item.ucId === "UC-21") + 1;
  return [...items.slice(0, insertAt), {
    id: "non-activity-training-scores", label: "nav.nonActivityTrainingScores",
    href: "/manager/non-activity-training-scores", status: "available", ucId: "UC-22",
  }, ...items.slice(insertAt)];
}

export function isSafeRedirectPath(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0) {
    return false;
  }

  if (!value.startsWith("/") || value.startsWith("//")) {
    return false;
  }

  if (value.includes("\\") || /[\u0000-\u001f\u007f]/.test(value)) {
    return false;
  }

  try {
    const url = new URL(value, "https://myhcmus.local");

    if (url.origin !== "https://myhcmus.local") {
      return false;
    }

    if (url.pathname === "/login" || url.pathname.startsWith("/login/")) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

/** A safe return path the given role may open: same-origin, not /login, not another role's area. */
export function isPathAllowedForRole(path: unknown, role: RoleCode): path is string {
  if (!isSafeRedirectPath(path)) {
    return false;
  }
  const pathname = new URL(path, "https://myhcmus.local").pathname;
  if (pathname === "/change-password") {
    return false;
  }
  const owner = getRoleForPath(pathname);
  return owner === null || owner === role;
}

export function getLoginHref(returnTo?: string): string {
  if (!returnTo || !isSafeRedirectPath(returnTo)) {
    return "/login";
  }

  return `/login?redirectTo=${encodeURIComponent(returnTo)}`;
}
