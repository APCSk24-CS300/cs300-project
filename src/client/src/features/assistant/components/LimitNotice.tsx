import { useLocale, useTranslations } from "next-intl";
import { Alert } from "@/components/ui/Alert";
import type { Locale } from "@/i18n/config";
import { formatResetTime } from "@/features/assistant/components/UsageMeter";
import type { AssistantLimit } from "@/features/assistant/types/assistant";

/** Why the question was not answered: the assistant is paused for the student (FR-020) or a usage bar is full (FR-017). */
export function LimitNotice({ limit }: { limit: AssistantLimit }) {
  const t = useTranslations("assistant.usage");
  const locale = useLocale() as Locale;
  if (limit.kind === "paused") {
    return (
      <Alert variant="warning" title={t("pausedTitle")}>
        {limit.resumesAt ? t("pausedUntil", { time: formatResetTime(limit.resumesAt, locale) }) : t("pausedNoEnd")}
      </Alert>
    );
  }
  const bar = limit.bar === "5h" ? t("fiveHour") : t("week");
  return (
    <Alert variant="warning" title={t("fullTitle", { bar })}>
      {limit.resetsAt ? t("fullUntil", { time: formatResetTime(limit.resetsAt, locale) }) : t("fullNoTime")}
    </Alert>
  );
}
