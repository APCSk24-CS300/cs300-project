"use client";

import { useState } from "react";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { PageHeader } from "@/components/layout/PageHeader";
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

const COPY = REGISTRATION_CONTENT.detail;
const BACK = "/student/activities";

function Facts({ activity }: { activity: ActivityRegistrationDetail }) {
  const facts: [string, string][] = [
    ["Organizer", activity.organization],
    ["Places", activity.capacity === null ? "Unlimited capacity" : `${activity.confirmedCount} of ${activity.capacity} taken${activity.waitlistEnabled ? ` · ${activity.waitlistCount} waiting` : ""}`],
    ["Registration", `${formatDateTime(activity.registrationOpensAt)} – ${formatDateTime(activity.registrationClosesAt)}`],
    ["Cancel before", formatDateTime(activity.cancellationDeadline)],
    ["Who can join", activity.eligibleFaculties.length ? activity.eligibleFaculties.map((f) => f.name).join(", ") : "All faculties"],
    ["Waiting list", activity.waitlistEnabled ? activity.registrationState === "full" ? "Available to eligible students" : "Enabled when full" : "Not available"],
  ];
  if (activity.semesters?.length) facts.push(["Semesters", activity.semesters.map(s=>s.name).join(", ")]);
  else if (activity.semester) facts.push(["Semester", activity.semester.name]);
  if (activity.scoringSemester) facts.push(["Scoring semester", activity.scoringSemester.name]);
  if (activity.topic) facts.push(["Topic", activity.topic]);
  if (activity.eligibleEnrollmentYears) facts.push(["Eligible enrollment years", activity.eligibleEnrollmentYears.length ? activity.eligibleEnrollmentYears.join(", ") : "All years"]);
  if (activity.score) facts.push(["Score", `${activity.score.basePoints} · ${activity.score.criterion}`]);
  if (activity.minAttendedSessions ?? activity.minSessionsRequired) facts.push(["Score credit", `Attend at least ${activity.minAttendedSessions ?? activity.minSessionsRequired} sessions`]);
  return (
    <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt className="text-text-muted">{label}</dt>
          <dd className="font-medium text-heading">{value}</dd>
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
  async function toggleFollow(current:boolean){try{await setActivityFollow(activityId,!current);setFollowed(!current);setFollowMessage(!current?"Activity followed.":"Removed from followed activities.");}catch(error){setFollowMessage(isApiError(error)&&error.status===401?"Your session has expired. Please sign in again.":isApiError(error)&&error.status===409?"This activity can no longer be followed.":"Could not update your followed activities. Please try again.");}}

  const back=backHref??(user?.role==="manager"?"/manager/activities":BACK);
  const header = (title: string) => <PageHeader title={title} backHref={back} backLabel={COPY.backLabel} />;

  if (state.status === "loading" && !state.activity) return <>{header("Activity")}<LoadingState variant="section" label="Loading activity…" /></>;
  if (state.status === "forbidden") return <ForbiddenView dashboardHref={getDashboardPath(user?.role)} />;
  if (state.status === "not-found") {
    if (unavailableFallback) return <main className="min-h-screen bg-background px-6 py-10"><p className="text-sm text-text-muted">Activity information is unavailable.</p></main>;
    return (
      <>
        {header("Activity")}
        <EmptyState title={COPY.notFoundTitle} description={COPY.notFoundDescription} action={<Button href={BACK}>{COPY.backLabel}</Button>} />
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
  return (
    <>
      {header(activity.title)}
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
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <SurfaceCard className="flex flex-col gap-5 p-6">
          <div className="flex flex-wrap items-center gap-2">
            <Tag>{activity.category}</Tag>
            {activity.activityStatus&&<Tag>{activity.activityStatus}</Tag>}
            <RegistrationStateBadge state={activity.registrationState} />
          </div>
          {activity.description ? <p className="text-[15px] leading-relaxed text-text">{activity.description}</p> : null}
          {activity.eligibilityNotes ? <p className="text-sm text-text-muted">{activity.eligibilityNotes}</p> : null}
          <Facts activity={activity} />
          {user?.role==="student"&&<div><Button variant={(followed??activity.isFollowed)?"secondary":"white"} aria-pressed={Boolean(followed??activity.isFollowed)} title={(followed??activity.isFollowed)?"Click to unfollow":""} onClick={()=>void toggleFollow(Boolean(followed??activity.isFollowed))} disabled={activity.activityStatus==="cancelled"?!Boolean(followed??activity.isFollowed):activity.activityStatus!=="published"&&!Boolean(followed??activity.isFollowed)||activity.registrationState==="closed"&&!Boolean(followed??activity.isFollowed)}>{(followed??activity.isFollowed)?"Following":activity.activityStatus!=="published"||activity.registrationState==="closed"?"Follow closed":"Follow activity"}</Button><p role="status" aria-live="polite" className="mt-2 text-sm">{followMessage}</p></div>}
          <section aria-labelledby="sessions-heading">
            <h2 id="sessions-heading" className="mb-2 text-base font-semibold text-heading">
              {activity.sessions.length === 1 ? "Session" : `Sessions (${activity.sessions.length})`}
            </h2>
            {activity.sessions.length === 0 ? (
              <p className="text-sm text-text-muted">The schedule has not been announced yet.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {activity.sessions.map((s) => (
                  <li key={s.id} className="rounded-xl border border-divider px-4 py-3 text-sm">
                    <span className="block font-medium text-heading">{formatSpan(s.startsAt, s.endsAt)}</span>
                    <span className="block text-text-muted">
                      {s.location??(s.accessMode==="online"?"Online":"Location to be announced")} · {s.accessMode??"offline"}
                      {s.capacity !== null ? ` · ${s.confirmedCount}/${s.capacity}${s.isFull ? " (full)" : ""}` : ""}
                    </span>
                    {s.accessLink&&<a className="mt-1 block text-primary underline" href={s.accessLink} target="_blank" rel="noopener noreferrer">Join online session</a>}
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section aria-labelledby="announcements-heading"><h2 id="announcements-heading" className="mb-2 text-base font-semibold text-heading">Announcements</h2>{activity.announcements?.length?<ul className="space-y-3">{activity.announcements.map(a=><li key={a.id} className="rounded-xl border border-divider p-4"><h3 className="font-medium">{a.title}</h3><p className="text-sm text-text-muted">{formatDateTime(a.publishedAt)}</p><p className="mt-2 whitespace-pre-line text-sm">{a.body}</p></li>)}</ul>:<p className="text-sm text-text-muted">No announcements yet.</p>}</section>
        </SurfaceCard>
        {user?.role==="student"&&activity.activityStatus!=="cancelled"&&<SurfaceCard className="h-fit p-6">
          <RegisterPanel
            key={`${activity.id}-${activity.myRegistration?.id ?? "none"}-${activity.registrationState}`}
            activity={activity}
            service={service}
            onChanged={(next) => {
              if (next) setResult(next);
              state.reload();
            }}
            onProblem={(next) => {
              setProblem(next);
              if (next) setResult(null);
            }}
          />
        </SurfaceCard>}
      </div>
    </>
  );
}
