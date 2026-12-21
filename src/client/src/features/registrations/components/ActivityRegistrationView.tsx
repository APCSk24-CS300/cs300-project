"use client";

import Link from "next/link";
import { useLocale, useMessages, useTranslations } from "next-intl";
import { useId, useMemo, useState, type ReactNode } from "react";
import { ArrowLeftIcon } from "@/components/icons/NavIcons";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { ActionToast } from "@/components/ui/ActionToast";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { ActivityDetailSkeleton } from "@/components/ui/skeletons/PageSkeletons";
import { BookmarkIcon, CalendarPlusIcon } from "@/features/activity-discovery/components/Icons";
import { useDateParts } from "@/features/activity-discovery/components/parts";
import { getRelativeTime } from "@/features/activity-discovery/lib/card-model";
import { setActivityFollow } from "@/features/activity-discovery/service";
import { ActivityAbout, CARD_HEADING, DetailCard } from "@/features/activities/components/detail/ActivityAbout";
import { ActivityDetailHero, HeroPill } from "@/features/activities/components/detail/ActivityDetailHero";
import { ExtraInfoAccordion } from "@/features/activities/components/detail/ExtraInfoAccordion";
import { FactChip, FactLink, KeyFactsStrip, type FactCell } from "@/features/activities/components/detail/KeyFactsStrip";
import { SECONDARY_ACTION } from "@/features/activities/components/detail/RegistrationCard";
import { SessionList, type SessionRowView } from "@/features/activities/components/detail/SessionList";
import { DetailStatusPill, MobileRegistrationBar, StudentRegistrationCard, useRelativeDay } from "@/features/registrations/components/detail/RegistrationControls";
import { useActivityDetail } from "@/features/registrations/hooks/useActivityDetail";
import { useRegisterAction } from "@/features/registrations/hooks/useRegisterAction";
import { closingSoonDays, decideRegistration, deriveDetailStatus, mapsUrl, toActivityDetailModel, type ActivityDetailPageModel, type DetailSession } from "@/features/registrations/lib/activity-detail";
import { downloadSessionIcs } from "@/features/registrations/lib/session-ics";
import { durationMinutes, formatDateTime, formatDay, formatDayMonth, formatTime, formatYear } from "@/features/registrations/mappers/registration.format";
import { registrationService, type RegistrationService } from "@/features/registrations/services/registration.service";
import { useAuth } from "@/hooks/useAuth";
import type { Locale } from "@/i18n/config";
import { useMessage } from "@/i18n/useMessage";
import { api, isApiError } from "@/libs/api-client";
import { cn } from "@/libs/cn";
import { getDashboardPath } from "@/libs/navigation";
import type { RoleCode } from "@/libs/roles";

const STUDENT_BACK = "/student/activities";
const MANAGER_BACK = "/manager/activities";

/** Where "back" goes when the route gives no target: each role keeps its own list. */
function defaultBack(role: RoleCode | null | undefined): string {
  if (role === "student") return STUDENT_BACK;
  if (role === "manager") return MANAGER_BACK;
  return role ? getDashboardPath(role) : "/";
}

/** "14:00 – 16:00", or "14:00 – 16 Dec 10:00" when the span runs into another day. */
function useSpan() {
  const locale = useLocale() as Locale;
  return (start: Date, end: Date) => {
    const sameDay = formatDay(start, locale) === formatDay(end, locale);
    return `${formatTime(start, locale)} – ${sameDay ? "" : `${formatDayMonth(end, locale)} `}${formatTime(end, locale)}`;
  };
}

function useDuration() {
  const t = useTranslations("activityDetail.facts");
  return (minutes: number): string | null => {
    if (minutes <= 0) return null;
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (hours === 0) return t("minutes", { minutes: rest });
    return rest === 0 ? t("hours", { hours }) : t("hoursMinutes", { hours, minutes: rest });
  };
}

/** The back link: an app bar on a phone, a pill on desktop. Managers get an Edit shortcut when the route gives one. */
function TopBar({ back, editHref }: { back: string; editHref?: string }) {
  const t = useTranslations("activityDetail");
  const content = useMessages().registrations.content.detail;
  const tDiscovery = useTranslations("discovery");
  return (
    <>
      <div className="-mx-4 -mt-6 mb-0 flex h-14 items-center justify-between gap-2 border-b border-divider bg-surface px-1 sm:-mx-6 lg:mx-0 lg:mt-0 lg:mb-4 lg:rounded-2xl lg:border @4xl/detail:hidden">
        <Link href={back} aria-label={t("back")} className="inline-flex size-11 items-center justify-center rounded-full text-primary-dark focus-visible:outline-2 focus-visible:outline-focus-ring">
          <ArrowLeftIcon className="size-5.5" />
        </Link>
        <span aria-hidden="true" className="text-[0.9375rem] font-bold text-heading">{t("appBarTitle")}</span>
        {editHref ? (
          <Link href={editHref} aria-label={t("editActivity")} className="inline-flex min-h-11 items-center rounded-full px-3 text-sm font-semibold text-primary focus-visible:outline-2 focus-visible:outline-focus-ring">
            {tDiscovery("editActivity")}
          </Link>
        ) : (
          <span aria-hidden="true" className="size-11" />
        )}
      </div>
      <div className="mb-4 hidden flex-wrap items-center justify-between gap-3 @4xl/detail:flex">
        <Link href={back} className="inline-flex min-h-10 items-center gap-2 rounded-pill border border-border-subtle bg-surface px-4 text-sm font-semibold text-primary-dark hover:bg-hover-tint focus-visible:outline-2 focus-visible:outline-focus-ring">
          <ArrowLeftIcon className="size-4" />
          {content.backLabel}
        </Link>
        {editHref ? <Button href={editHref} variant="activity" size="sm">{tDiscovery("editActivity")}</Button> : null}
      </div>
    </>
  );
}

/** The page frame of every state: the `detail` container that the layout's breakpoints read. */
function Frame({ children }: { children: ReactNode }) {
  return <div className="@container/detail mx-auto w-full max-w-[65rem]">{children}</div>;
}

/** Facts for "Extra information", built on the client as before (the API has no extraInformation field). */
function useExtraFacts(model: ActivityDetailPageModel): { label: string; value: string }[] {
  const t = useTranslations("registrations.detail");
  const locale = useLocale() as Locale;
  const facts: { label: string; value: string }[] = [
    { label: t("opens"), value: formatDateTime(model.opensAt, locale) },
    { label: t("cancelBefore"), value: formatDateTime(model.cancellationDeadline, locale) },
    { label: t("whoCanJoin"), value: model.eligibleFaculties.length ? model.eligibleFaculties.join(", ") : t("allFaculties") },
    { label: t("waitingList"), value: model.waitlistEnabled ? (model.registrationState === "full" ? t("waitingAvailable") : t("waitingEnabled")) : t("notAvailable") },
  ];
  if (model.semesters.length) facts.push({ label: model.semesters.length > 1 ? t("semesters") : t("semester"), value: model.semesters.join(", ") });
  if (model.scoringSemester) facts.push({ label: t("scoringSemester"), value: model.scoringSemester });
  if (model.scoringTerm) facts.push({ label: t("scoringTerm"), value: model.scoringTerm });
  else if (model.scoringTermUnknown) facts.push({ label: t("scoringTerm"), value: t("termNotDetermined") });
  if (model.eligiblePrograms.length) facts.push({ label: t("whoCanJoinPrograms"), value: model.eligiblePrograms.join(", ") });
  if (model.topic) facts.push({ label: t("topic"), value: model.topic });
  facts.push({ label: t("years"), value: model.eligibleYears.length ? model.eligibleYears.join(", ") : t("allYears") });
  if (model.score) facts.push({ label: t("score"), value: `${model.score.basePoints} · ${model.score.criterion}` });
  if (model.minSessionsRequired) facts.push({ label: t("scoreCredit"), value: t("attendAtLeast", { count: String(model.minSessionsRequired) }) });
  return facts;
}

/** UC-10 / UC-13: one activity, its sessions and the registration action (desktop card or phone bar). */
export function ActivityRegistrationView({
  activityId,
  service = registrationService,
  backHref,
  editHref,
  unavailableFallback = false,
}: {
  activityId: string;
  service?: RegistrationService;
  backHref?: string;
  editHref?: string;
  unavailableFallback?: boolean;
}) {
  const locale = useLocale() as Locale;
  const t = useTranslations("activityDetail");
  const tDetail = useTranslations("registrations.detail");
  const tPanel = useTranslations("registrations.panel");
  const tAccess = useTranslations("registrations.accessMode");
  const tCard = useTranslations("discovery.card");
  const tm = useMessage();
  const content = useMessages().registrations.content;
  const dates = useDateParts();
  const span = useSpan();
  const duration = useDuration();
  const relativeDay = useRelativeDay();
  const hintId = useId();
  const state = useActivityDetail(activityId, service);
  const { user } = useAuth();
  const isStudent = user?.role === "student";
  const back = backHref ?? defaultBack(user?.role);

  const [toast, setToast] = useState("");
  const [followed, setFollowed] = useState<boolean | null>(null);
  const model = useMemo(() => (state.activity ? toActivityDetailModel(state.activity) : null), [state.activity]);
  // The clock of this render: status, relative times and the panel all read the same moment.
  const now = useMemo(() => new Date(), [model]); // eslint-disable-line react-hooks/exhaustive-deps
  const decision = model ? decideRegistration(model, now, { isStudent }) : ({ kind: "none" } as const);
  const action = useRegisterAction({ activityId, model, decision, service, onOutcome: setToast, onChanged: state.reload });
  const extra = useExtraFacts(model ?? EMPTY_MODEL);

  if (state.status === "loading" && !state.activity) return <ActivityDetailSkeleton />;
  if (state.status === "forbidden") return <ForbiddenView dashboardHref={getDashboardPath(user?.role)} />;
  if (state.status === "not-found") {
    return (
      <Frame>
        <TopBar back={back} />
        {unavailableFallback ? (
          <EmptyState title={tDetail("unavailable")} description={tDetail("unavailableDescription")} />
        ) : (
          <EmptyState title={content.detail.notFoundTitle} description={content.detail.notFoundDescription} action={<Button href={back} variant="activity">{content.detail.backLabel}</Button>} />
        )}
      </Frame>
    );
  }
  if (state.status === "error" || !model) {
    return (
      <Frame>
        <TopBar back={back} />
        <ErrorState title={content.detail.errorTitle} description={content.detail.errorDescription} retryLabel={content.retry} onRetry={state.reload} />
      </Frame>
    );
  }

  const status = deriveDetailStatus(model, now);
  const gray = status === "past" || status === "cancelled";
  const isFollowing = followed ?? model.isFollowing;
  const followLocked = !isFollowing && model.registrationState === "closed";
  const closingSoon = closingSoonDays(model, now);
  const chooseSessions = decision.kind === "register" && decision.chooseSessions;
  const showsPanel = decision.kind !== "none";

  async function toggleFollow() {
    try {
      await setActivityFollow(activityId, !isFollowing);
      setFollowed(!isFollowing);
      setToast(tDetail(isFollowing ? "unfollowed" : "followed"));
    } catch (error) {
      setToast(isApiError(error) && error.status === 401 ? tDetail("sessionExpired") : isApiError(error) && error.status === 409 ? tDetail("cannotFollow") : tDetail("followFailed"));
    }
  }

  // ---------- hero ----------
  const heroFollow = model.canFollow ? (
    <button
      type="button"
      aria-pressed={isFollowing}
      aria-label={isFollowing ? tCard("followingLabel", { title: model.title }) : followLocked ? tDetail("followClosed") : tCard("followLabel", { title: model.title })}
      disabled={followLocked}
      onClick={() => void toggleFollow()}
      className="inline-flex size-11 items-center justify-center gap-2 rounded-full border border-on-primary/60 bg-overlay/45 text-sm font-semibold text-on-primary hover:bg-overlay/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-on-primary disabled:cursor-not-allowed disabled:opacity-60 aria-pressed:bg-on-primary aria-pressed:text-primary-dark @4xl/detail:h-11 @4xl/detail:w-auto @4xl/detail:px-4.5"
    >
      <BookmarkIcon filled={isFollowing} className="size-4.5 shrink-0" />
      <span className="sr-only @4xl/detail:not-sr-only">{isFollowing ? t("follow.following") : followLocked ? t("follow.closed") : t("follow.follow")}</span>
    </button>
  ) : null;

  const pills = (
    <>
      <DetailStatusPill status={status} model={model} on="hero" />
      {closingSoon !== null ? (
        <HeroPill className="bg-warning-surface text-warning">{closingSoon === 0 ? t("closesIn.today") : closingSoon === 1 ? t("closesIn.tomorrow") : t("closesIn.inDays", { days: closingSoon })}</HeroPill>
      ) : null}
    </>
  );

  // ---------- key facts ----------
  const first: DetailSession | undefined = model.sessions[0];
  const firstPlace = first ? first.location ?? (first.accessMode === "online" ? t("facts.online") : null) : null;
  const relative = model.start ? getRelativeTime({ start: model.start, end: model.end }, now) : null;
  const when: FactCell = model.start
    ? {
        label: t("facts.dateTime"),
        primary: formatDay(model.start, locale),
        secondary: model.end ? [span(model.start, model.end), model.sessions.length <= 1 ? duration(durationMinutes(model.start, model.end)) : null].filter(Boolean).join(" · ") : formatTime(model.start, locale),
        accent: relative ? tCard(`relative.${relative.key}`, { days: relative.days }) : null,
      }
    : { label: t("facts.dateTime"), primary: t("facts.dateTba") };
  const where: FactCell = {
    label: t("facts.location"),
    primary: firstPlace ?? t("facts.locationTba"),
    extra:
      model.sessions.length > 1 || first?.location || first?.accessLink ? (
        <>
          {model.sessions.length > 1 ? <FactChip>{t("facts.sessions", { count: model.sessions.length })}</FactChip> : null}
          {first?.location ? <FactLink href={first.mapUrl ?? mapsUrl(first.location)}>{t("facts.openInMaps")}</FactLink> : null}
          {first?.accessLink && first.accessMode !== "offline" ? <FactLink href={first.accessLink}>{tDetail("join")}</FactLink> : null}
        </>
      ) : null,
  };
  const closesPassed = model.closesAt.getTime() <= now.getTime();
  const closes: FactCell = {
    label: t("facts.closes"),
    primary: formatDay(model.closesAt, locale, false),
    secondary: `${formatTime(model.closesAt, locale)} · ${formatYear(model.closesAt, locale)}`,
    accent: closesPassed ? t("facts.closed") : relativeDay(model.closesAt, now),
  };

  // ---------- sessions ----------
  const rows: SessionRowView[] = model.sessions.map((s) => {
    const place = s.location ?? (s.accessMode === "online" ? t("facts.online") : t("facts.locationTba"));
    const timeSpan = span(s.start, s.end);
    return {
      key: s.id,
      tile: { month: dates.month(s.start), day: dates.day(s.start) },
      title: t("sessions.title", { number: s.number, time: timeSpan }),
      detail: `${place} · ${tAccess(s.accessMode)}`,
      meta: s.capacity !== null ? t("sessions.places", { confirmed: s.confirmedCount, capacity: s.capacity }) : null,
      fullLabel: s.isFull ? t("sessions.full") : null,
      link: s.accessLink && s.accessMode !== "offline" ? { href: s.accessLink, label: tDetail("join") } : null,
      action: (
        <button
          type="button"
          onClick={() => downloadSessionIcs(model, s)}
          aria-label={t("sessions.addToCalendarLabel", { number: s.number })}
          className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-border-subtle bg-surface px-3.5 text-[0.84375rem] font-semibold text-primary-dark hover:bg-hover-tint focus-visible:outline-2 focus-visible:outline-focus-ring"
        >
          <CalendarPlusIcon className="size-4" />
          {t("sessions.addToCalendar")}
        </button>
      ),
      select: chooseSessions
        ? {
            checked: action.sessionIds.includes(s.id),
            disabled: s.isFull || action.busy,
            onToggle: () => action.toggleSession(s.id),
            label: t("sessions.selectLabel", { number: s.number, when: `${formatDay(s.start, locale)}, ${timeSpan}` }),
          }
        : undefined,
    };
  });
  const sessionIntro = chooseSessions ? (
    <div className="flex flex-col gap-2">
      <p id={hintId} className="m-0 text-sm text-text">
        {model.minSessionsRequired ? t("sessions.chooseMin", { count: model.minSessionsRequired }) : t("sessions.choose")}
        {action.sessionIds.length === 0 ? ` ${t("sessions.chooseOne")}` : ""}
      </p>
      {action.belowMinimum ? (
        <Alert variant="warning">{tPanel("belowMinimum", { selected: String(action.sessionIds.length), required: String(model.minSessionsRequired) })}</Alert>
      ) : null}
    </div>
  ) : null;

  // ---------- follow in the card ----------
  const cardFollow = model.canFollow ? (
    <button type="button" aria-pressed={isFollowing} disabled={followLocked} onClick={() => void toggleFollow()} className={SECONDARY_ACTION}>
      <BookmarkIcon filled={isFollowing} className="size-4.5" />
      {isFollowing ? tDetail("following") : followLocked ? tDetail("followClosed") : tDetail("follow")}
    </button>
  ) : null;

  const controls = { model, status, decision, action, now, hintId: chooseSessions ? hintId : undefined };

  return (
    <Frame>
      <TopBar back={back} editHref={editHref} />
      <ActivityDetailHero
        className="-mx-4 sm:-mx-6 lg:mx-0 lg:rounded-t-[22px]"
        title={model.title}
        organizerLine={[model.organizer, model.semesters.join(", ")].filter(Boolean).join(" · ")}
        category={model.category}
        categoryLabel={model.category}
        gray={gray}
        date={model.start ? { weekday: dates.weekday(model.start), day: dates.day(model.start), month: dates.month(model.start) } : null}
        tbaLabel={tCard("tba")}
        pills={pills}
        follow={heroFollow}
      />
      <KeyFactsStrip when={when} where={where} closes={closes} />

      {action.conflict ? (
        <Alert variant="warning" className="mt-5" title={tPanel("conflict")}>
          {tm(action.conflict.problem.message)}.
          {action.conflict.problem.details.length > 0 ? (
            <ul className="mt-1 list-disc pl-5">
              {action.conflict.problem.details.map((detail) => (
                <li key={detail}>{detail}</li>
              ))}
            </ul>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="activity" isLoading={action.busy} onClick={action.continueAnyway}>{tPanel("anyway")}</Button>
            <Button size="sm" variant="activity" onClick={action.dismissConflict}>{tPanel("dont")}</Button>
          </div>
        </Alert>
      ) : null}
      {decision.kind === "ineligible" ? (
        <Alert variant="warning" className="mt-5" title={t("ineligible.title")}>
          {model.eligibilityNotes ?? (model.eligibleFaculties.length > 0 ? t("ineligible.openTo", { faculties: model.eligibleFaculties.join(", ") }) : t("ineligible.requirements"))}
          {model.eligibleYears.length > 0 ? ` ${t("ineligible.years", { years: model.eligibleYears.join(", ") })}` : ""}
        </Alert>
      ) : null}

      <div className={cn("mt-5 grid items-start gap-5 @4xl/detail:mt-6 @4xl/detail:gap-6", showsPanel && "@4xl/detail:grid-cols-[minmax(0,1fr)_340px]")}>
        <div className="flex min-w-0 flex-col gap-5">
          <ActivityAbout
            heading={t("about.heading")}
            doc={model.description}
            notes={decision.kind === "ineligible" ? null : model.eligibilityNotes}
            loadImage={(id) => api.blob(`/activities/${encodeURIComponent(activityId)}/attachments/${encodeURIComponent(id)}`)}
            showMoreLabel={t("about.showMore")}
            showLessLabel={t("about.showLess")}
          />
          <ExtraInfoAccordion title={t("extra")} facts={extra} />
          <SessionList
            heading={model.sessions.length === 1 ? tDetail("session") : tDetail("sessionsCount", { count: String(model.sessions.length) })}
            rows={rows}
            emptyText={tDetail("noSchedule")}
            category={model.category}
            gray={gray}
            intro={sessionIntro}
            tbaLabel={tCard("tba")}
          />
          <DetailCard>
            <h2 className={CARD_HEADING}>{tDetail("announcements")}</h2>
            {model.announcements.length ? (
              <ul className="m-0 flex list-none flex-col gap-3 p-0">
                {model.announcements.map((a) => (
                  <li key={a.id} className="rounded-xl border border-divider bg-background p-4">
                    <h3 className="m-0 font-semibold break-words text-heading">{a.title}</h3>
                    <p className="m-0 mt-1 text-sm text-text-muted">{formatDateTime(a.publishedAt, locale)}</p>
                    <p className="m-0 mt-2 text-sm leading-6 break-words whitespace-pre-line text-text">{a.body}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="m-0 text-sm text-text-muted">{tDetail("noAnnouncements")}</p>
            )}
          </DetailCard>
        </div>
        {showsPanel ? (
          <div className="hidden @4xl/detail:sticky @4xl/detail:top-24 @4xl/detail:block">
            <StudentRegistrationCard {...controls} follow={cardFollow} />
          </div>
        ) : null}
      </div>

      {showsPanel ? <MobileRegistrationBar {...controls} /> : null}

      <ConfirmDialog
        open={action.confirming !== null}
        title={action.confirming?.joinWaitlist ? tPanel("joinQuestion") : tPanel("confirmTitle")}
        confirmLabel={action.confirming?.joinWaitlist ? tPanel("join") : tPanel("register")}
        confirmVariant="activity"
        cancelVariant="activity"
        onConfirm={action.confirm}
        onCancel={action.cancel}
      >
        {action.confirming?.joinWaitlist
          ? tPanel("joinBody", { title: model.title })
          : model.hasSelectableSessions
            ? tPanel("registerSessionsBody", { title: model.title, count: action.sessionIds.length, date: formatDateTime(model.cancellationDeadline, locale) })
            : tPanel("registerBody", { title: model.title, date: formatDateTime(model.cancellationDeadline, locale) })}
      </ConfirmDialog>
      <ActionToast message={toast} onDismiss={() => setToast("")} />
    </Frame>
  );
}

/** Lets the facts hook run before the data arrives (hooks run in the same order on every render). */
const EMPTY_MODEL: ActivityDetailPageModel = {
  id: "",
  title: "",
  organizer: "",
  semesters: [],
  scoringSemester: null,
  scoringTerm: null,
  scoringTermUnknown: false,
  eligiblePrograms: [],
  category: "",
  start: null,
  end: null,
  sessions: [],
  hasSelectableSessions: false,
  minSessionsRequired: null,
  capacity: null,
  registeredCount: 0,
  waitlistCount: 0,
  placesLeft: null,
  waitlistEnabled: false,
  waitlistAvailable: false,
  registrationState: "closed",
  opensAt: new Date(0),
  closesAt: new Date(0),
  cancellationDeadline: null,
  myRegistration: null,
  isFollowing: false,
  canFollow: false,
  followLocked: true,
  eligible: null,
  eligibilityNotes: null,
  eligibleFaculties: [],
  eligibleYears: [],
  activityStatus: "published",
  description: null,
  topic: null,
  score: null,
  announcements: [],
};
