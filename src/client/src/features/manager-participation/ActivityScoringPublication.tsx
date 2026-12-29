"use client";

import { createTranslator } from "next-intl";
import { Button } from "@/components/ui/Button";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import en from "@/messages/en.json";
import vi from "@/messages/vi.json";
import type { ParticipationLocale } from "../participation-shared/locale";
import { attendanceApi } from "./attendance-api";

// UC18 owns publication. UC21 only reads the immutable binding and refreshes its proposal.
export function ActivityScoringPublication({ activityId, locale, onRefreshProposal }: {
  activityId: string;
  locale: ParticipationLocale;
  onRefreshProposal: () => void;
}) {
  const t = createTranslator({ locale, messages: locale === "vi" ? vi : en, namespace: "participationScoring" });
  const resource = useAsyncResource(() => attendanceApi.scoringOptions(activityId), [activityId]);
  const options = resource.data;
  const ownerNote = locale === "vi"
    ? "Cấu hình điểm được xác lập khi công bố hoạt động trong Quản lý hoạt động. Không công bố lại tại đây."
    : "Scoring is configured when the Activity is published in Activity Management. It cannot be republished here.";

  function reload() {
    resource.retry();
    onRefreshProposal();
  }

  return (
    <section className="space-y-1 rounded-lg border border-divider bg-surface-muted/30 px-4 py-3" aria-label={t("title")}>
      <h3 className="text-sm font-semibold text-text-muted">{locale === "vi" ? "Tiêu chí áp dụng" : "Applied criterion"}</h3>
      {resource.status === "loading" && <p role="status">{t("loading")}</p>}
      {resource.status === "forbidden" && <p>{t("forbidden")}</p>}
      {resource.status === "error" && <p role="alert">{t("lookupFailed")}</p>}
      {options?.state === "bound" && <p role="status" className="font-medium text-heading">{options.binding.mode === "required_numeric_base"
        ? options.ruleDisplay?.[locale]?.label && options.criterionCode
          ? `${options.criterionCode} – ${options.ruleDisplay[locale].label}`
          : (locale === "vi" ? "Chưa có tên tiêu chí" : "Criterion name unavailable")
        : t(options.binding.mode)}</p>}
      {options && options.state !== "available" && options.state !== "bound" && <p>{t(options.state)}</p>}
      {options && options.state !== "bound" && <p className="text-sm text-text-muted">{ownerNote}</p>}
      {resource.status !== "forbidden" && resource.status !== "loading" && (options?.state !== "bound" || (options.binding.mode === "required_numeric_base" && !options.ruleDisplay)) &&
        <Button type="button" size="sm" className="!rounded-md" variant="ghost" onClick={reload}>{t("reload")}</Button>}
    </section>
  );
}
