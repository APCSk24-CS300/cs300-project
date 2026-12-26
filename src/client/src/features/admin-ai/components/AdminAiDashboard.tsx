"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { ActionToast } from "@/components/ui/ActionToast";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import { cn } from "@/libs/cn";
import { toUserMessage } from "@/libs/error-messages";
import { AISettingsForm } from "@/features/admin-ai/components/AISettingsForm";
import { AssistantStatusCard } from "@/features/admin-ai/components/AssistantStatusCard";
import { BudgetPanel } from "@/features/admin-ai/components/BudgetPanel";
import { TopicBreakdown } from "@/features/admin-ai/components/TopicBreakdown";
import { TrendChart, fillDays } from "@/features/admin-ai/components/TrendChart";
import { UsageSummary } from "@/features/admin-ai/components/UsageSummary";
import { UserQuotaPanel } from "@/features/admin-ai/components/UserQuotaPanel";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { adminAiService, type AdminAiService } from "@/features/admin-ai/services/admin-ai.service";

/**
 * specs/003 US3 (T050, T051): the AI monitoring console for administrators. A status bar (on/off, model, window, last
 * read, refresh), the 30-day metric strip, traffic and budget, how questions ended and what they were about, then the
 * controls: settings and one user's limits. The page is for watching; changing limits is rare, so the controls stay
 * folded behind one button and open only when asked. The on/off switch
 * lives in the status bar, apart from the number settings, so it is seen at once and never saved by accident.
 */
export function AdminAiDashboard({ service = adminAiService }: { service?: AdminAiService }) {
  const t = useTranslations("adminAi");
  const [toast, setToast] = useState("");
  const [controlsOpen, setControlsOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const usage = useAsyncResource(async () => {
    const [summary, days, topics, outcomes, topUsers] = await Promise.all([
      service.getSummary(), service.getSeries("day"), service.getSeries("topic"), service.getSeries("outcome"), service.getTopUsers()]);
    return { summary, days, topics, outcomes, topUsers, at: new Date() };
  }, []);
  const settings = useAsyncResource(() => service.getSettings(), []);
  // The last figures stay on screen while a refresh loads (React's "store information from previous renders" pattern).
  const [last, setLast] = useState<typeof usage.data>(null);
  if (usage.status === "success" && usage.data !== last) setLast(usage.data);

  if (usage.status === "forbidden") return <ForbiddenView dashboardHref="/admin/dashboard" />;

  const values = settings.status === "success" && settings.data ? settings.data.settings : null;
  const alert = values ? Number(values["ai.budget_alert_percent"]) : NaN;
  const data = usage.status === "success" ? usage.data : usage.status === "loading" ? last : null;
  const filled = data ? fillDays(data.days) : [];

  return (
    <div className="flex flex-col gap-4">
      {values ? (
        <AssistantStatusCard
          enabled={String(values["ai.enabled"]) !== "false"}
          model={typeof values["ai.model.chat"] === "string" ? values["ai.model.chat"] : undefined}
          refreshedAt={data?.at ?? null}
          refreshing={usage.status === "loading"}
          onRefresh={usage.retry}
          service={service}
          onSaved={setToast}
        />
      ) : null}
      {usage.status === "loading" && !last ? <LoadingState label={t("loading")} /> : null}
      {usage.status === "error" ? <ErrorState title={t("loadFailed")} description={toUserMessage(usage.error, "load")} onRetry={usage.retry} /> : null}
      {data ? (
        <>
          <UsageSummary summary={data.summary} days={filled} />
          <div className="grid gap-4 lg:grid-cols-3">
            <TrendChart points={data.days} filled={filled} />
            <BudgetPanel summary={data.summary} alertPercent={Number.isFinite(alert) ? alert : undefined} />
          </div>
          <TopicBreakdown topics={data.topics} outcomes={data.outcomes} topUsers={data.topUsers} />
        </>
      ) : null}
      {values ? (
        <section aria-labelledby="ai-controls" className="mt-2 flex flex-col gap-3">
          <h2 id="ai-controls" className="sr-only">{t("controlsTitle")}</h2>
          <button
            type="button"
            aria-expanded={controlsOpen}
            aria-controls="ai-controls-body"
            onClick={() => setControlsOpen((open) => !open)}
            className="group flex w-full items-center gap-3 rounded-xl border border-divider bg-surface px-4 py-3 text-left transition-colors hover:bg-hover-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true" className={cn("size-4 shrink-0 text-text-muted transition-transform motion-reduce:transition-none", controlsOpen && "rotate-90")}>
              <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="flex min-w-0 flex-1 items-center gap-2 text-[0.9375rem] font-semibold text-heading">
              {t("controlsTitle")}
              {dirty ? <span className="rounded-pill bg-warning-surface px-2 py-0.5 text-[0.6875rem] font-semibold text-warning">{t("unsavedBadge")}</span> : null}
            </span>
            <span className="hidden shrink-0 text-[0.8125rem] font-semibold text-primary-bright sm:inline">{controlsOpen ? t("controlsClose") : t("controlsOpen")}</span>
          </button>
          <div id="ai-controls-body" hidden={!controlsOpen} className="flex flex-col gap-4">
            <AISettingsForm settings={values} service={service} onDirtyChange={setDirty} onSaved={(m) => { setToast(m); usage.retry(); settings.retry(); }} />
            <UserQuotaPanel service={service} onSaved={setToast} />
          </div>
        </section>
      ) : null}
      {settings.status === "error" ? <ErrorState className="min-h-0" title={t("loadFailed")} description={toUserMessage(settings.error, "load")} onRetry={settings.retry} /> : null}
      {toast ? <ActionToast message={toast} onDismiss={() => setToast("")} /> : null}
    </div>
  );
}
