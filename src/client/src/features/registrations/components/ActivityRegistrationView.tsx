"use client";

import { msg } from "@/i18n/message";
import { useMessages, useLocale } from "next-intl";
import { useTranslations } from "next-intl";
import { STATUS_LABEL as ACTIVITY_STATUS_LABEL } from "@/features/manager-activities/types/manager-activities";
import { useMessage } from "@/i18n/useMessage";
import { useState, type ReactNode } from "react";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { PageHeader } from "@/components/layout/PageHeader";
import { ArrowLeftIcon } from "@/components/icons/NavIcons";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { Tag } from "@/components/ui/Tag";
import { RegisterPanel } from "@/features/registrations/components/RegisterPanel";
import { RegistrationStateBadge } from "@/features/registrations/components/RegistrationBadges";
import { STATUS_LABEL } from "@/features/registrations/config/content";
import { useActivityDetail } from "@/features/registrations/hooks/useActivityDetail";
import { formatDateTime, formatSpan } from "@/features/registrations/mappers/registration.format";
import { registrationService, type RegistrationService } from "@/features/registrations/services/registration.service";
import type { ActivityRegistrationDetail, RegisterResult, RegistrationProblem } from "@/features/registrations/types/registration";
import { useAuth } from "@/hooks/useAuth";
import { getDashboardPath } from "@/libs/navigation";
import { isApiError } from "@/libs/api-client";
import { setActivityFollow } from "@/features/activity-discovery/service";
import { RichTextView } from "@/components/ui/RichTextView";
import { textToDoc } from "@/libs/rich-document";
import { api } from "@/libs/api-client";
import { formatQuarterName } from "@/libs/semester";


const BACK = "/student/activities";
const properCase=(value:string)=>value.toLocaleLowerCase().replace(/(^|\s)\p{L}/gu,letter=>letter.toLocaleUpperCase());

function Facts({ activity }: { activity: ActivityRegistrationDetail }) {
  const locale = useLocale();
  const t = useTranslations("registrations.detail");
  const facts: [string, string][] = [
    [t("opens"), formatDateTime(activity.registrationOpensAt, locale)],
    [t("cancelBefore"), formatDateTime(activity.cancellationDeadline, locale)],
    [t("whoCanJoin"), activity.eligibleFaculties.length ? activity.eligibleFaculties.map((f) => f.name).join(", ") : t("allFaculties")],
    [t("waitingList"), activity.waitlistEnabled ? activity.registrationState === "full" ? t("waitingAvailable") : t("waitingEnabled") : t("notAvailable")],
  ];
  if (activity.semesters?.length) facts.push([t("semesters"), activity.semesters.map(s=>formatQuarterName(s.name)).join(", ")]);
  else if (activity.semester) facts.push([t("semester"), formatQuarterName(activity.semester.name)]);
  if (activity.scoringSemester) facts.push([t("scoringSemester"), formatQuarterName(activity.scoringSemester.name)]);
  if (activity.topic) facts.push([t("topic"), activity.topic]);
  if (activity.eligibleEnrollmentYears) facts.push([t("years"), activity.eligibleEnrollmentYears.length ? activity.eligibleEnrollmentYears.join(", ") : t("allYears")]);
  if (activity.score) facts.push([t("score"), `${activity.score.basePoints} · ${activity.score.criterion}`]);
  if (activity.minAttendedSessions ?? activity.minSessionsRequired) facts.push([t("scoreCredit"), t("attendAtLeast", { count: String(activity.minAttendedSessions ?? activity.minSessionsRequired) })]);
  return (
    <dl className="grid gap-3 sm:grid-cols-2">
      {facts.map(([label, value]) => (
        <div key={label} className="rounded-xl border border-divider bg-background px-4 py-3">
          <dt className="text-xs font-semibold text-text-muted">{label}</dt>
          <dd className="mt-1 text-sm font-semibold leading-relaxed text-heading">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** UC-10 / UC-13 screen: the activity's details, sessions and the registration action. */
export function ActivityRegistrationView({ activityId, service = registrationService, backHref, editHref, unavailableFallback = false }: { activityId: string; service?: RegistrationService; backHref?: string; editHref?: string; unavailableFallback?: boolean }) {
  const locale = useLocale();
  const tm = useMessage();
  const t = useTranslations("registrations.detail");
  const tAccess = useTranslations("registrations.accessMode");
  const tDiscovery = useTranslations("discovery");
  const content = useMessages().registrations.content;
  const COPY = content.detail;
  const state = useActivityDetail(activityId, service);
  const { user } = useAuth();
  const [result, setResult] = useState<RegisterResult | null>(null);
  const [problem, setProblem] = useState<RegistrationProblem | null>(null);
  const [followed,setFollowed]=useState<boolean|null>(null);
  const [followMessage,setFollowMessage]=useState("");
  const [descriptionExpanded,setDescriptionExpanded]=useState(false);
  async function toggleFollow(current:boolean){try{await setActivityFollow(activityId,!current);setFollowed(!current);setFollowMessage(!current?msg("registrations.detail.followed"):msg("registrations.detail.unfollowed"));}catch(error){setFollowMessage(isApiError(error)&&error.status===401?msg("registrations.detail.sessionExpired"):isApiError(error)&&error.status===409?msg("registrations.detail.cannotFollow"):msg("registrations.detail.followFailed"));}}

  const back=backHref??(user?.role==="manager"?"/manager/activities":BACK);
  const header = (title: string, description?: string, badges?: ReactNode) => (
    <div className="mb-8 border-b border-divider pb-7">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Button href={back} variant="activity" size="sm" leftIcon={<ArrowLeftIcon className="size-4" />}>
          {COPY.backLabel}
        </Button>
        {editHref ? <Button href={editHref} variant="activity" size="sm">{tDiscovery("editActivity")}</Button> : null}
      </div>
      {badges ? <div className="mb-3 flex flex-wrap items-center gap-2">{badges}</div> : null}
      <div className="min-w-0 break-words"><PageHeader title={title} description={description} /></div>
    </div>
  );

  if (state.status === "loading" && !state.activity) return <>{header(t("activity"))}<LoadingState variant="section" label={t("loading")} /></>;
  if (state.status === "forbidden") return <ForbiddenView dashboardHref={getDashboardPath(user?.role)} />;
  if (state.status === "not-found") {
    if (unavailableFallback) return <>{header(t("activity"))}<EmptyState title={t("unavailable")} description={t("unavailableDescription")} /></>;
    return (
      <>
        {header(t("activity"))}
        <EmptyState title={COPY.notFoundTitle} description={COPY.notFoundDescription} action={<Button href={BACK} variant="activity">{COPY.backLabel}</Button>} />
      </>
    );
  }
  if (state.status === "error" || !state.activity) {
    return (
      <>
        {header(t("activity"))}
        <ErrorState title={COPY.errorTitle} description={COPY.errorDescription} retryLabel={content.retry} onRetry={state.reload} />
      </>
    );
  }

  const activity = state.activity;
  const isFollowing = Boolean(followed ?? activity.isFollowed);
  const canFollow = activity.activityStatus === "published" && activity.registrationState !== "closed";
  return (
    <>
      {header(activity.title, activity.organization, <>
        <Tag>{properCase(activity.category)}</Tag>
        {activity.activityStatus && activity.activityStatus !== "published" && <Tag>{tm(ACTIVITY_STATUS_LABEL[activity.activityStatus as keyof typeof ACTIVITY_STATUS_LABEL] ?? properCase(activity.activityStatus))}</Tag>}
        <RegistrationStateBadge state={activity.registrationState} />
      </>)}
      {result ? (
        <Alert variant="success" className="mb-4" title={t("resultTitle", { status: tm(STATUS_LABEL[result.registration.status]).toLowerCase() })}>
          {result.registration.status === "waitlisted"
            ? t("waitlistNumber", { number: String(result.registration.queuePosition ?? "?") })
            : t("registeredBody")}
          {result.warnings.length > 0 ? (
            <ul className="mt-1 list-disc pl-5">
              {result.warnings.map((w) => (
                <li key={w.code}>{w.message}</li>
              ))}
            </ul>
          ) : null}
          <div className="mt-3"><Button href="/student/registrations" variant="activity" size="sm">{t("manage")}</Button></div>
        </Alert>
      ) : null}
      {problem ? (
        <Alert variant={problem.code === "WAITLIST_AVAILABLE" ? "warning" : "error"} className="mb-4">
          {tm(problem.message)}
          {problem.details.length > 0 ? (
            <ul className="mt-1 list-disc pl-5">
              {problem.details.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          ) : null}
        </Alert>
      ) : null}
      <SurfaceCard className="mb-7 overflow-hidden border border-divider">
        <dl className="grid sm:grid-cols-2 lg:grid-cols-3">
          <div className="border-b border-divider bg-guide-gradient-from px-5 py-5 sm:border-r lg:border-b-0">
            <dt className="text-xs font-bold text-primary-dark">{t("dateTime")}</dt>
            <dd className="mt-2 text-lg font-bold leading-snug text-heading">{tm(formatSpan(activity.startsAt, activity.endsAt))}</dd>
          </div>
          <div className="border-b border-divider px-5 py-5 lg:border-b-0 lg:border-r">
            <dt className="text-xs font-bold text-text-muted">{t("location")}</dt>
            <dd className="mt-2 text-base font-semibold leading-snug text-heading">{activity.location ?? t("locationTba")}</dd>
          </div>
          <div className="px-5 py-5 sm:col-span-2 lg:col-span-1">
            <dt className="text-xs font-bold text-text-muted">{t("closes")}</dt>
            <dd className="mt-2 text-base font-semibold leading-snug text-heading">{formatDateTime(activity.registrationClosesAt, locale)}</dd>
          </div>
        </dl>
      </SurfaceCard>
      {activity.capacity !== null && <SurfaceCard className="mb-6 border border-divider px-5 py-4"><div className="flex justify-between gap-3 text-sm font-semibold text-heading"><span>{t("places")}</span><span>{activity.confirmedCount} / {activity.capacity}{activity.waitlistEnabled ? ` ${t("waitingCount", { count: String(activity.waitlistCount) })}` : ""}</span></div><progress className="mt-3 h-3 w-full overflow-hidden rounded-full accent-primary" value={activity.confirmedCount} max={Math.max(activity.capacity, 1)} aria-label={t("placesTaken")} /></SurfaceCard>}
      <div className={user?.role === "student" ? "grid items-start gap-7 lg:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]" : "grid gap-7"}>
        <SurfaceCard className="order-2 flex min-w-0 flex-col gap-8 border border-divider p-5 sm:p-8 lg:order-1">
          <section aria-labelledby="about-heading">
            <h2 id="about-heading" className="text-lg font-bold text-heading">{t("about")}</h2>
            <div className={descriptionExpanded ? "mt-4 leading-7 tracking-normal" : "mt-4 max-h-36 overflow-hidden leading-7 tracking-normal"}><RichTextView doc={activity.descriptionDoc ?? textToDoc(activity.description ?? t("moreSoon"))} loadImage={(id)=>api.blob(`/activities/${encodeURIComponent(activityId)}/attachments/${encodeURIComponent(id)}`)} /></div>
            {(activity.description?.length ?? 0) > 230 || (activity.descriptionDoc?.content.length ?? 0) > 2 || activity.descriptionDoc?.content.some(node=>node.type==='image') ? <button type="button" className="mt-2 font-semibold text-primary underline underline-offset-2" onClick={()=>setDescriptionExpanded(x=>!x)} aria-expanded={descriptionExpanded}>{descriptionExpanded ? t("showLess") : t("showMore")}</button> : null}
            {activity.eligibilityNotes ? <p className="mt-3 text-sm leading-6 text-text-muted">{activity.eligibilityNotes}</p> : null}
          </section>
          <details className="border-t border-divider pt-6"><summary className="cursor-pointer text-lg font-bold text-heading">{t("extra")}</summary><div className="mt-4"><Facts activity={activity} /></div></details>
          <section aria-labelledby="sessions-heading">
            <h2 id="sessions-heading" className="mb-4 border-t border-divider pt-6 text-lg font-bold text-heading">
              {activity.sessions.length === 1 ? t("session") : t("sessionsCount", { count: String(activity.sessions.length) })}
            </h2>
            {activity.sessions.length === 0 ? (
              <p className="text-sm text-text-muted">{t("noSchedule")}</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {activity.sessions.map((s) => (
                  <li key={s.id} className="rounded-xl border border-divider bg-background px-4 py-4 text-sm">
                    <span className="block text-base font-bold text-heading">{tm(formatSpan(s.startsAt, s.endsAt))}</span>
                    <span className="mt-1 block leading-6 text-text-muted">
                      {s.location??(s.accessMode==="online"?t("online"):t("locationTba"))} · {tAccess(s.accessMode??"offline")}
                      {s.capacity !== null ? ` · ${s.confirmedCount}/${s.capacity}${s.isFull ? ` ${t("full")}` : ""}` : ""}
                    </span>
                    {s.accessLink&&<a className="mt-1 block text-primary underline" href={s.accessLink} target="_blank" rel="noopener noreferrer">{t("join")}</a>}
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section aria-labelledby="announcements-heading" className="border-t border-divider pt-6"><h2 id="announcements-heading" className="mb-4 text-lg font-bold text-heading">{t("announcements")}</h2>{activity.announcements?.length?<ul className="space-y-3">{activity.announcements.map(a=><li key={a.id} className="rounded-xl border border-divider bg-background p-4"><h3 className="font-semibold text-heading">{a.title}</h3><p className="mt-1 text-sm text-text-muted">{formatDateTime(a.publishedAt, locale)}</p><p className="mt-2 whitespace-pre-line text-sm leading-6 text-text">{a.body}</p></li>)}</ul>:<p className="text-sm text-text-muted">{t("noAnnouncements")}</p>}</section>
        </SurfaceCard>
        {user?.role==="student"&&<SurfaceCard className="order-1 h-fit border border-divider p-5 sm:p-6 lg:order-2 lg:sticky lg:top-6">
          {activity.activityStatus !== "cancelled" && <RegisterPanel
            key={`${activity.id}-${activity.myRegistration?.id ?? "none"}-${activity.registrationState}`}
            activity={activity}
            service={service}
            followAction={<Button variant={isFollowing ? "activitySelected" : "activity"} className="w-full" aria-pressed={isFollowing} onClick={()=>void toggleFollow(isFollowing)} disabled={!isFollowing && !canFollow}>{isFollowing ? t("following") : t("follow")}</Button>}
            onChanged={(next) => {
              if (next) setResult(next);
              state.reload();
            }}
            onProblem={(next) => {
              setProblem(next);
              if (next) setResult(null);
            }}
          />}
          <div className={activity.activityStatus === "cancelled" ? "" : "mt-4"}>
            {activity.activityStatus === "cancelled" && <Button variant={isFollowing ? "activitySelected" : "activity"} className="w-full" aria-pressed={isFollowing} onClick={()=>void toggleFollow(isFollowing)} disabled={!isFollowing && !canFollow}>{isFollowing ? t("following") : t("followClosed")}</Button>}
            <p role="status" aria-live="polite" className="mt-2 text-sm text-text-muted">{tm(followMessage)}</p>
          </div>
        </SurfaceCard>}
      </div>
    </>
  );
}
