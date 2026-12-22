import { useLocale, useTranslations } from "next-intl";
import { INTL_TAG, TIME_ZONE, type Locale } from "@/i18n/config";
import { cn } from "@/libs/cn";
import type { AssistantQuota, UsageBar } from "@/features/assistant/types/assistant";

/** A bar turns amber from this share of its limit (design 7.5, tasks T043). */
export const WARN_AT = 0.8;

/** Reset times in Vietnam time, like every other time in the app. */
export function formatResetTime(value: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(INTL_TAG[locale], {
    timeZone: TIME_ZONE, weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(value);
}

function Meter({ label, bar, locale }: { label: string; bar: UsageBar; locale: Locale }) {
  const t = useTranslations("assistant.usage");
  const share = bar.limit > 0 ? Math.min(1, bar.used / bar.limit) : 1;
  const percent = Math.round(share * 100);
  const warn = share >= WARN_AT;
  return (
    <div className="flex min-w-[10rem] flex-1 flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-semibold text-heading">{label}</span>
        <span className={cn("tabular-nums", warn ? "font-semibold text-warning" : "text-text-muted")}>{t("percent", { percent })}</span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={t("percent", { percent })}
        className="h-2 overflow-hidden rounded-pill bg-surface-muted"
      >
        <div className={cn("h-full rounded-pill", warn ? "bg-warning" : "bg-primary")} style={{ width: `${percent}%` }} />
      </div>
      <span className="text-xs text-text-muted">
        {bar.resetsAt ? t("resetsAt", { time: formatResetTime(bar.resetsAt, locale) }) : t("notStarted")}
      </span>
    </div>
  );
}

/** Both usage bars in the chat header (FR-018): units used of the limit, amber from 80 %, and when each resets. */
export function UsageMeter({ quota }: { quota: AssistantQuota }) {
  const t = useTranslations("assistant.usage");
  const locale = useLocale() as Locale;
  return (
    <section aria-label={t("label")} className="flex flex-wrap gap-4 rounded-xl border border-divider bg-surface px-4 py-3">
      <Meter label={t("fiveHour")} bar={quota.fiveHour} locale={locale} />
      <Meter label={t("week")} bar={quota.week} locale={locale} />
    </section>
  );
}
