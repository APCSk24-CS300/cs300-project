"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { ChevronDownIcon } from "@/components/icons/NavIcons";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { cn } from "@/libs/cn";
import type { CalendarView } from "../hooks";
import { isDayKey } from "../lib/dates";

interface CalendarToolbarProps {
  /** The two views this screen offers: month and agenda on a wide screen, week and agenda on a phone. */
  views: CalendarView[];
  view: CalendarView;
  title: string;
  /** On a phone the arrows move by week, otherwise by month. */
  step: "week" | "month";
  /** Phones: the title opens a date picker. */
  pickable: boolean;
  selected: string;
  onView: (view: CalendarView) => void;
  onPrevious: () => void;
  onNext: () => void;
  onToday: () => void;
  onPickDate: (dayKey: string) => void;
}

const iconButton =
  "inline-flex size-11 items-center justify-center rounded-xl border border-border bg-surface text-heading shadow-xs hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring lg:size-10";

export function CalendarToolbar({ views, view, title, step, pickable, selected, onView, onPrevious, onNext, onToday, onPickDate }: CalendarToolbarProps) {
  const t = useTranslations("calendar");
  const [picking, setPicking] = useState(false);
  const [draft, setDraft] = useState(selected);
  const labels = step === "week" ? { previous: t("toolbar.previousWeek"), next: t("toolbar.nextWeek") } : { previous: t("toolbar.previousMonth"), next: t("toolbar.nextMonth") };

  return (
    <div role="group" aria-label={t("toolbar.label")} className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-2">
        <button type="button" aria-label={labels.previous} onClick={onPrevious} className={iconButton}>
          <ChevronDownIcon className="size-5 rotate-90" />
        </button>
        {pickable ? (
          <button
            type="button"
            aria-label={`${title}. ${t("toolbar.chooseDate")}`}
            aria-haspopup="dialog"
            onClick={() => {
              setDraft(selected);
              setPicking(true);
            }}
            className="inline-flex min-h-11 min-w-36 items-center justify-center gap-1 rounded-xl px-2 text-center font-[family-name:var(--font-heading,inherit)] text-lg font-bold text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            <span aria-live="polite">{title}</span>
            <ChevronDownIcon className="size-4" />
          </button>
        ) : (
          <h2 aria-live="polite" className="min-w-40 px-2 text-center text-xl font-bold text-heading">{title}</h2>
        )}
        <button type="button" aria-label={labels.next} onClick={onNext} className={iconButton}>
          <ChevronDownIcon className="size-5 -rotate-90" />
        </button>
        <Button variant="outline" size="sm" onClick={onToday}>{t("toolbar.today")}</Button>
      </div>

      <div role="group" aria-label={t("toolbar.views")} className="inline-flex rounded-xl border border-border bg-surface p-0.5 shadow-xs">
        {views.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={view === option}
            onClick={() => onView(option)}
            className={cn(
              "min-h-11 rounded-[10px] px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring lg:min-h-9",
              view === option ? "bg-primary text-on-primary" : "text-text hover:bg-hover-tint",
            )}
          >
            {t(`toolbar.${option}`)}
          </button>
        ))}
      </div>

      <Dialog open={picking} title={t("toolbar.pickerTitle")} onClose={() => setPicking(false)} className="max-sm:mb-0 max-sm:mt-auto max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none max-sm:pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <form
          className="mt-4 flex flex-col gap-4"
          onSubmit={(submit) => {
            submit.preventDefault();
            if (isDayKey(draft)) onPickDate(draft);
            setPicking(false);
          }}
        >
          <label className="flex flex-col gap-1.5 text-sm font-medium text-heading">
            {t("toolbar.pickerLabel")}
            <input
              type="date"
              value={draft}
              onChange={(change) => setDraft(change.target.value)}
              className="min-h-11 rounded-xl border border-border bg-surface px-3 text-base text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            />
          </label>
          <Button type="submit" disabled={!isDayKey(draft)}>{t("toolbar.pickerGo")}</Button>
        </form>
      </Dialog>
    </div>
  );
}
