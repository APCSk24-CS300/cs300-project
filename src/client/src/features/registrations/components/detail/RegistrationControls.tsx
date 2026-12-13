"use client";

import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { DETAIL_STATUS_CONFIG, type DetailStatusKey } from "@/features/activity-discovery/config/statusConfig";
import { CapacitySummary, DeadlineNotice, PrimaryAction, RegistrationCard, type CapacityTone } from "@/features/activities/components/detail/RegistrationCard";
import { RegistrationStatusBadge } from "@/features/registrations/components/RegistrationBadges";
import type { RegisterAction } from "@/features/registrations/hooks/useRegisterAction";
import { daysUntil, isFewPlaces, type ActivityDetailPageModel, type RegistrationDecision } from "@/features/registrations/lib/activity-detail";
import { formatDay, formatTime } from "@/features/registrations/mappers/registration.format";
import type { Locale } from "@/i18n/config";
import { cn } from "@/libs/cn";

export const MY_REGISTRATIONS = "/student/registrations";

interface ControlProps {
  model: ActivityDetailPageModel;
  status: DetailStatusKey;
  decision: RegistrationDecision;
  action: RegisterAction;
  now: Date;
  /** Points the disabled action at the session hint, when sessions must be chosen. */
  hintId?: string;
}

/** The words and target of the one primary action, from the decision. */
export function usePrimaryAction({ model, decision, action }: Pick<ControlProps, "model" | "decision" | "action">): { label: string; href?: string; disabled: boolean } {
  const t = useTranslations("activityDetail.cta");
  const locale = useLocale() as Locale;
  if (action.busy) return { label: t("busy"), disabled: true };
  switch (decision.kind) {
    case "register":
      return { label: t("register"), disabled: !action.canSubmit };
    case "waitlist":
      return { label: t("waitlist"), disabled: false };
    case "mine":
      return { label: t("mine"), href: MY_REGISTRATIONS, disabled: false };
    case "upcoming":
      return { label: t("upcoming", { date: `${formatDay(model.opensAt, locale, false)}, ${formatTime(model.opensAt, locale)}` }), disabled: true };
    case "full":
      return { label: t("full"), disabled: true };
    case "closed":
      return { label: t("closed"), disabled: true };
    case "ended":
      return { label: t("ended"), disabled: true };
    case "ineligible":
      return { label: t("ineligible"), disabled: true };
    default:
      return { label: "", disabled: true };
  }
}

/** "Today", "Tomorrow" or "In N days" for the deadline. */
export function useRelativeDay() {
  const t = useTranslations("discovery.card.relative");
  return (moment: Date, now: Date): string => {
    const days = daysUntil(moment, now);
    return days <= 0 ? t("today") : days === 1 ? t("tomorrow") : t("inDays", { days });
  };
}

function useStatusLabel() {
  const t = useTranslations("activityDetail.status");
  const locale = useLocale() as Locale;
  return (status: DetailStatusKey, model: ActivityDetailPageModel): string => {
    switch (status) {
      case "few":
        return t("few", { count: model.placesLeft ?? 0 });
      case "waitlisted":
        return model.myRegistration?.queuePosition ? t("waitlistedAt", { position: String(model.myRegistration.queuePosition) }) : t("waitlisted");
      case "upcoming":
        return t("upcoming", { date: formatDay(model.opensAt, locale, false) });
      default:
        return t(status);
    }
  };
}

/** A status as a pill: on the dark hero (`hero`) or tinted on a white card. A dot and words, never colour alone. */
export function DetailStatusPill({ status, model, on, className }: { status: DetailStatusKey; model: ActivityDetailPageModel; on: "hero" | "card"; className?: string }) {
  const label = useStatusLabel();
  const config = DETAIL_STATUS_CONFIG[status];
  return (
    <span className={cn("inline-flex min-h-6.5 w-fit items-center gap-1.5 rounded-pill px-3 text-xs font-bold", on === "hero" ? cn(config.pill, "@4xl/detail:min-h-7.5 @4xl/detail:text-[0.8125rem]") : config.tint, className)}>
      <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", config.dot)} />
      {label(status, model)}
    </span>
  );
}

function capacityTone(status: DetailStatusKey): CapacityTone {
  if (status === "few") return "warning";
  if (status === "registered") return "success";
  if (status === "full" || status === "closed" || status === "past") return "neutral";
  return "primary";
}

const percentOf = (model: ActivityDetailPageModel) =>
  model.capacity === null ? null : model.capacity <= 0 ? 100 : Math.min(100, Math.round((model.registeredCount / model.capacity) * 100));

/** Where the card shows the deadline: not once registration has closed or the activity is over. */
const showsDeadline = (status: DetailStatusKey, model: ActivityDetailPageModel, now: Date) =>
  !["closed", "past", "cancelled"].includes(status) && model.closesAt.getTime() > now.getTime();

/** The desktop registration card. */
export function StudentRegistrationCard({ model, status, decision, action, now, hintId, follow }: ControlProps & { follow?: ReactNode }) {
  const t = useTranslations("activityDetail.card");
  const tPanel = useTranslations("registrations.panel");
  const locale = useLocale() as Locale;
  const relative = useRelativeDay();
  const primary = usePrimaryAction({ model, decision, action });
  const waiting = model.waitlistEnabled || model.waitlistCount > 0;
  const legend = waiting ? t("legend", { registered: model.registeredCount, waiting: model.waitlistCount }) : t("legendNoWait", { registered: model.registeredCount });
  return (
    <RegistrationCard heading={t("heading")} status={<DetailStatusPill status={status} model={model} on="card" />}>
      {model.capacity === null ? (
        <CapacitySummary value={null} label={t("noLimit")} percent={null} legend={legend} />
      ) : (
        <CapacitySummary
          value={String(model.placesLeft ?? 0)}
          label={t("available", { count: model.placesLeft ?? 0 })}
          percent={percentOf(model)}
          tone={capacityTone(status)}
          legend={legend}
          legendEnd={t("capacity", { count: model.capacity })}
          note={status === "few" || (status === "open" && isFewPlaces(model)) ? t("few", { left: model.placesLeft ?? 0, capacity: model.capacity }) : null}
        />
      )}
      {showsDeadline(status, model, now) ? (
        <DeadlineNotice>{t("closes", { date: formatDay(model.closesAt, locale, false), time: formatTime(model.closesAt, locale), relative: relative(model.closesAt, now).toLowerCase() })}</DeadlineNotice>
      ) : null}
      {decision.kind === "mine" ? (
        <p className="m-0 flex flex-wrap items-center gap-2 text-sm text-text">
          {tPanel("yours")} <RegistrationStatusBadge status={decision.status} queuePosition={decision.queuePosition} />
        </p>
      ) : null}
      <div className="flex flex-col gap-2.5">
        <PrimaryAction label={primary.label} href={primary.href} disabled={primary.disabled} busy={action.busy} onClick={action.start} describedBy={decision.kind === "register" && !action.canSubmit ? hintId : undefined} />
        {follow}
      </div>
      {model.eligibilityNotes && decision.kind !== "ineligible" ? (
        <>
          <span aria-hidden="true" className="h-px bg-divider" />
          <p className="m-0 text-[0.84375rem] leading-relaxed whitespace-pre-line text-text">{model.eligibilityNotes}</p>
        </>
      ) : null}
    </RegistrationCard>
  );
}

/**
 * The phone's registration bar, fixed to the bottom of the content (it stays in the flow, so it never covers the page) and clear of the
 * home indicator. Same decision, same action and dialogs as the card.
 */
export function MobileRegistrationBar({ model, status, decision, action, hintId }: ControlProps) {
  const t = useTranslations("activityDetail.card");
  const label = useStatusLabel();
  const primary = usePrimaryAction({ model, decision, action });
  const showPlaces = model.capacity !== null && (status === "open" || status === "few");
  return (
    <div
      role="region"
      aria-label={t("barLabel")}
      className="sticky bottom-0 z-30 -mx-4 mt-6 flex items-center @4xl/detail:hidden gap-3 border-t border-divider bg-surface px-4 pt-2.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] shadow-lg sm:-mx-6 sm:px-6 lg:mx-0 lg:rounded-t-2xl"
    >
      <div className="min-w-0 flex-1">
        {showPlaces ? (
          <>
            <p className="m-0 text-[0.78125rem] font-semibold text-text-muted">
              <span className="text-xl leading-tight font-extrabold text-heading">{model.placesLeft ?? 0}</span> {t("left", { count: model.placesLeft ?? 0 })}
            </p>
            <span aria-hidden="true" className="mt-1.5 flex h-1.25 overflow-hidden rounded-pill bg-divider">
              <span className={status === "few" ? "bg-accent-gold" : "bg-primary"} style={{ width: `${Math.max(2, percentOf(model) ?? 0)}%` }} />
            </span>
          </>
        ) : (
          <p className="m-0 text-sm font-bold break-words text-heading">{model.capacity === null && (status === "open" || status === "few") ? t("noLimit") : label(status, model)}</p>
        )}
      </div>
      <PrimaryAction
        size="md"
        fullWidth={false}
        className="max-w-[60%] shrink-0"
        label={primary.label}
        href={primary.href}
        disabled={primary.disabled}
        busy={action.busy}
        onClick={action.start}
        describedBy={decision.kind === "register" && !action.canSubmit ? hintId : undefined}
      />
    </div>
  );
}
