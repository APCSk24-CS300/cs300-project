"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { ActionToast } from "@/components/ui/ActionToast";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { toUserMessage } from "@/libs/error-messages";
import { AISettingsForm } from "@/features/admin-ai/components/AISettingsForm";
import { AssistantStatusCard } from "@/features/admin-ai/components/AssistantStatusCard";
import { TopicBreakdown } from "@/features/admin-ai/components/TopicBreakdown";
import { TrendChart } from "@/features/admin-ai/components/TrendChart";
import { UsageSummary } from "@/features/admin-ai/components/UsageSummary";
import { UserQuotaPanel } from "@/features/admin-ai/components/UserQuotaPanel";
import { adminAiService, type AdminAiService } from "@/features/admin-ai/services/admin-ai.service";

/**
 * specs/003 US3 (T050, T051): AI usage over the last 30 days, settings and per-user limits for administrators. The
 * assistant's on/off state comes first, apart from the number settings, so it is seen at once and never saved by accident.
 */
export function AdminAiDashboard({ service = adminAiService }: { service?: AdminAiService }) {
  const t = useTranslations("adminAi");
  const [toast, setToast] = useState("");
  const usage = useAsyncResource(async () => {
    const [summary, days, topics, outcomes, topUsers] = await Promise.all([
      service.getSummary(), service.getSeries("day"), service.getSeries("topic"), service.getSeries("outcome"), service.getTopUsers()]);
    return { summary, days, topics, outcomes, topUsers };
  }, []);
  const settings = useAsyncResource(() => service.getSettings(), []);

  if (usage.status === "forbidden") return <ForbiddenView dashboardHref="/admin/dashboard" />;

  return (
    <div className="flex flex-col gap-6">
      {settings.status === "success" && settings.data ? (
        <AssistantStatusCard enabled={String(settings.data.settings["ai.enabled"]) !== "false"} service={service} onSaved={setToast} />
      ) : null}
      {usage.status === "loading" ? <LoadingState label={t("loading")} /> : null}
      {usage.status === "error" ? <ErrorState title={t("loadFailed")} description={toUserMessage(usage.error, "load")} onRetry={usage.retry} /> : null}
      {usage.status === "success" && usage.data ? (
        <>
          <UsageSummary summary={usage.data.summary} />
          <TrendChart points={usage.data.days} />
          <TopicBreakdown topics={usage.data.topics} outcomes={usage.data.outcomes} topUsers={usage.data.topUsers} />
        </>
      ) : null}
      {settings.status === "success" && settings.data ? (
        <>
          <AISettingsForm settings={settings.data.settings} service={service} onSaved={(m) => { setToast(m); usage.retry(); }} />
          <UserQuotaPanel service={service} onSaved={setToast} />
        </>
      ) : null}
      {settings.status === "error" ? <ErrorState className="min-h-0" title={t("loadFailed")} description={toUserMessage(settings.error, "load")} onRetry={settings.retry} /> : null}
      {toast ? <ActionToast message={toast} onDismiss={() => setToast("")} /> : null}
    </div>
  );
}
