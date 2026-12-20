"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/Button";
import { ChatBubble } from "@/features/assistant/components/ChatBubble";
import { ChatComposer } from "@/features/assistant/components/ChatComposer";
import { ChatMarkdown } from "@/features/assistant/components/ChatMarkdown";
import { assistantService } from "@/features/assistant/services/assistant.service";
import type { ChatMessage } from "@/features/assistant/types/assistant";
import type { ManagerTrainingScoresReport } from "@/features/manager-reports/types/manager-reports";

/** Gives the manager's AI chat aggregate report facts only; no student-level records leave the report service. */
export function ManagerTrainingScoreAssistant({ report }: { report: ManagerTrainingScoresReport }) {
  const t = useTranslations("managerReports.view");
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pending, setPending] = useState<{ text: string; failed: boolean } | null>(null);
  const busy = pending !== null && !pending.failed;
  const { scored, incomplete, unavailable, noRecords, notAssessed, confirmedZero } = report.coverage;
  const context = JSON.stringify({
    report: "aggregate training-score report",
    period: report.period,
    verifiedAwards: report.verifiedAwards,
    coverage: { scored, confirmedZero, incomplete, unavailable, noRecords, notAssessed },
    distribution: report.distribution,
  });

  async function ask(text: string) {
    const question = text.trim();
    if (!question || busy) return;
    setPending({ text: question, failed: false });
    try {
      const reply = await assistantService.ask(
        `Use this aggregate report as data for the question below. Do not infer individual student details.\n${context}\n\nQuestion: ${question}`,
        messages,
      );
      const id = messages.reduce((max, message) => Math.max(max, Number(message.id.slice(1)) + 1 || 0), 0);
      setMessages((current) => [
        ...current,
        { id: `m${id}`, role: "user", text: question },
        { id: `m${id + 1}`, role: "assistant", text: reply.text, blocked: reply.blocked, signature: reply.signature,
          activities: reply.activities, ...(reply.proposal ? { proposal: reply.proposal } : {}) },
      ]);
      setPending(null);
    } catch {
      setPending({ text: question, failed: true });
    }
  }

  return (
    <section className="rounded-xl border border-divider bg-surface p-4" aria-label={t("aiTitle")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-semibold text-heading">{t("aiTitle")}</h3>
          <p className="text-sm text-text-muted">{t("aiDescription")}</p>
        </div>
        <Button variant="white" size="sm" onClick={() => setOpen((value) => !value)}>
          {open ? t("aiClose") : t("aiOpen")}
        </Button>
      </div>
      {open ? (
        <div className="mt-4 flex flex-col gap-3">
          {messages.length > 0 ? (
            <ol className="flex max-h-80 flex-col gap-3 overflow-y-auto" aria-label={t("aiConversationLabel")}>
              {messages.map((message) => (
                <ChatBubble key={message.id} role={message.role} blocked={message.role === "assistant" && message.blocked}>
                  {message.role === "assistant" ? <ChatMarkdown text={message.text} /> : message.text}
                </ChatBubble>
              ))}
            </ol>
          ) : null}
          {pending?.failed ? (
            <div role="alert" className="flex items-center justify-between gap-3 text-sm text-danger">
              <span>{t("aiError")}</span>
              <Button variant="white" size="sm" onClick={() => void ask(pending.text)}>{t("aiRetry")}</Button>
            </div>
          ) : null}
          <ChatComposer onSend={(text) => void ask(text)} busy={busy} />
          <p className="text-xs text-text-muted">{t("aiAdvisory")}</p>
        </div>
      ) : null}
    </section>
  );
}
