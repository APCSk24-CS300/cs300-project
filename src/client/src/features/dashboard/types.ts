import type { RoleCode } from "@/libs/roles";

export type OverviewPeriod = { kind: "year"; year: number } | { kind: "all" };
export type OverviewCardState = "loading" | "success" | "error" | "forbidden" | "unavailable";
export type OverviewDateBasis = "registration-date" | "session-start" | "activity-start" | "report-period";
export type OverviewDestinationId = "activities" | "registrations" | "calendar" | "reports";

export interface OverviewCard {
  id: OverviewDestinationId;
  title: string;
  value: string;
  detail: string;
  dateBasis?: OverviewDateBasis;
}

/** What the dashboard needs about the user; passed in as a prop (no import of auth internals, C-II). */
export interface DashboardUser {
  fullName: string;
  email: string;
  role: RoleCode;
  studentNumber: string | null;
  faculty: { name: string } | null;
  permissions?: string[];
}
