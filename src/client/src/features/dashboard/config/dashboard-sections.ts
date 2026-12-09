import en from "@/messages/en.json";
import type { RoleCode } from "@/libs/roles";

export interface DashboardSection {
  id: string;
  title: string;
  description: string;
  /** No contract operation yet (spec GAP-J, DOC-15): shown as "Not yet available". */
  status: "unavailable";
  ucRef: string;
}

/** UC-32 A3–A5 summary sections per role (draft). Note: keep descriptions free of digits. */
export const DASHBOARD_SECTIONS: Record<RoleCode, DashboardSection[]> = {
  student: [
    {
      id: "upcoming",
      title: en.dashboard.sections.student.upcoming.title,
      description: en.dashboard.sections.student.upcoming.description,
      status: "unavailable",
      ucRef: "UC-32 A3",
    },
    {
      id: "registrations",
      title: en.dashboard.sections.student.registrations.title,
      description: en.dashboard.sections.student.registrations.description,
      status: "unavailable",
      ucRef: "UC-32 A3",
    },
    {
      id: "score",
      title: en.dashboard.sections.student.score.title,
      description: en.dashboard.sections.student.score.description,
      status: "unavailable",
      ucRef: "UC-32 A3",
    },
    {
      id: "requests",
      title: en.dashboard.sections.student.requests.title,
      description: en.dashboard.sections.student.requests.description,
      status: "unavailable",
      ucRef: "UC-32 A3",
    },
  ],
  manager: [
    {
      id: "activities",
      title: en.dashboard.sections.manager.activities.title,
      description: en.dashboard.sections.manager.activities.description,
      status: "unavailable",
      ucRef: "UC-32 A4",
    },
    {
      id: "registrations",
      title: en.dashboard.sections.manager.registrations.title,
      description: en.dashboard.sections.manager.registrations.description,
      status: "unavailable",
      ucRef: "UC-32 A4",
    },
    {
      id: "upcoming",
      title: en.dashboard.sections.manager.upcoming.title,
      description: en.dashboard.sections.manager.upcoming.description,
      status: "unavailable",
      ucRef: "UC-32 A4",
    },
    {
      id: "verifications",
      title: en.dashboard.sections.manager.verifications.title,
      description: en.dashboard.sections.manager.verifications.description,
      status: "unavailable",
      ucRef: "UC-32 A4",
    },
  ],
  administrator: [
    {
      id: "activity",
      title: en.dashboard.sections.administrator.activity.title,
      description: en.dashboard.sections.administrator.activity.description,
      status: "unavailable",
      ucRef: "UC-32 A5",
    },
    {
      id: "registrations",
      title: en.dashboard.sections.administrator.registrations.title,
      description: en.dashboard.sections.administrator.registrations.description,
      status: "unavailable",
      ucRef: "UC-32 A5",
    },
    {
      id: "participation",
      title: en.dashboard.sections.administrator.participation.title,
      description: en.dashboard.sections.administrator.participation.description,
      status: "unavailable",
      ucRef: "UC-32 A5",
    },
    {
      id: "scores",
      title: en.dashboard.sections.administrator.scores.title,
      description: en.dashboard.sections.administrator.scores.description,
      status: "unavailable",
      ucRef: "UC-32 A5",
    },
  ],
};
