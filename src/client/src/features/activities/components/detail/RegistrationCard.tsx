import Link from "next/link";
import { useId, type ReactNode } from "react";
import { ArrowIcon, ClockIcon } from "@/features/activity-discovery/components/Icons";
import { cn } from "@/libs/cn";

/** The registration card's frame: blue accent bar, heading and status. Content is given by the caller (student page or preview). */
export function RegistrationCard({ heading, status, children, className }: { heading: string; status?: ReactNode; children: ReactNode; className?: string }) {
  const id = useId();
  return (
    <section aria-labelledby={`${id}-heading`} className={cn("flex flex-col gap-4 rounded-[22px] border border-t-[5px] border-divider border-t-primary bg-surface p-6 shadow-lg", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={`${id}-heading`} className="m-0 text-xl font-extrabold text-heading">{heading}</h2>
        {status}
      </div>
      {children}
    </section>
  );
}

export type CapacityTone = "primary" | "warning" | "neutral" | "success";
const BAR: Record<CapacityTone, string> = { primary: "bg-linear-90 from-primary to-primary-dark", warning: "bg-accent-gold", neutral: "bg-text-muted", success: "bg-success" };

/** The big number with its words, the bar and its legend. The words carry every number; the bar only repeats them. */
export function CapacitySummary({
  value,
  label,
  percent,
  tone = "primary",
  legend,
  legendEnd,
  note,
}: {
  value: string | null;
  label: string;
  /** 0-100; null hides the bar (no seat limit). */
  percent: number | null;
  tone?: CapacityTone;
  legend?: string | null;
  legendEnd?: string | null;
  /** An extra line, such as "Only 2 of 20 places left" (amber). */
  note?: string | null;
}) {
  return (
    <div>
      <p className="m-0 flex flex-wrap items-baseline gap-2">
        {value !== null ? <span className="text-[2.75rem] leading-none font-extrabold text-heading">{value}</span> : null}
        <span className={cn("font-semibold text-text", value === null ? "text-xl font-extrabold text-heading" : "text-[0.9375rem]")}>{label}</span>
      </p>
      {percent !== null ? (
        <span aria-hidden="true" className="mt-3 flex h-2 overflow-hidden rounded-pill bg-divider">
          <span className={cn("rounded-pill", BAR[tone])} style={{ width: `${Math.max(2, percent)}%` }} />
        </span>
      ) : null}
      {legend || legendEnd ? (
        <p className="m-0 mt-2 flex flex-wrap justify-between gap-x-3 text-[0.78125rem] text-text-muted">
          <span>{legend}</span>
          {legendEnd ? <span>{legendEnd}</span> : null}
        </p>
      ) : null}
      {note ? <p className="m-0 mt-2 text-sm font-bold text-warning">{note}</p> : null}
    </div>
  );
}

/** The amber "Closes …" line, with a clock icon so it does not rely on colour. */
export function DeadlineNotice({ children }: { children: ReactNode }) {
  return (
    <p className="m-0 flex items-center gap-2.5 rounded-[14px] border border-accent-gold bg-warning-surface px-3.5 py-3 text-[0.84375rem] font-semibold text-warning">
      <ClockIcon className="size-4.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

const PRIMARY =
  "inline-flex items-center justify-center gap-2.5 rounded-[14px] px-5 text-base font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring motion-reduce:transition-none";
const ENABLED = "bg-linear-90 from-primary to-primary-dark text-on-primary shadow-card hover:from-primary-dark hover:to-primary-navy";
const INACTIVE = "cursor-not-allowed bg-surface-muted text-text-muted";

/**
 * The one main action: a button, a link (View my registration) or a disabled button that still says why. A disabled action keeps
 * aria-disabled and focus, so screen-reader users can find the reason.
 */
export function PrimaryAction({
  label,
  onClick,
  href,
  disabled = false,
  busy = false,
  size = "lg",
  describedBy,
  fullWidth = true,
  className,
}: {
  label: string;
  onClick?: () => void;
  href?: string;
  disabled?: boolean;
  busy?: boolean;
  size?: "lg" | "md";
  describedBy?: string;
  fullWidth?: boolean;
  className?: string;
}) {
  const height = cn(size === "lg" ? "min-h-13" : "min-h-12", fullWidth && "w-full");
  if (href && !disabled) {
    return (
      <Link href={href} className={cn(PRIMARY, height, ENABLED, className)}>
        {label}
        <ArrowIcon className="size-4.5" />
      </Link>
    );
  }
  const inactive = disabled || busy;
  return (
    <button
      type="button"
      aria-disabled={inactive || undefined}
      aria-busy={busy || undefined}
      aria-describedby={describedBy}
      onClick={inactive ? undefined : onClick}
      className={cn(PRIMARY, height, disabled ? INACTIVE : ENABLED, busy && "opacity-80", className)}
    >
      {label}
      {disabled ? null : <ArrowIcon className="size-4.5" />}
    </button>
  );
}

/** The secondary action of the card (Follow). */
export const SECONDARY_ACTION =
  "inline-flex min-h-11.5 w-full items-center justify-center gap-2 rounded-[14px] border border-border-subtle bg-surface px-4 text-[0.90625rem] font-semibold text-primary-dark hover:bg-hover-tint focus-visible:outline-2 focus-visible:outline-focus-ring disabled:cursor-not-allowed disabled:opacity-60 aria-pressed:border-primary aria-pressed:bg-info-surface aria-pressed:font-bold";
