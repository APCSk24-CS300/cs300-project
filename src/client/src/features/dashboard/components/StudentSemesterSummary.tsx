"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/Button";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { registrationService } from "@/features/registrations/services/registration.service";
import type { ActivityRegistrationDetail } from "@/features/registrations/types/registration";

const MOCK_POINTS_PER_ACTIVITY = 5;

type SemesterSummary = {
  semesterName: string | null;
  registeredActivities: number;
  confirmedActivities: number;
  partial: boolean;
};

function semestersOf(activity: ActivityRegistrationDetail) {
  if (activity.semesters?.length) return activity.semesters;
  return activity.semester ? [activity.semester] : [];
}

async function loadSemesterSummary(): Promise<SemesterSummary> {
  const registrations = await registrationService.listMyRegistrations();
  const activeRegistrations = registrations.filter((registration) =>
    registration.status === "confirmed" || registration.status === "pending_approval" || registration.status === "waitlisted",
  );
  if (activeRegistrations.length === 0) {
    return { semesterName: null, registeredActivities: 0, confirmedActivities: 0, partial: false };
  }

  const results = await Promise.allSettled(
    activeRegistrations.map(async (registration) => ({
      registration,
      activity: await registrationService.getActivity(registration.activityId),
    })),
  );
  const details = results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
  if (details.length === 0) throw new Error("Current-semester activity details are unavailable.");

  const now = new Date();
  const activeSemester = details
    .flatMap(({ activity }) => semestersOf(activity))
    .filter((semester) => semester.startsAt <= now && semester.endsAt >= now)
    .sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime())[0];

  if (!activeSemester) {
    return { semesterName: null, registeredActivities: 0, confirmedActivities: 0, partial: results.some((result) => result.status === "rejected") };
  }

  const inCurrentSemester = details.filter(({ activity }) =>
    semestersOf(activity).some((semester) => semester.id === activeSemester.id),
  );
  const expectedScoreActivities = inCurrentSemester.filter(({ registration, activity }) =>
    registration.status === "confirmed" && (activity.scoringSemester?.id == null || activity.scoringSemester.id === activeSemester.id),
  ).length;

  return {
    semesterName: activeSemester.name,
    registeredActivities: inCurrentSemester.length,
    confirmedActivities: expectedScoreActivities,
    partial: results.some((result) => result.status === "rejected"),
  };
}

function MetricCard({ title, value, detail, href, actionLabel }: { title: string; value: string; detail: string; href: string; actionLabel: string }) {
  return (
    <article className="flex min-h-40 flex-col justify-between gap-4 rounded-card border border-divider bg-surface p-5 shadow-card">
      <div>
        <h3 className="text-base font-semibold text-heading">{title}</h3>
        <p className="mt-3 text-3xl font-bold tabular-nums text-primary">{value}</p>
        <p className="mt-1.5 text-sm leading-relaxed text-text-muted">{detail}</p>
      </div>
      <div className="border-t border-divider pt-3">
        <Button href={href} variant="outline" size="sm">{actionLabel}</Button>
      </div>
    </article>
  );
}

/** Current-semester counts use activity semester metadata; the score is a clearly labeled placeholder until DRS is available. */
export function StudentSemesterSummary() {
  const t = useTranslations("dashboard.semester");
  const summary = useAsyncResource(loadSemesterSummary, ["student-current-semester-summary"]);
  if (summary.status === "loading") {
    return <>
      <MetricCard title={t("registered")} value="…" detail={t("loadingRegistrations")} href="/student/registrations" actionLabel={t("viewRegistrations")} />
      <MetricCard title={t("expected")} value="…" detail={t("loadingEstimate")} href="/student/activities" actionLabel={t("browseActivities")} />
    </>;
  }
  if (summary.status !== "success" || !summary.data) {
    const detail = summary.status === "forbidden"
      ? t("forbidden")
      : t("failed");
    return <>
      <MetricCard title={t("registered")} value="—" detail={detail} href="/student/registrations" actionLabel={t("viewRegistrations")} />
      <MetricCard title={t("expected")} value="—" detail={t("estimateUnavailable")} href="/student/activities" actionLabel={t("browseActivities")} />
    </>;
  }

  const { semesterName, registeredActivities, confirmedActivities, partial } = summary.data;
  const expectedPoints = confirmedActivities * MOCK_POINTS_PER_ACTIVITY;
  const qualifier = partial ? t("partialNote") : "";
  const semester = semesterName ?? t("current");
  return <>
    <MetricCard
      title={t("registered")}
      value={String(registeredActivities)}
      detail={t("registrationDetail", { semester, partial: partial ? t("partial") : "" })}
      href="/student/registrations"
      actionLabel={t("viewRegistrations")}
    />
    <MetricCard
      title={t("expected")}
      value={t("points", { count: expectedPoints })}
      detail={t("estimateDetail", { semester, qualifier })}
      href="/student/activities"
      actionLabel={t("browseActivities")}
    />
  </>;
}
