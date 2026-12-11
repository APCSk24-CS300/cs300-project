import { useId, type ReactNode } from "react";
import { categoryTheme, GRAY_HERO } from "@/features/activity-discovery/config/categoryTheme";
import { cn } from "@/libs/cn";
import { CARD_HEADING, DetailCard } from "./ActivityAbout";

export interface SessionRowView {
  key: string;
  /** Month and day of the start; null shows the "to be announced" tile. */
  tile: { month: string; day: string } | null;
  /** "Session 1 · 14:00 – 16:00". */
  title: string;
  /** Location and attendance mode. */
  detail: string;
  /** Places of a session with its own limit ("12/30"). */
  meta?: string | null;
  /** The words of the "Full" tag, when the session is full. */
  fullLabel?: string | null;
  link?: { href: string; label: string } | null;
  /** Per-row action, such as "Add to calendar". */
  action?: ReactNode;
  /** Present when the student chooses sessions. */
  select?: { checked: boolean; disabled: boolean; onToggle: () => void; label: string };
}

/**
 * The sessions of an activity. Rows become checkboxes (with a 44px target) when the student must choose sessions; the choice itself
 * lives in the registration logic. `intro` carries the selection hints and warnings, shown once above the rows.
 */
export function SessionList({
  heading,
  rows,
  emptyText,
  category,
  gray = false,
  intro,
  tbaLabel,
}: {
  heading: string;
  rows: SessionRowView[];
  emptyText: string;
  category: string;
  gray?: boolean;
  intro?: ReactNode;
  tbaLabel: string;
}) {
  const id = useId();
  const tileFill = gray ? GRAY_HERO : categoryTheme(category).hero;
  return (
    <DetailCard labelledBy={`${id}-heading`}>
      <h2 id={`${id}-heading`} className={CARD_HEADING}>{heading}</h2>
      {intro}
      {rows.length === 0 ? (
        <p className="m-0 text-sm text-text-muted">{emptyText}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {rows.map((row) => {
            const body = (
              <>
                <span aria-hidden="true" className={cn("flex h-16 w-15 shrink-0 flex-col items-center justify-center rounded-[14px] text-on-primary", tileFill)}>
                  {row.tile ? (
                    <>
                      <span className="text-[0.65625rem] font-bold tracking-[0.08em] uppercase">{row.tile.month}</span>
                      <span className="text-2xl leading-none font-extrabold">{row.tile.day}</span>
                    </>
                  ) : (
                    <span className="text-sm font-extrabold">{tbaLabel}</span>
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-[0.9375rem] font-bold break-words text-heading">{row.title}</span>
                    {row.fullLabel ? <span className="rounded-pill bg-surface-muted px-2 py-0.5 text-xs font-bold text-text-muted">{row.fullLabel}</span> : null}
                  </span>
                  <span className="mt-0.5 block text-[0.84375rem] break-words text-text-muted">
                    {row.detail}
                    {row.meta ? ` · ${row.meta}` : ""}
                  </span>
                </span>
              </>
            );
            return (
              <li key={row.key} className={cn("flex flex-wrap items-center gap-3 rounded-[18px] border border-divider p-3 @4xl/detail:gap-4 @4xl/detail:p-4", row.select?.checked && "border-primary bg-info-surface")}>
                {row.select ? (
                  <label className={cn("flex min-h-11 min-w-0 flex-[1_1_14rem] cursor-pointer items-center gap-3", row.select.disabled && "cursor-not-allowed opacity-70")}>
                    <input
                      type="checkbox"
                      checked={row.select.checked}
                      disabled={row.select.disabled}
                      onChange={row.select.onToggle}
                      aria-label={row.select.label}
                      className="size-5 shrink-0 accent-primary"
                    />
                    {body}
                  </label>
                ) : (
                  <div className="flex min-w-0 flex-[1_1_14rem] items-center gap-3 @4xl/detail:gap-4">{body}</div>
                )}
                {row.link || row.action ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {row.link ? (
                      <a href={row.link.href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center text-sm font-semibold text-primary underline underline-offset-2">
                        {row.link.label}
                      </a>
                    ) : null}
                    {row.action}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </DetailCard>
  );
}
