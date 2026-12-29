"use client";

import { useLocale, useTranslations } from "next-intl";
import { useDateParts } from "@/features/activity-discovery/components/parts";
import { getRelativeTime } from "@/features/activity-discovery/lib/card-model";
import { FactChip, FactLink, type FactCell } from "@/features/activities/components/detail/KeyFactsStrip";
import type { SessionRowView } from "@/features/activities/components/detail/SessionList";
import { useRelativeDay } from "@/features/registrations/components/detail/RegistrationControls";
import { mapsUrl, type ActivityDetailPageModel, type DetailSession } from "@/features/registrations/lib/activity-detail";
import { durationMinutes, formatDateTime, formatDay, formatDayMonth, formatTime, formatYear } from "@/features/registrations/mappers/registration.format";
import type { Locale } from "@/i18n/config";

export type DetailFactsSession = Omit<DetailSession, "start" | "end"> & { start: Date | null; end: Date | null };

export type DetailFactsModel = Pick<
  ActivityDetailPageModel,
  | "start"
  | "end"
  | "semesters"
  | "scoringSemester"
  | "scoringTerm"
  | "scoringTermUnknown"
  | "eligiblePrograms"
  | "cancellationDeadline"
  | "waitlistEnabled"
  | "registrationState"
  | "eligibleFaculties"
  | "eligibleYears"
  | "topic"
  | "score"
  | "minSessionsRequired"
> & { opensAt: Date | null; closesAt: Date | null; sessions: DetailFactsSession[] };

export function useSpan() {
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

export function useExtraFacts(model: DetailFactsModel): { label: string; value: string }[] {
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

export function useKeyFacts() {
  const locale = useLocale() as Locale;
  const t = useTranslations("activityDetail.facts");
  const tDetail = useTranslations("registrations.detail");
  const tCard = useTranslations("discovery.card");
  const span = useSpan();
  const duration = useDuration();
  const relativeDay = useRelativeDay();
  return (model: DetailFactsModel, now: Date): { when: FactCell; where: FactCell; closes: FactCell } => {
    const first = model.sessions[0];
    const firstPlace = first ? first.location ?? (first.accessMode === "online" ? t("online") : null) : null;
    const relative = model.start ? getRelativeTime({ start: model.start, end: model.end }, now) : null;
    const when: FactCell = model.start
      ? {
          label: t("dateTime"),
          primary: formatDay(model.start, locale),
          secondary: model.end ? [span(model.start, model.end), model.sessions.length <= 1 ? duration(durationMinutes(model.start, model.end)) : null].filter(Boolean).join(" · ") : formatTime(model.start, locale),
          accent: relative ? tCard(`relative.${relative.key}`, { days: relative.days }) : null,
        }
      : { label: t("dateTime"), primary: t("dateTba") };
    const where: FactCell = {
      label: t("location"),
      primary: firstPlace ?? t("locationTba"),
      extra:
        model.sessions.length > 1 || first?.location || first?.accessLink ? (
          <>
            {model.sessions.length > 1 ? <FactChip>{t("sessions", { count: model.sessions.length })}</FactChip> : null}
            {first?.location ? <FactLink href={first.mapUrl ?? mapsUrl(first.location)}>{t("openInMaps")}</FactLink> : null}
            {first?.accessLink && first.accessMode !== "offline" ? <FactLink href={first.accessLink}>{tDetail("join")}</FactLink> : null}
          </>
        ) : null,
    };
    const closes: FactCell = model.closesAt
      ? {
          label: t("closes"),
          primary: formatDay(model.closesAt, locale, false),
          secondary: `${formatTime(model.closesAt, locale)} · ${formatYear(model.closesAt, locale)}`,
          accent: model.closesAt.getTime() <= now.getTime() ? t("closed") : relativeDay(model.closesAt, now),
        }
      : { label: t("closes"), primary: t("dateTba") };
    return { when, where, closes };
  };
}

export function useSessionRow() {
  const t = useTranslations("activityDetail");
  const tDetail = useTranslations("registrations.detail");
  const tAccess = useTranslations("registrations.accessMode");
  const dates = useDateParts();
  const span = useSpan();
  return (s: DetailFactsSession): SessionRowView => {
    const place = s.location ?? (s.accessMode === "online" ? t("facts.online") : t("facts.locationTba"));
    return {
      key: s.id,
      tile: s.start ? { month: dates.month(s.start), day: dates.day(s.start) } : null,
      title: t("sessions.title", { number: s.number, time: s.start && s.end ? span(s.start, s.end) : t("facts.dateTba") }),
      detail: `${place} · ${tAccess(s.accessMode)}`,
      meta: s.capacity !== null ? t("sessions.places", { confirmed: s.confirmedCount, capacity: s.capacity }) : null,
      fullLabel: s.isFull ? t("sessions.full") : null,
      link: s.accessLink && s.accessMode !== "offline" ? { href: s.accessLink, label: tDetail("join") } : null,
    };
  };
}
