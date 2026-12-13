import type { ReactNode } from "react";
import { categoryTheme, GRAY_HERO } from "@/features/activity-discovery/config/categoryTheme";
import { cn } from "@/libs/cn";

export interface HeroDateTile {
  weekday: string;
  day: string;
  month: string;
}

/**
 * The top of an activity page: a dark category gradient (white text stays above 4.5:1), the date tile, the pills, the title and the
 * organizer line. It shows only what it is given, so the student page and the manager's page preview share it. Layout follows the
 * `detail` container: the phone layout below 56rem of content width, the desktop layout above.
 */
export function ActivityDetailHero({
  title,
  titleAs: Title = "h1",
  organizerLine,
  category,
  categoryLabel,
  gray = false,
  date,
  tbaLabel,
  pills,
  follow,
  className,
}: {
  title: string;
  titleAs?: "h1" | "h2";
  organizerLine: string;
  /** The free-text category name: picks the theme (unknown names use the neutral one). */
  category: string;
  /** What the category pill says; nothing when empty. */
  categoryLabel: string;
  /** Past and cancelled activities lose their category colour. */
  gray?: boolean;
  date: HeroDateTile | null;
  tbaLabel: string;
  /** Status and urgency pills, already built. */
  pills?: ReactNode;
  follow?: ReactNode;
  className?: string;
}) {
  const theme = categoryTheme(category);
  return (
    <section className={cn("relative overflow-hidden px-4 pt-5 pb-15 text-on-primary @4xl/detail:rounded-t-[28px] @4xl/detail:px-10 @4xl/detail:pt-9 @4xl/detail:pb-24", gray ? GRAY_HERO : theme.hero, className)}>
      {/* Decorative only, off to the right and faint, so it never sits under the words. */}
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="0.75" strokeLinejoin="round" aria-hidden="true" className="pointer-events-none absolute -top-12 -right-15 size-50 text-on-primary opacity-10 @4xl/detail:-top-17 @4xl/detail:-right-22 @4xl/detail:size-85">
        <path d={theme.icon} />
      </svg>
      <div className="relative flex flex-wrap items-start gap-7">
        <div aria-hidden={date ? undefined : true} className="hidden h-25 w-23 shrink-0 flex-col items-center justify-center rounded-[20px] bg-surface shadow-lg @4xl/detail:flex">
          {date ? (
            <>
              <span className={cn("text-xs font-bold tracking-[0.08em] uppercase", gray ? "text-text-muted" : theme.ink)}>{date.weekday}</span>
              <span className="text-[2.5rem] leading-[1.05] font-extrabold text-heading">{date.day}</span>
              <span className={cn("text-xs font-bold tracking-[0.08em] uppercase", gray ? "text-text-muted" : theme.ink)}>{date.month}</span>
            </>
          ) : (
            <span className="text-lg font-extrabold text-heading">{tbaLabel}</span>
          )}
        </div>
        <div className={cn("flex min-w-0 flex-[1_1_20rem] flex-col gap-3 @4xl/detail:gap-3.5", follow ? "pr-13 @4xl/detail:pr-0" : null)}>
          <div className="flex flex-wrap items-center gap-1.5 @4xl/detail:gap-2">
            {pills}
            {categoryLabel ? (
              <span className="inline-flex min-h-6.5 max-w-full items-center rounded-pill border border-on-primary/60 bg-overlay/45 px-3 text-[0.6875rem] font-bold tracking-[0.06em] break-words uppercase @4xl/detail:min-h-7.5 @4xl/detail:text-xs">
                {categoryLabel}
              </span>
            ) : null}
          </div>
          <Title className="m-0 text-[1.5rem] leading-[1.2] font-extrabold tracking-tight break-words text-shadow-sm text-shadow-overlay/40 @4xl/detail:text-[2.5rem] @4xl/detail:leading-[1.15]">{title}</Title>
          {organizerLine ? <p className="m-0 text-[0.84375rem] break-words @4xl/detail:text-[0.9375rem]">{organizerLine}</p> : null}
        </div>
        {/* One Follow control: a round button in the corner on a phone, a pill beside the title on desktop. */}
        {follow ? <div className="absolute top-0 right-0 @4xl/detail:static @4xl/detail:shrink-0">{follow}</div> : null}
      </div>
    </section>
  );
}

/** A pill on the hero: light background, dark words, a dot, never colour alone. */
export function HeroPill({ className, dot, children }: { className: string; dot?: string; children: ReactNode }) {
  return (
    <span className={cn("inline-flex min-h-6.5 w-fit items-center gap-1.5 rounded-pill px-3 text-xs font-bold @4xl/detail:min-h-7.5 @4xl/detail:text-[0.8125rem]", className)}>
      {dot ? <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", dot)} /> : null}
      {children}
    </span>
  );
}
