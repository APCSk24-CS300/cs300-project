import type { AttendanceFilters } from "./attendance-api";
import { participationLocale } from "../participation-shared/locale";

export const attendanceHome = "/manager/attendance-result";
export type AttendanceQuery = Record<string, string | string[] | undefined>;
export type AttendanceGrid = "grid" | "list";
const resultStates = ["incomplete_attendance", "pending_verification", "verified", "pending_reconfirmation"] as const;

export function readAttendanceQuery(params: AttendanceQuery) {
  const text = (key: string) => {
    const value = params[key];
    return typeof value === "string" ? value : "";
  };
  const page = Number(text("page"));
  const filters: AttendanceFilters = {
    q: text("q").trim().slice(0, 150) || undefined,
    categoryId: text("categoryId").trim().slice(0, 64) || undefined,
    resultState: resultStates.find(value => value === text("resultState")),
    initialOverdue: text("initialOverdue") === "true" ? true : undefined,
    page: Number.isInteger(page) && page > 0 && page <= 1_000_000 ? page : 1,
  };
  return { filters, view: (text("view") === "list" ? "list" : "grid") as AttendanceGrid, locale: participationLocale(text("lang")) };
}

export type AttendanceNavigation = ReturnType<typeof readAttendanceQuery>;

export function attendanceHref(context: AttendanceNavigation, activityId?: string, sessionId?: string) {
  const target = [attendanceHome, ...(activityId ? [encodeURIComponent(activityId)] : []),
    ...(sessionId ? ["sessions", encodeURIComponent(sessionId)] : [])].join("/");
  const params = new URLSearchParams();
  const { filters, view, locale } = context;
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== "" && !(key === "page" && value === 1)) params.set(key, String(value));
  }
  if (view === "list") params.set("view", "list");
  if (locale === "en") params.set("lang", "en");
  return params.size ? target + "?" + params.toString() : target;
}
