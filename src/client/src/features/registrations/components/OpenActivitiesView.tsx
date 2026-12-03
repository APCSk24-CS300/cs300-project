"use client";

import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { ProgressSignal } from "@/components/ui/progress/ProgressSignal";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { Tag } from "@/components/ui/Tag";
import { RegistrationStateBadge, RegistrationStatusBadge } from "@/features/registrations/components/RegistrationBadges";
import { REGISTRATION_CONTENT } from "@/features/registrations/config/content";
import { useOpenActivities } from "@/features/registrations/hooks/useOpenActivities";
import { formatDateTime, formatSpan } from "@/features/registrations/mappers/registration.format";
import type { RegistrationService } from "@/features/registrations/services/registration.service";
import type { OpenActivity } from "@/features/registrations/types/registration";
import { useAuth } from "@/hooks/useAuth";
import { getDashboardPath } from "@/libs/navigation";

const COPY = REGISTRATION_CONTENT.openActivities;

function seatsText(activity: OpenActivity): string {
  if (activity.capacity === null) return "Unlimited places";
  if (activity.availableSeats !== null && activity.availableSeats > 0) return `${activity.availableSeats} of ${activity.capacity} places left`;
  return activity.waitlistEnabled ? `Full · ${activity.waitlistCount} on the waiting list` : "Full";
}

function ActivityRow({ activity }: { activity: OpenActivity }) {
  const headingId = `activity-${activity.id}-title`;
  return (
    <li>
      <SurfaceCard className="lift flex h-full flex-col gap-4 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <Tag>{activity.category}</Tag>
          <RegistrationStateBadge state={activity.registrationState} />
          {activity.myRegistration ? (
            <RegistrationStatusBadge status={activity.myRegistration.status} queuePosition={activity.myRegistration.queuePosition} />
          ) : null}
        </div>
        <div>
          <h2 id={headingId} className="text-lg font-semibold text-heading">
            {activity.title}
          </h2>
          <p className="text-sm text-text-muted">{activity.organization}</p>
        </div>
        <dl className="grid gap-1 text-sm text-text">
          <div className="flex gap-2">
            <dt className="text-text-muted">When</dt>
            <dd>
              {formatSpan(activity.startsAt, activity.endsAt)}
              {activity.sessionCount > 1 ? ` · ${activity.sessionCount} sessions` : ""}
            </dd>
          </div>
          {activity.location ? (
            <div className="flex gap-2">
              <dt className="text-text-muted">Where</dt>
              <dd>{activity.location}</dd>
            </div>
          ) : null}
          <div className="flex gap-2">
            <dt className="text-text-muted">Places</dt>
            <dd>{seatsText(activity)}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="text-text-muted">{activity.registrationState === "upcoming" ? "Opens" : "Closes"}</dt>
            <dd>
              {formatDateTime(activity.registrationState === "upcoming" ? activity.registrationOpensAt : activity.registrationClosesAt)}
            </dd>
          </div>
        </dl>
        <div className="mt-auto">
          <Button href={`/student/activities/${encodeURIComponent(activity.id)}`} variant="secondary" size="sm">
            View and register<span className="sr-only"> for {activity.title}</span>
          </Button>
        </div>
      </SurfaceCard>
    </li>
  );
}

function ListSkeleton() {
  return (
    <div role="status" aria-busy="true" className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      <span className="sr-only">Loading activities…</span>
      <ProgressSignal />
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} className="h-64 w-full rounded-card" />
      ))}
    </div>
  );
}

/** UC-10 step 1: activities open for registration, with the student's own status on each. */
export function OpenActivitiesView({ service }: { service?: RegistrationService }) {
  const state = useOpenActivities(service);
  const { user } = useAuth();

  if (state.status === "loading") return <ListSkeleton />;
  if (state.status === "forbidden") return <ForbiddenView dashboardHref={getDashboardPath(user?.role)} />;
  if (state.status === "error") {
    return <ErrorState title={COPY.errorTitle} description={COPY.errorDescription} retryLabel={REGISTRATION_CONTENT.retry} onRetry={state.retry} />;
  }
  if (state.status === "empty") return <EmptyState title={COPY.emptyTitle} description={COPY.emptyDescription} />;

  return (
    <ul aria-label={COPY.listLabel} className="stagger grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {state.activities.map((activity) => (
        <ActivityRow key={activity.id} activity={activity} />
      ))}
    </ul>
  );
}
