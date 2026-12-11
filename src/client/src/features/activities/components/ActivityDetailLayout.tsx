"use client";

import { useTranslations } from "next-intl";
import { useDateParts } from "@/features/activity-discovery/components/parts";
import { ActivityAbout, CARD_HEADING, DetailCard } from "@/features/activities/components/detail/ActivityAbout";
import { ActivityDetailHero } from "@/features/activities/components/detail/ActivityDetailHero";
import { ExtraInfoAccordion } from "@/features/activities/components/detail/ExtraInfoAccordion";
import { KeyFactsStrip } from "@/features/activities/components/detail/KeyFactsStrip";
import { CapacitySummary, PrimaryAction, RegistrationCard } from "@/features/activities/components/detail/RegistrationCard";
import { SessionList, type SessionRowView } from "@/features/activities/components/detail/SessionList";
import { type ImageLoader } from "@/components/ui/RichTextView";
import { isBlankDoc, isHttpsUrl, type RichDoc } from "@/libs/rich-document";

export interface ActivityDetailSession {
  key: string;
  when: string;
  mode: string;
  location: string | null;
  link: string | null;
}

/** Everything a student reads about one activity, already as display text. */
export interface ActivityDetailModel {
  title: string;
  category: string;
  organization: string;
  semesters: string;
  scoringSemester: string;
  registrationPeriod: string;
  cancellationDeadline: string;
  capacity: string;
  sessions: ActivityDetailSession[];
  enrollmentYears: string;
  faculties: string;
  waitingList: string;
  description: RichDoc | null;
  /** null when the activity itself is not saved yet, so it cannot have files. */
  files: { key: string; name: string; detail: string }[] | null;
  /** ISO start of the first session, for the date tile; absent or null shows "TBA". */
  startsAt?: string | null;
}

type Props = {
  activity: ActivityDetailModel;
  loadImage?: ImageLoader;
  missingImageLabel?: string;
};

/**
 * The page of one activity as a student reads it, from display text only: no request, no action. The manager's "Preview page" shows it
 * from the unsaved form (spec 007 D-095). It is built from the same pieces as the student page (hero, key facts, About, Extra information,
 * sessions and a registration card that is shown but disabled), so the preview and the real page look the same.
 */
export function ActivityDetailLayout({ activity: a, loadImage, missingImageLabel }: Props) {
  const t = useTranslations("activities.detail");
  const td = useTranslations("activityDetail");
  const tCard = useTranslations("discovery.card");
  const dates = useDateParts();
  const start = a.startsAt ? new Date(a.startsAt) : null;
  const validStart = start && !Number.isNaN(start.getTime()) ? start : null;
  const first = a.sessions[0];
  const rows: SessionRowView[] = a.sessions.map((s) => ({
    key: s.key,
    tile: null,
    title: s.mode,
    detail: [s.when, s.location, s.link && !isHttpsUrl(s.link) ? s.link : null].filter(Boolean).join(" · "),
    link: s.link && isHttpsUrl(s.link) ? { href: s.link, label: s.link } : null,
  }));
  return (
    <div className="@container/detail w-full min-w-0">
      <ActivityDetailHero
        titleAs="h2"
        className="rounded-t-[22px]"
        title={a.title}
        organizerLine={a.organization}
        category={a.category}
        categoryLabel={a.category}
        date={validStart ? { weekday: dates.weekday(validStart), day: dates.day(validStart), month: dates.month(validStart) } : null}
        tbaLabel={tCard("tba")}
      />
      <KeyFactsStrip
        when={{ label: td("facts.dateTime"), primary: first?.when ?? td("facts.dateTba") }}
        where={{ label: td("facts.location"), primary: first?.location ?? first?.mode ?? td("facts.locationTba") }}
        closes={{ label: td("preview.registrationPeriod"), primary: a.registrationPeriod }}
      />
      <div className="mt-5 grid items-start gap-5 @4xl/detail:mt-6 @4xl/detail:grid-cols-[minmax(0,1fr)_340px] @4xl/detail:gap-6">
        <div className="flex min-w-0 flex-col gap-5">
          <ActivityAbout
            heading={t("description")}
            doc={isBlankDoc(a.description) ? null : a.description}
            emptyText={t("noDescription")}
            loadImage={loadImage}
            missingImageLabel={missingImageLabel}
            showMoreLabel={td("about.showMore")}
            showLessLabel={td("about.showLess")}
          />
          <ExtraInfoAccordion
            title={td("extra")}
            defaultOpen
            facts={[
              { label: t("semesters"), value: a.semesters },
              { label: t("scoringSemester"), value: a.scoringSemester },
              { label: t("registrationPeriod"), value: a.registrationPeriod },
              { label: t("cancellationDeadline"), value: a.cancellationDeadline },
              { label: t("capacity"), value: a.capacity },
              { label: t("enrollmentYears"), value: a.enrollmentYears },
              { label: t("faculties"), value: a.faculties },
              { label: t("waitingList"), value: a.waitingList },
            ]}
          />
          <SessionList heading={t("sessions")} rows={rows} emptyText={t("noSessions")} category={a.category} tbaLabel={tCard("tba")} />
          <DetailCard>
            <h2 className={CARD_HEADING}>{t("files")}</h2>
            {a.files === null ? (
              <p className="m-0 rounded-lg border border-dashed border-divider px-4 py-3 text-sm text-text-muted">{t("filesUnsaved")}</p>
            ) : a.files.length === 0 ? (
              <p className="m-0 text-sm text-text-muted">{t("noFiles")}</p>
            ) : (
              <ul className="m-0 flex list-none flex-col gap-1 p-0">
                {a.files.map((f) => (
                  <li key={f.key} className="text-[0.9375rem] text-text">
                    <span className="font-medium break-all">{f.name}</span> <span className="text-sm text-text-muted">{f.detail}</span>
                  </li>
                ))}
              </ul>
            )}
          </DetailCard>
        </div>
        <RegistrationCard heading={td("card.heading")}>
          <CapacitySummary value={null} label={a.capacity} percent={null} legend={td("preview.capacity")} />
          <PrimaryAction label={td("cta.register")} disabled />
          <p className="m-0 text-[0.84375rem] text-text-muted">{td("preview.note")}</p>
        </RegistrationCard>
      </div>
    </div>
  );
}
