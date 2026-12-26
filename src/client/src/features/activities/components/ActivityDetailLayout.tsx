"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { useDateParts } from "@/features/activity-discovery/components/parts";
import { useCategoryLabel } from "@/features/activity-discovery/lib/category-label";
import { ActivityAbout, CARD_HEADING, DetailCard } from "@/features/activities/components/detail/ActivityAbout";
import { ActivityDetailHero } from "@/features/activities/components/detail/ActivityDetailHero";
import { ActivityFiles, type ActivityFile } from "@/features/activities/components/detail/ActivityFiles";
import { ExtraInfoAccordion } from "@/features/activities/components/detail/ExtraInfoAccordion";
import { KeyFactsStrip } from "@/features/activities/components/detail/KeyFactsStrip";
import { CapacitySummary, DeadlineNotice, PrimaryAction, RegistrationCard } from "@/features/activities/components/detail/RegistrationCard";
import { SessionList } from "@/features/activities/components/detail/SessionList";
import { useExtraFacts, useKeyFacts, useSessionRow, type DetailFactsModel } from "@/features/registrations/components/detail/DetailFacts";
import { useRelativeDay } from "@/features/registrations/components/detail/RegistrationControls";
import { formatDay, formatTime } from "@/features/registrations/mappers/registration.format";
import { type ImageLoader } from "@/components/ui/RichTextView";
import type { Locale } from "@/i18n/config";
import { isBlankDoc, type RichDoc } from "@/libs/rich-document";

export interface ActivityDetailModel extends DetailFactsModel {
  title: string;
  category: string;
  organizer: string;
  capacitySet: boolean;
  /** null: no seat limit. */
  capacity: number | null;
  description: RichDoc | null;
  /** null when the activity itself is not saved yet, so it cannot have files. */
  files: ActivityFile[] | null;
}

type Props = {
  activity: ActivityDetailModel;
  loadImage?: ImageLoader;
  missingImageLabel?: string;
};

/**
 * The page of one activity as a student reads it: no request, no action. The manager's "Preview page" shows it
 * from the unsaved form (spec 007 D-095). It is built from the same pieces as the student page (hero, key facts, About, Extra information,
 * sessions and a registration card that is shown but disabled), so the preview and the real page look the same.
 */
export function ActivityDetailLayout({ activity: a, loadImage, missingImageLabel }: Props) {
  const t = useTranslations("activities.detail");
  const td = useTranslations("activityDetail");
  const tDetail = useTranslations("registrations.detail");
  const tCard = useTranslations("discovery.card");
  const categoryLabel = useCategoryLabel();
  const locale = useLocale() as Locale;
  const dates = useDateParts();
  const extra = useExtraFacts(a);
  const keyFacts = useKeyFacts();
  const sessionRow = useSessionRow();
  const relativeDay = useRelativeDay();
  const [now] = useState(() => new Date());
  return (
    <div className="@container/detail w-full min-w-0">
      <ActivityDetailHero
        titleAs="h2"
        className="rounded-t-[22px]"
        title={a.title}
        organizerLine={[a.organizer, a.semesters.join(", ")].filter(Boolean).join(" · ")}
        category={a.category}
        categoryLabel={a.category ? categoryLabel(a.category) : ""}
        date={a.start ? { weekday: dates.weekday(a.start), day: dates.day(a.start), month: dates.month(a.start) } : null}
        tbaLabel={tCard("tba")}
      />
      <KeyFactsStrip {...keyFacts(a, now)} />
      <div className="mt-5 grid items-start gap-5 @4xl/detail:mt-6 @4xl/detail:grid-cols-[minmax(0,1fr)_340px] @4xl/detail:gap-6">
        <div className="flex min-w-0 flex-col gap-5">
          <ActivityAbout
            heading={td("about.heading")}
            doc={isBlankDoc(a.description) ? null : a.description}
            emptyText={t("noDescription")}
            loadImage={loadImage}
            missingImageLabel={missingImageLabel}
            showMoreLabel={td("about.showMore")}
            showLessLabel={td("about.showLess")}
          />
          <ExtraInfoAccordion title={td("extra")} facts={extra} />
          <SessionList
            heading={a.sessions.length === 1 ? tDetail("session") : tDetail("sessionsCount", { count: String(a.sessions.length) })}
            rows={a.sessions.map(sessionRow)}
            emptyText={tDetail("noSchedule")}
            category={a.category}
            tbaLabel={tCard("tba")}
          />
          <ActivityFiles files={a.files} />
          <DetailCard>
            <h2 className={CARD_HEADING}>{tDetail("announcements")}</h2>
            <p className="m-0 text-sm text-text-muted">{tDetail("noAnnouncements")}</p>
          </DetailCard>
        </div>
        <RegistrationCard heading={td("card.heading")}>
          {a.capacity !== null ? (
            <CapacitySummary
              value={String(a.capacity)}
              label={td("card.available", { count: a.capacity })}
              percent={0}
              legend={td("card.legendNoWait", { registered: 0 })}
              legendEnd={td("card.capacity", { count: a.capacity })}
            />
          ) : (
            <CapacitySummary value={null} label={a.capacitySet ? td("card.noLimit") : td("preview.capacityNotSet")} percent={null} legend={td("card.legendNoWait", { registered: 0 })} />
          )}
          {a.closesAt && a.closesAt.getTime() > now.getTime() ? (
            <DeadlineNotice>{td("card.closes", { date: formatDay(a.closesAt, locale, false), time: formatTime(a.closesAt, locale), relative: relativeDay(a.closesAt, now).toLowerCase() })}</DeadlineNotice>
          ) : null}
          <PrimaryAction label={td("cta.register")} disabled />
          <p className="m-0 text-[0.84375rem] text-text-muted">{td("preview.note")}</p>
        </RegistrationCard>
      </div>
    </div>
  );
}
