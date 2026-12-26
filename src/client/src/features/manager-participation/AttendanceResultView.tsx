"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { GridIcon, ListIcon } from "../activity-discovery/components/Icons";
import { cn } from "@/libs/cn";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormField } from "@/components/ui/FormField";
import { Select } from "@/components/ui/Select";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { TextInput } from "@/components/ui/TextInput";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { participationInstant } from "../participation-shared/locale";
import { AttendanceHistory } from "./AttendanceHistory";
import { NonActivityTrainingScoresView } from "../non-activity-scores/NonActivityTrainingScoresView";
import { AttendanceParticipationResults } from "./AttendanceParticipationResults";
import { attendanceApi, type AttendanceFilters } from "./attendance-api";
import { attendanceB2 } from "./attendance-b2-messages";
import { attendanceHref, readAttendanceQuery, type AttendanceNavigation } from "./attendance-navigation";
import { AttendanceFacts, AttendanceResource, AttendanceStatus, attendanceLink } from "./AttendanceScreen";
import { ParticipationPager } from "./ParticipationPager";

const resultStates = ["incomplete_attendance", "pending_verification", "verified", "pending_reconfirmation"] as const;

function ActivityFilters({ navigation, onApply }: { navigation: AttendanceNavigation; onApply: (filters: AttendanceFilters) => void }) {
  const m = attendanceB2[navigation.locale];
  const [draft, setDraft] = useState(navigation.filters);
  const set = <K extends keyof AttendanceFilters>(key: K, value: AttendanceFilters[K]) =>
    setDraft(current => ({ ...current, [key]: value }));
  return <form className="space-y-4 rounded-card border border-border bg-surface p-5 sm:p-6"
    onSubmit={event => { event.preventDefault(); onApply({ ...draft, q: draft.q?.trim(), categoryId: draft.categoryId?.trim(), page: 1 }); }}>
    <div className="flex flex-wrap items-end gap-3">
      <div className="min-w-56 flex-1">
        <FormField label={m.search} hideRequirementBadge><TextInput value={draft.q ?? ""} maxLength={150}
          onChange={event => set("q", event.currentTarget.value)} /></FormField>
      </div>
      <Button type="submit" variant="activity" className="!rounded-md">{m.apply}</Button>
      <Button type="button" variant="ghost" className="!rounded-md" onClick={() => { setDraft({}); onApply({ page: 1 }); }}>{m.clear}</Button>
    </div>
    <div className="grid gap-3 sm:grid-cols-3">
      <FormField label={m.category} hideRequirementBadge><TextInput value={draft.categoryId ?? ""} maxLength={64}
        onChange={event => set("categoryId", event.currentTarget.value)} /></FormField>
      <FormField label={m.results} hideRequirementBadge><Select value={draft.resultState ?? ""}
        options={[{ value: "", label: m.allResults }, ...resultStates.map(value => ({ value, label: m[value] }))]}
        onChange={event => set("resultState", resultStates.find(value => value === event.currentTarget.value))} /></FormField>
      <FormField label={m.deadline} hideRequirementBadge><Select value={draft.initialOverdue ? "true" : ""}
        options={[{ value: "", label: m.allDeadlines }, { value: "true", label: m.overdueOnly }]}
        onChange={event => set("initialOverdue", event.currentTarget.value === "true" ? true : undefined)} /></FormField>
    </div>
  </form>;
}

export function AttendanceResultView({ navigation = readAttendanceQuery({}) }: { navigation?: AttendanceNavigation }) {
  const { filters, view, locale } = navigation;
  const m = attendanceB2[locale];
  const router = useRouter();
  const resource = useAsyncResource(() => attendanceApi.queue(filters), [filters]);
  const move = (context: AttendanceNavigation) => router.push(attendanceHref(context), { scroll: false });
  const queue = resource.data;
  return <main lang={locale} className="space-y-6 p-4 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-semibold text-heading">{m.title}</h1>
</div>
    <ActivityFilters key={JSON.stringify(filters)} navigation={navigation} onApply={next => move({ ...navigation, filters: next })} />
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-xl font-semibold text-heading">{m.completedActivities}</h2>
      <div role="group" aria-label={m.view} className="flex gap-0.5 rounded-[14px] border border-divider bg-surface p-1">
        {(["grid", "list"] as const).map(mode => {
          const ViewIcon = mode === "grid" ? GridIcon : ListIcon;
          const label = mode === "grid" ? m.grid : m.list;
          return <button key={mode} type="button" aria-pressed={view === mode} aria-label={label} title={label}
            onClick={() => move({ ...navigation, view: mode })}
            className={cn("inline-flex size-10 items-center justify-center rounded-[10px] focus-visible:outline-2 focus-visible:outline-focus-ring", view === mode ? "bg-primary text-on-primary" : "text-text-muted hover:bg-surface-muted")}>
            <ViewIcon className="size-4.5" />
          </button>;
        })}
      </div>
    </div>
    <AttendanceResource resource={resource} copy={m}>
      {queue && <>
        {queue.items.length === 0 ? <EmptyState title={m.noActivities} /> :
          <ul aria-label={m.completedActivities} data-view={view}
            className={view === "grid" ? "grid gap-4 md:grid-cols-2 xl:grid-cols-3" : "space-y-4"}>
            {queue.items.map(activity => <li key={activity.activityId}>
              <SurfaceCard className={view === "grid" ? "flex h-full flex-col gap-4 p-5" : "grid gap-4 p-5 lg:grid-cols-2"}>
                <div className="space-y-2">
                  <h3 className="break-words text-lg font-semibold text-heading"><Link className={attendanceLink}
                    href={attendanceHref(navigation, activity.activityId)}>{activity.title}</Link></h3>
                  {activity.organizationName && <p className="text-sm text-text-muted">{activity.organizationName}</p>}
                  <AttendanceStatus activity={activity} copy={m} />
                </div>
                <AttendanceFacts activity={activity} locale={locale} />
              </SurfaceCard>
            </li>)}
          </ul>}
        <ParticipationPager locale={locale} page={queue.pagination.page} totalPages={queue.pagination.totalPages}
          onChange={page => move({ ...navigation, filters: { ...filters, page } })} />
      </>}
    </AttendanceResource>
  </main>;
}

export function AttendanceActivityView({ activityId, navigation }: { activityId: string; navigation: AttendanceNavigation }) {
  const { locale } = navigation;
  const m = attendanceB2[locale];
  const resource = useAsyncResource(() => attendanceApi.activity(activityId), [activityId]);
  const [confirmation, setConfirmation] = useState<{ activityId: string; version: number } | null>(null);
  const detail = resource.data;
  const [tab, setTab] = useState<"attendance" | "additional">("attendance");
  const tabLabels = locale === "vi" ? ["Điểm danh", "Điểm cộng thêm"] : ["Attendance", "Additional points"];
  return <main lang={locale} className="space-y-6 p-4 sm:p-6">
    <div className="flex flex-wrap justify-between gap-3"><Link className={attendanceLink} href={attendanceHref(navigation)}>{m.queueBack}</Link>
</div>
    <h1 className="text-2xl font-semibold text-heading">{detail?.activity.title ?? m.title}</h1>
    {confirmation?.activityId === activityId && <Alert variant="success">{m.confirmedVersion} {confirmation.version}</Alert>}
    <AttendanceResource resource={resource} copy={m}>
      {detail && <>
        <SurfaceCard className="space-y-4 p-5">
          {detail.activity.organizationName && <p className="text-sm text-text-muted">{detail.activity.organizationName}</p>}
          <AttendanceStatus activity={detail.activity} copy={m} />
          <AttendanceFacts activity={detail.activity} locale={locale} />
          {detail.blockers.includes("COMPLETION_UNAVAILABLE") && <p className="text-sm text-text-muted">{m.completionEvidence}</p>}
          {detail.blockers.includes("DATA_INTEGRITY_VIOLATION") && <p className="text-sm text-text-muted">{m.integrity}</p>}
        </SurfaceCard>
        <div role="group" aria-label={m.results} className="flex w-fit max-w-full flex-wrap gap-1 rounded-xl border border-divider bg-surface p-1 shadow-sm">
          {(["attendance", "additional"] as const).map((key, index) => <button key={key} type="button" aria-pressed={tab === key}
            className={`min-h-11 rounded-md px-5 py-2.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-focus-ring ${tab === key ? "bg-primary text-on-primary shadow-sm" : "text-text-muted hover:bg-surface-muted hover:text-primary"}`}
            onClick={() => setTab(key)}>{tabLabels[index]}</button>)}
        </div>
        <div hidden={tab !== "attendance"} className="space-y-8">
        <section aria-label={m.sessions} className="space-y-4 rounded-xl border border-divider bg-surface p-5 sm:p-6">
          <div className="border-b border-divider pb-4">
            <h2 className="text-xl font-semibold text-heading">{locale === "vi" ? "Điểm danh theo buổi" : "Session attendance"}</h2>
          </div>
          {detail.sessions.length === 0 ? <EmptyState title={m.noSessions} /> :
            <ul className="space-y-4">{detail.sessions.map(session => <li key={session.sessionId}>
              <SurfaceCard className="space-y-4 !rounded-lg border border-divider bg-surface-muted/30 p-4 shadow-none">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-lg font-semibold text-heading">{m.session} {session.sessionId}</h3>
                  <Badge tone={session.listState === "missing" ? "neutral" : "success"}>{m[session.listState]}</Badge>
                </div>
                <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-5">
                  <div><dt className="text-text-muted">{m.start}</dt><dd>{participationInstant(session.startsAt, locale)}</dd></div>
                  <div><dt className="text-text-muted">{m.end}</dt><dd>{participationInstant(session.endsAt, locale)}</dd></div>
                  {session.location && <div><dt className="text-text-muted">{m.location}</dt><dd>{session.location}</dd></div>}
                  <div><dt className="text-text-muted">{m.registered}</dt><dd>{session.registeredCount ?? m.unavailable}</dd></div>
                  {session.attendedCount !== null && <div><dt className="text-text-muted">{m.attendees}</dt><dd>{session.attendedCount}</dd></div>}
                </dl>
                {!session.registrationEvidenceAvailable && <p className="text-sm text-text-muted">{m.registrationEvidence}</p>}
                <Link className="inline-flex min-h-10 items-center rounded-md border border-primary px-3 py-2 text-sm font-semibold text-primary hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-focus-ring" href={attendanceHref(navigation, activityId, session.sessionId)}
                  aria-label={`${session.listState === "missing" ? m.create : m.manage} · ${m.session} ${session.sessionId}`}>
                  {session.listState === "missing" ? m.create : m.manage}
                </Link>
              </SurfaceCard>
            </li>)}</ul>}
          <AttendanceHistory key={`history:${activityId}`} activityId={activityId} locale={locale} />
        </section>
        <AttendanceParticipationResults key={`proposal:${activityId}`} activityId={activityId} locale={locale}
          latestVersion={detail.activity.latestVersion}
          onConfirmed={receipt => { setConfirmation({ activityId, version: receipt.summary.version }); resource.retry(); }} />
        </div>
        <div hidden={tab !== "additional"} className="space-y-4">
          {detail.activity.latestVersion ? <NonActivityTrainingScoresView key={activityId} activityId={activityId} language={locale} /> :
            <Alert variant="info">{locale === "vi" ? "Xác nhận danh sách tham gia trước khi ghi nhận điểm cộng thêm." : "Confirm the participation list before recording additional points."}</Alert>}
        </div>
      </>}
    </AttendanceResource>
  </main>;
}
