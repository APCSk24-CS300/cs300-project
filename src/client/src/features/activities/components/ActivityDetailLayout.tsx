"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { ActivityMeta } from "@/features/activities/components/ActivityMeta";
import { RichTextView, type ImageLoader } from "@/components/ui/RichTextView";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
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
}

type Props = {
  activity: ActivityDetailModel;
  loadImage?: ImageLoader;
  missingImageLabel?: string;
};

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-[0.8125rem] font-medium text-text-muted">{label}</dt>
      <dd className="text-[0.9375rem] text-text">{children}</dd>
    </div>
  );
}

/**
 * The page of one activity as a student reads it. It only displays what it is given: no request, no action. The manager's "Preview page"
 * shows it from the unsaved form (spec 007 D-095); the student detail page of the registration group is meant to use this same layout.
 * The description, with its inline images, comes from the shared read-only renderer.
 */
export function ActivityDetailLayout({ activity: a, loadImage, missingImageLabel }: Props) {
  const t = useTranslations("activities.detail");
  return (
    <SurfaceCard className="flex flex-col gap-6 p-6">
      <header className="flex flex-col gap-1">
        <h2 className="text-2xl font-semibold text-heading break-words">{a.title}</h2>
        <p className="text-sm font-medium text-primary">{a.category}</p>
        <p className="text-sm text-text-muted">{a.organization}</p>
      </header>
      <dl className="grid gap-4 sm:grid-cols-2">
        <Fact label={t("semesters")}>{a.semesters}</Fact>
        <Fact label={t("scoringSemester")}>{a.scoringSemester}</Fact>
        <Fact label={t("registrationPeriod")}>{a.registrationPeriod}</Fact>
        <Fact label={t("cancellationDeadline")}>{a.cancellationDeadline}</Fact>
        <Fact label={t("capacity")}>{a.capacity}</Fact>
      </dl>
      <section aria-label={t("sessions")} className="flex flex-col gap-2">
        <h3 className="text-lg font-semibold text-heading">{t("sessions")}</h3>
        {a.sessions.length === 0 ? <p className="text-sm text-text-muted">{t("noSessions")}</p> : null}
        <ul className="flex flex-col gap-3">
          {a.sessions.map((s) => (
            <li key={s.key} className="flex flex-col gap-1 rounded-xl border border-divider p-3">
              <p className="text-sm font-semibold text-heading">{s.mode}</p>
              <ActivityMeta dateTime={s.when} location={s.location} />
              {s.link ? (
                isHttpsUrl(s.link) ? (
                  <a href={s.link} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-primary underline underline-offset-2 break-all">
                    {s.link}
                  </a>
                ) : (
                  <p className="text-xs text-text-muted break-all">{s.link}</p>
                )
              ) : null}
            </li>
          ))}
        </ul>
      </section>
      <section aria-label={t("eligibility")} className="flex flex-col gap-2">
        <h3 className="text-lg font-semibold text-heading">{t("eligibility")}</h3>
        <dl className="grid gap-4 sm:grid-cols-2">
          <Fact label={t("enrollmentYears")}>{a.enrollmentYears}</Fact>
          <Fact label={t("faculties")}>{a.faculties}</Fact>
          <Fact label={t("waitingList")}>{a.waitingList}</Fact>
        </dl>
      </section>
      <section aria-label={t("description")} className="flex flex-col gap-2">
        <h3 className="text-lg font-semibold text-heading">{t("description")}</h3>
        {isBlankDoc(a.description) ? <p className="text-sm text-text-muted">{t("noDescription")}</p> : <RichTextView doc={a.description} loadImage={loadImage} missingImageLabel={missingImageLabel} />}
      </section>
      <section aria-label={t("files")} className="flex flex-col gap-2">
        <h3 className="text-lg font-semibold text-heading">{t("files")}</h3>
        {a.files === null ? (
          <p className="rounded-lg border border-dashed border-divider px-4 py-3 text-sm text-text-muted">{t("filesUnsaved")}</p>
        ) : a.files.length === 0 ? (
          <p className="text-sm text-text-muted">{t("noFiles")}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {a.files.map((f) => (
              <li key={f.key} className="text-[0.9375rem] text-text">
                <span className="font-medium break-all">{f.name}</span> <span className="text-sm text-text-muted">{f.detail}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </SurfaceCard>
  );
}
