"use client";

import type { ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/Button";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { registrationService } from "@/features/registrations/services/registration.service";
import type { ActivityRegistrationDetail } from "@/features/registrations/types/registration";
import { policyDisplay } from "@/features/participation-shared/policy-display";
import { trainingScoresApi } from "@/features/student-training-scores/training-scores-api";
import { policyScoreMessages } from "@/features/student-training-scores/messages";

type SemesterSummary = {
  semesterName: string | null;
  registeredActivities: number;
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
    return { semesterName: null, registeredActivities: 0, partial: false };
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
    return { semesterName: null, registeredActivities: 0, partial: results.some((result) => result.status === "rejected") };
  }

  const inCurrentSemester = details.filter(({ activity }) =>
    semestersOf(activity).some((semester) => semester.id === activeSemester.id),
  );
  return {
    semesterName: activeSemester.name,
    registeredActivities: inCurrentSemester.length,
    partial: results.some((result) => result.status === "rejected"),
  };
}

function MetricCard({ title, value, detail, href, actionLabel }: { title: string; value: string; detail: ReactNode; href: string; actionLabel: string }) {
  return (
    <article className="flex min-h-32 flex-col justify-between gap-3 rounded-card border border-divider bg-surface p-4 shadow-card">
      <div>
        <h3 className="text-sm font-semibold text-heading">{title}</h3>
        <p className="mt-2 text-2xl font-bold tabular-nums text-primary">{value}</p>
        <p className="mt-1 text-xs leading-relaxed text-text-muted sm:text-[0.8125rem]">{detail}</p>
      </div>
      <div className="border-t border-divider pt-2.5">
        <Button href={href} variant="outline" size="sm">{actionLabel}</Button>
      </div>
    </article>
  );
}

/** Show registration counts alongside the same policy score used by UC-24. */
export function StudentSemesterSummary() {
  const locale = useLocale();
  const t = useTranslations("dashboard.semester");
  const summary = useAsyncResource(loadSemesterSummary, ["student-current-semester-summary"]);
  const score = useAsyncResource(trainingScoresApi.currentPolicySummary, []);
  const scoreCopy = policyScoreMessages[locale === "vi" ? "vi" : "en"];
  const provisional = score.data?.resultStage === "final" ? null : score.data?.provisionalTotal;
  const total = provisional ?? (score.data?.classificationStatus === "requires_review" ? null : score.data?.total) ?? null;
  const maximum = score.data?.maximum;
  const stage = score.data?.resultStage;
  const detail = score.status === "loading" ? scoreCopy.loadingCurrent
    : stage === "final" ? <>{scoreCopy.final}
      {score.data?.confirmedZero && <> · <span>{scoreCopy.effects.confirmed_zero}</span></>}</>
    : provisional != null ? <>{scoreCopy.provisional}
      {stage && stage !== "live" && <> · {scoreCopy[stage]}</>}</>
    : total !== null && stage ? <>
      <span>{scoreCopy.liveScore}</span>
      {stage !== "live" && <> · <span>{scoreCopy[stage]}</span></>}
      {score.data?.confirmedZero && <> · <span>{scoreCopy.effects.confirmed_zero}</span></>}
    </>
    : score.data?.confirmedZero ? scoreCopy.effects.confirmed_zero
    : score.data?.classificationStatus === "requires_review" ? scoreCopy.classificationStates.requires_review
    : scoreCopy.states[score.data?.status ?? "unavailable"];
  const value = total === null ? "—" : String(total) + (maximum == null ? "" : ` / ${maximum}`);
  const scores = <MetricCard title={scoreCopy.dashboardTitle} value={value} detail={<>{detail}{score.data?.classification && <> · {policyDisplay(locale === "vi" ? "vi" : "en", score.data.classificationDisplay, "label",
      (scoreCopy.grades as Record<string,string>)[score.data.classification] ?? score.data.classification)}</>}</>}
    href="/student/training-scores" actionLabel={scoreCopy.dashboardAction} />;
  if (summary.status === "loading") {
    return <>
      <MetricCard title={t("registered")} value="…" detail={t("loadingRegistrations")} href="/student/registrations" actionLabel={t("viewRegistrations")} />
      {scores}
    </>;
  }
  if (summary.status !== "success" || !summary.data) {
    const detail = summary.status === "forbidden"
      ? t("forbidden")
      : t("failed");
    return <>
      <MetricCard title={t("registered")} value="—" detail={detail} href="/student/registrations" actionLabel={t("viewRegistrations")} />
      {scores}
    </>;
  }

  const { semesterName, registeredActivities, partial } = summary.data;
  const semester = semesterName ?? t("current");
  return <>
    <MetricCard
      title={t("registered")}
      value={String(registeredActivities)}
      detail={t("registrationDetail", { semester, partial: partial ? t("partial") : "" })}
      href="/student/registrations"
      actionLabel={t("viewRegistrations")}
    />
    {scores}
  </>;
}
