"use client";

import { useChangeLocale } from "@/i18n/useChangeLocale";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/Badge";
import { LoadingState } from "@/components/ui/LoadingState";
import { ErrorState } from "@/components/ui/ErrorState";
import { isApiError } from "@/libs/api-client";
import type { Resource } from "@/hooks/useAsyncResource";
import { participationInstant, type ParticipationLocale } from "../participation-shared/locale";
import type { AttendanceNavigation } from "./attendance-navigation";
import { AttendanceSnapshotChanged, type AttendanceSummary } from "./attendance-api";
import { attendanceB2, type AttendanceCopy } from "./attendance-b2-messages";

export const attendanceLink = "font-medium text-primary underline underline-offset-4 focus-visible:outline-2";
export function AttendanceLanguage({ navigation }: { navigation: AttendanceNavigation }) {
  const change = useChangeLocale();
  const locale = navigation.locale === "vi" ? "en" : "vi";
  return <button type="button" className={attendanceLink} onClick={() => change(locale)} lang={locale}>
    {locale === "en" ? "English" : "Tiếng Việt"}
  </button>;
}

export function isAttendanceStale(error: unknown) {
  return error instanceof AttendanceSnapshotChanged || (isApiError(error) &&
    (error.status === 412 || error.status === 428 || ["STALE_PREVIEW", "IMPORT_EXPIRED", "ALREADY_CONFIRMED"].includes(error.code)));
}

export function attendanceErrorKey(error: unknown): "stale" | "failure" | "signIn" | "forbidden" | "missingRecord" | "staleHeader" | "expiredDraft" | "registrationEvidence" | "validation" {
  if (error instanceof AttendanceSnapshotChanged) return "stale";
  if (!isApiError(error)) return "failure";
  if (error.status === 401) return "signIn";
  if (error.status === 403) return "forbidden";
  if (error.status === 404) return "missingRecord";
  if (error.status === 428 || error.status === 412) return "staleHeader";
  if (error.code === "IMPORT_EXPIRED") return "expiredDraft";
  if (isAttendanceStale(error)) return "stale";
  if (error.code === "ATTENDANCE_EVIDENCE_UNAVAILABLE") return "registrationEvidence";
  if (error.status === 400 || error.status === 422 || error.status === 409) return "validation";
  return "failure";
}

export function attendanceError(error: unknown, m: AttendanceCopy) {
  return m[attendanceErrorKey(error)];
}

export function AttendanceResource({ resource, copy, children }: {
  resource: Pick<Resource<unknown>, "status" | "error" | "retry">; copy: AttendanceCopy; children: ReactNode;
}) {
  if (resource.status === "loading") return <LoadingState label={copy.load} />;
  if (resource.status !== "success") return <ErrorState title={attendanceError(resource.error, copy)}
    onRetry={resource.status === "forbidden" ? undefined : resource.retry} retryLabel={copy.retry} />;
  return children;
}

export function AttendanceStatus({ activity, copy }: { activity: AttendanceSummary; copy: AttendanceCopy }) {
  return <div className="flex flex-wrap items-center gap-2">
    <Badge tone="success" withDot>{copy.completed}</Badge>
    <Badge tone={activity.resultState === "verified" ? "success" : "neutral"}>{copy[activity.resultState]}</Badge>
    {activity.initialOverdue && <Badge tone="warning" withDot>{copy.overdue}</Badge>}
  </div>;
}

export function AttendanceFacts({ activity, locale }: { activity: AttendanceSummary; locale: ParticipationLocale }) {
  const m = attendanceB2[locale];
  return <dl className="grid gap-3 text-sm sm:grid-cols-2">
    <div><dt className="text-text-muted">{m.completion}</dt><dd className="mt-1 font-medium">
      {activity.completedAt ? participationInstant(activity.completedAt, locale) : m.timingUnavailable}</dd></div>
    <div><dt className="text-text-muted">{m.deadline}</dt><dd className="mt-1 font-medium">
      {activity.initialDeadlineAt ? participationInstant(activity.initialDeadlineAt, locale) : m.unavailable}</dd></div>
    <div className="sm:col-span-2"><dt className="text-text-muted">{m.progress}</dt><dd className="mt-1 flex items-center gap-3">
      <progress className="h-2 w-full max-w-48 overflow-hidden rounded-full accent-primary" aria-label={m.progress}
        value={activity.progress.savedSessions} max={Math.max(1, activity.progress.totalSessions)} />
      <span className="whitespace-nowrap font-medium tabular-nums">{activity.progress.savedSessions} / {activity.progress.totalSessions}</span>
    </dd></div>
  </dl>;
}
