"use client";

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
import { REGISTRATION_CONTENT, STATUS_LABEL } from "@/features/registrations/config/content";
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

const COPY = REGISTRATION_CONTENT.detail;
const BACK = "/student/activities";
const properCase=(value:string)=>value.toLocaleLowerCase().replace(/(^|\s)\p{L}/gu,letter=>letter.toLocaleUpperCase());

function Facts({ activity }: { activity: ActivityRegistrationDetail }) {
  const facts: [string, string][] = [
    ["Registration opens", formatDateTime(activity.registrationOpensAt)],
    ["Cancel before", formatDateTime(activity.cancellationDeadline)],
    ["Who can join", activity.eligibleFaculties.length ? activity.eligibleFaculties.map((f) => f.name).join(", ") : "All faculties"],
    ["Waiting list", activity.waitlistEnabled ? activity.registrationState === "full" ? "Available to eligible students" : "Enabled when full" : "Not available"],
  ];
  if (activity.semesters?.length) facts.push(["Semesters", activity.semesters.map(s=>formatQuarterName(s.name)).join(", ")]);
  else if (activity.semester) facts.push(["Semester", formatQuarterName(activity.semester.name)]);
  if (activity.scoringSemester) facts.push(["Scoring semester", formatQuarterName(activity.scoringSemester.name)]);
  if (activity.topic) facts.push(["Topic", activity.topic]);
  if (activity.eligibleEnrollmentYears) facts.push(["Eligible enrollment years", activity.eligibleEnrollmentYears.length ? activity.eligibleEnrollmentYears.join(", ") : "All years"]);
  if (activity.score) facts.push(["Score", `${activity.score.basePoints} · ${activity.score.criterion}`]);
  if (activity.minAttendedSessions ?? activity.minSessionsRequired) facts.push(["Score credit", `Attend at least ${activity.minAttendedSessions ?? activity.minSessionsRequired} sessions`]);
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
export function ActivityRegistrationView({ activityId, service = registrationService, backHref, unavailableFallback = false }: { activityId: string; service?: RegistrationService; backHref?: string; unavailableFallback?: boolean }) {
  const state = useActivityDetail(activityId, service);
  const { user } = useAuth();
  const [result, setResult] = useState<RegisterResult | null>(null);
  const [problem, setProblem] = useState<RegistrationProblem | null>(null);
  const [followed,setFollowed]=useState<boolean|null>(null);
  const [followMessage,setFollowMessage]=useState("");
  const [descriptionExpanded,setDescriptionExpanded]=useState(false);
  async function toggleFollow(current:boolean){try{await setActivityFollow(activityId,!current);setFollowed(!current);setFollowMessage(!current?"Activity followed.":"Removed from followed activities.");}catch(error){setFollowMessage(isApiError(error)&&error.status===401?"Your session has expired. Please sign in again.":isApiError(error)&&error.status===409?"This activity can no longer be followed.":"Could not update your followed activities. Please try again.");}}

  const back=backHref??(user?.role==="manager"?"/manager/activities":BACK);
  const header = (title: string, description?: string, badges?: ReactNode) => (
    <div className="mb-8 border-b border-divider pb-7">
      <Button href={back} variant="activity" size="sm" leftIcon={<ArrowLeftIcon className="size-4" />} className="mb-6">
        {COPY.backLabel}
      </Button>
      {badges ? <div className="mb-3 flex flex-wrap items-center gap-2">{badges}</div> : null}
      <div className="min-w-0 break-words"><PageHeader title={title} description={description} /></div>
    </div>
  );

  if (state.status === "loading" && !state.activity) return <>{header("Activity")}<LoadingState variant="section" label="Loading activity…" /></>;
  if (state.status === "forbidden") return <ForbiddenView dashboardHref={getDashboardPath(user?.role)} />;
  if (state.status === "not-found") {
    if (unavailableFallback) return <>{header("Activity")}<EmptyState title="Activity information is unavailable." description="This activity may have been removed or is not yet published." /></>;
    return (
      <>
        {header("Activity")}
        <EmptyState title={COPY.notFoundTitle} description={COPY.notFoundDescription} action={<Button href={BACK} variant="activity">{COPY.backLabel}</Button>} />
      </>
    );
  }
  if (state.status === "error" || !state.activity) {
    return (
      <>
        {header("Activity")}
        <ErrorState title={COPY.errorTitle} description={COPY.errorDescription} retryLabel={REGISTRATION_CONTENT.retry} onRetry={state.reload} />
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
        {activity.activityStatus && activity.activityStatus !== "published" && <Tag>{properCase(activity.activityStatus)}</Tag>}
        <RegistrationStateBadge state={activity.registrationState} />
      </>)}
      {result ? (
        <Alert variant="success" className="mb-4" title={`Registration ${STATUS_LABEL[result.registration.status].toLowerCase()}`}>
          {result.registration.status === "waitlisted"
            ? `You are number ${result.registration.queuePosition ?? "?"} on the waiting list.`
            : "You are registered. You can see it in My Registrations."}
          {result.warnings.length > 0 ? (
            <ul className="mt-1 list-disc pl-5">
              {result.warnings.map((w) => (
                <li key={w.code}>{w.message}</li>
              ))}
            </ul>
          ) : null}
          <div className="mt-3"><Button href="/student/registrations" variant="activity" size="sm">Manage in My Registrations</Button></div>
        </Alert>
      ) : null}
      {problem ? (
        <Alert variant={problem.code === "WAITLIST_AVAILABLE" ? "warning" : "error"} className="mb-4">
          {problem.message}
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
            <dt className="text-xs font-bold text-primary-dark">Date and Time</dt>
            <dd className="mt-2 text-lg font-bold leading-snug text-heading">{formatSpan(activity.startsAt, activity.endsAt)}</dd>
          </div>
          <div className="border-b border-divider px-5 py-5 lg:border-b-0 lg:border-r">
            <dt className="text-xs font-bold text-text-muted">Location</dt>
            <dd className="mt-2 text-base font-semibold leading-snug text-heading">{activity.location ?? "Location to be announced"}</dd>
          </div>
          <div className="px-5 py-5 sm:col-span-2 lg:col-span-1">
            <dt className="text-xs font-bold text-text-muted">Registration Closes</dt>
            <dd className="mt-2 text-base font-semibold leading-snug text-heading">{formatDateTime(activity.registrationClosesAt)}</dd>
          </div>
        </dl>
      </SurfaceCard>
      {activity.capacity !== null && <SurfaceCard className="mb-6 border border-divider px-5 py-4"><div className="flex justify-between gap-3 text-sm font-semibold text-heading"><span>Places</span><span>{activity.confirmedCount} / {activity.capacity}{activity.waitlistEnabled ? ` · ${activity.waitlistCount} waiting` : ""}</span></div><progress className="mt-3 h-3 w-full overflow-hidden rounded-full accent-primary" value={activity.confirmedCount} max={Math.max(activity.capacity, 1)} aria-label="Places taken" /></SurfaceCard>}
      <div className={user?.role === "student" ? "grid items-start gap-7 lg:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]" : "grid gap-7"}>
        <SurfaceCard className="order-2 flex min-w-0 flex-col gap-8 border border-divider p-5 sm:p-8 lg:order-1">
          <section aria-labelledby="about-heading">
            <h2 id="about-heading" className="text-lg font-bold text-heading">About This Activity</h2>
            <div className={descriptionExpanded ? "mt-4 leading-7 tracking-normal" : "mt-4 max-h-36 overflow-hidden leading-7 tracking-normal"}><RichTextView doc={activity.descriptionDoc ?? textToDoc(activity.description ?? "More information will be announced soon.")} loadImage={(id)=>api.blob(`/activities/${encodeURIComponent(activityId)}/attachments/${encodeURIComponent(id)}`)} /></div>
            {(activity.description?.length ?? 0) > 230 || (activity.descriptionDoc?.content.length ?? 0) > 2 || activity.descriptionDoc?.content.some(node=>node.type==='image') ? <button type="button" className="mt-2 font-semibold text-primary underline underline-offset-2" onClick={()=>setDescriptionExpanded(x=>!x)} aria-expanded={descriptionExpanded}>{descriptionExpanded ? "Show less" : "... Show more"}</button> : null}
            {activity.eligibilityNotes ? <p className="mt-3 text-sm leading-6 text-text-muted">{activity.eligibilityNotes}</p> : null}
          </section>
          <details className="border-t border-divider pt-6"><summary className="cursor-pointer text-lg font-bold text-heading">Extra Information</summary><div className="mt-4"><Facts activity={activity} /></div></details>
          <section aria-labelledby="sessions-heading">
            <h2 id="sessions-heading" className="mb-4 border-t border-divider pt-6 text-lg font-bold text-heading">
              {activity.sessions.length === 1 ? "Session" : `Sessions (${activity.sessions.length})`}
            </h2>
            {activity.sessions.length === 0 ? (
              <p className="text-sm text-text-muted">The schedule has not been announced yet.</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {activity.sessions.map((s) => (
                  <li key={s.id} className="rounded-xl border border-divider bg-background px-4 py-4 text-sm">
                    <span className="block text-base font-bold text-heading">{formatSpan(s.startsAt, s.endsAt)}</span>
                    <span className="mt-1 block leading-6 text-text-muted">
                      {s.location??(s.accessMode==="online"?"Online":"Location to be announced")} · {s.accessMode??"offline"}
                      {s.capacity !== null ? ` · ${s.confirmedCount}/${s.capacity}${s.isFull ? " (full)" : ""}` : ""}
                    </span>
                    {s.accessLink&&<a className="mt-1 block text-primary underline" href={s.accessLink} target="_blank" rel="noopener noreferrer">Join online session</a>}
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section aria-labelledby="announcements-heading" className="border-t border-divider pt-6"><h2 id="announcements-heading" className="mb-4 text-lg font-bold text-heading">Announcements</h2>{activity.announcements?.length?<ul className="space-y-3">{activity.announcements.map(a=><li key={a.id} className="rounded-xl border border-divider bg-background p-4"><h3 className="font-semibold text-heading">{a.title}</h3><p className="mt-1 text-sm text-text-muted">{formatDateTime(a.publishedAt)}</p><p className="mt-2 whitespace-pre-line text-sm leading-6 text-text">{a.body}</p></li>)}</ul>:<p className="text-sm text-text-muted">No announcements yet.</p>}</section>
        </SurfaceCard>
        {user?.role==="student"&&<SurfaceCard className="order-1 h-fit border border-divider p-5 sm:p-6 lg:order-2 lg:sticky lg:top-6">
          {activity.activityStatus !== "cancelled" && <RegisterPanel
            key={`${activity.id}-${activity.myRegistration?.id ?? "none"}-${activity.registrationState}`}
            activity={activity}
            service={service}
            followAction={<Button variant={isFollowing ? "activitySelected" : "activity"} className="w-full" aria-pressed={isFollowing} onClick={()=>void toggleFollow(isFollowing)} disabled={!isFollowing && !canFollow}>{isFollowing ? "Following" : "Follow activity"}</Button>}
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
            {activity.activityStatus === "cancelled" && <Button variant={isFollowing ? "activitySelected" : "activity"} className="w-full" aria-pressed={isFollowing} onClick={()=>void toggleFollow(isFollowing)} disabled={!isFollowing && !canFollow}>{isFollowing ? "Following" : "Follow closed"}</Button>}
            <p role="status" aria-live="polite" className="mt-2 text-sm text-text-muted">{followMessage}</p>
          </div>
        </SurfaceCard>}
      </div>
    </>
  );
}
