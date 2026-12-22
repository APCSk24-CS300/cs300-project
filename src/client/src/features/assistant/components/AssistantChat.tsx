"use client";

import { useMessages } from "next-intl";
import { useTranslations } from "next-intl";
import { useMessage } from "@/i18n/useMessage";
import { useEffect, useRef } from "react";
import { NavItemIcon } from "@/components/icons/NavIcons";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { ChatBubble } from "@/features/assistant/components/ChatBubble";
import { ChatMarkdown } from "@/features/assistant/components/ChatMarkdown";
import { RegistrationProposal } from "@/features/assistant/components/RegistrationProposal";
import type { ChatMessage, RegistrationOutcome } from "@/features/assistant/types/assistant";
import { ChatComposer } from "@/features/assistant/components/ChatComposer";
import { TypingIndicator } from "@/features/assistant/components/TypingIndicator";
import { useAssistantChat } from "@/features/assistant/hooks/useAssistantChat";
import { useAssistantQuota } from "@/features/assistant/hooks/useAssistantQuota";
import { LimitNotice } from "@/features/assistant/components/LimitNotice";
import { SourceList } from "@/features/assistant/components/SourceList";
import { UsageMeter } from "@/features/assistant/components/UsageMeter";
import { limitOf } from "@/features/assistant/mappers/assistant.mapper";
import { assistantService, type AssistantService } from "@/features/assistant/services/assistant.service";
import { Badge } from "@/components/ui/Badge";
import { useAuth } from "@/hooks/useAuth";
import { toUserMessage } from "@/libs/error-messages";

type AssistantChatProps = {
  /** Tests may pass a fake; otherwise the API client is used (MSW answers in mock mode). */
  service?: AssistantService;
};

/**
 * The AI Student Assistant (UC-06): empty (suggested questions), sending (placeholder answer),
 * error (message + retry) and success (the conversation) states.
 */
/** Proposed activities first (ticked), then the other activities the answer names (unticked), in one checklist. */
function AnswerChecklist({
  message,
  disabled,
  onDone,
  onDismiss,
}: {
  message: Extract<ChatMessage, { role: "assistant" }>;
  disabled: boolean;
  onDone: (outcomes: RegistrationOutcome[]) => void;
  onDismiss: () => void;
}) {
  const proposal = message.proposal ?? [];
  const proposedIds = proposal.map((a) => a.id);
  const all = [...proposal, ...(message.activities ?? []).filter((a) => !proposedIds.includes(a.id))];
  if (all.length === 0) return null;
  return (
    <RegistrationProposal
      activities={all}
      preselected={proposedIds}
      disabled={disabled}
      initialOutcomes={message.outcomes}
      initiallyDismissed={message.dismissed}
      onDone={onDone}
      onDismiss={onDismiss}
    />
  );
}

export function AssistantChat({ service }: AssistantChatProps) {
  const t = useTranslations("assistant.proposal");
  const content = useMessages().assistant.content;
  const tm = useMessage();
  const { user } = useAuth();
  const tu = useTranslations("assistant.usage");
  const chat = useAssistantChat(service, user?.id ?? null);
  const usage = useAssistantQuota(service ?? assistantService, user?.id ?? null);
  const endRef = useRef<HTMLDivElement>(null);
  const busy = chat.status === "sending";
  const limit = chat.status === "error" ? limitOf(chat.error) : null;
  const { refresh } = usage;

  // The bars change with every answer or refusal: read them again when one arrives.
  useEffect(() => {
    if (chat.status === "success" || chat.status === "error") refresh();
  }, [chat.messages.length, chat.status, refresh]);

  // Keep the newest message in view.
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [chat.messages.length, chat.status]);

  const hasConversation = chat.messages.length > 0 || chat.pendingText !== null;

  return (
    <>
      <PageHeader
        title={content.title}
        description={content.description}
        actions={
          hasConversation ? (
            <Button variant="white" size="sm" onClick={chat.reset}>
              {content.newChatLabel}
            </Button>
          ) : null
        }
      />
      <SurfaceCard className="flex flex-col gap-4 p-4 sm:p-6">
        {usage.quota ? <UsageMeter quota={usage.quota} /> : null}
        {/* role="log": new answers are announced without moving focus away from the question box. */}
        <div
          role="log"
          aria-label={content.logLabel}
          tabIndex={0}
          className="h-[min(60vh,560px)] overflow-y-auto rounded-xl pr-1"
        >
          {chat.status === "empty" ? (
            <EmptyState
              icon={<NavItemIcon id="assistant" className="size-10" />}
              title={content.emptyTitle}
              description={content.emptyDescription}
              className="h-full"
              action={
                <ul className="flex flex-wrap justify-center gap-2">
                  {Object.values(content.suggestions).map((question) => (
                    <li key={question}>
                      <Button variant="white" size="sm" onClick={() => chat.send(question)}>
                        {question}
                      </Button>
                    </li>
                  ))}
                </ul>
              }
            />
          ) : (
            <ol className="flex flex-col gap-4">
              {chat.messages.map((message) => (
                <ChatBubble
                  key={message.id}
                  role={message.role}
                  blocked={message.role === "assistant" && message.blocked}
                  footer={
                    message.role === "assistant" ? (
                      <>
                      {message.flagged ? <Badge tone="warning" withDot>{tu("flaggedLabel")}</Badge> : null}
                      {message.sources ? <SourceList sources={message.sources} /> : null}
                      <AnswerChecklist
                        message={message}
                        disabled={busy}
                        onDone={(outcomes) => {
                          chat.recordChecklist(message.id, { outcomes });
                          chat.send(t("followUp", { count: outcomes.length }), outcomes);
                        }}
                        onDismiss={() => chat.recordChecklist(message.id, { dismissed: true })}
                      />
                      </>
                    ) : null
                  }
                >
                  {message.role === "assistant" ? <ChatMarkdown text={message.text} /> : message.text}
                </ChatBubble>
              ))}
              {chat.pendingText !== null ? (
                <ChatBubble role="user" notSent={chat.status === "error"}>
                  {chat.pendingText}
                </ChatBubble>
              ) : null}
              {busy ? <TypingIndicator /> : null}
            </ol>
          )}
          <div ref={endRef} />
        </div>

        {limit ? <LimitNotice limit={limit} /> : null}
        {chat.status === "error" && !limit ? (
          <Alert variant="error" title={content.errorTitle}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-col gap-1">
                {chat.pendingOutcomes.some((o) => o.outcome !== "failed") ? <p>{content.registeredSummaryFailed}</p> : null}
                <p>{tm(toUserMessage(chat.error, "aiChat"))}</p>
              </div>
              <Button size="sm" onClick={chat.retry}>
                {content.retryLabel}
              </Button>
            </div>
          </Alert>
        ) : null}

        <ChatComposer onSend={chat.send} busy={busy} />

        <div className="flex flex-col gap-1 text-xs text-text-muted">
          <p>{content.privacyNotice}</p>
          <p>{content.accuracyNotice}</p>
        </div>
      </SurfaceCard>
    </>
  );
}
