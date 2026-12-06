"use client";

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
import { ASSISTANT_CONTENT } from "@/features/assistant/config/content";
import { useAssistantChat } from "@/features/assistant/hooks/useAssistantChat";
import type { AssistantService } from "@/features/assistant/services/assistant.service";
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
  const { user } = useAuth();
  const chat = useAssistantChat(service, user?.id ?? null);
  const endRef = useRef<HTMLDivElement>(null);
  const busy = chat.status === "sending";

  // Keep the newest message in view.
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [chat.messages.length, chat.status]);

  const hasConversation = chat.messages.length > 0 || chat.pendingText !== null;

  return (
    <>
      <PageHeader
        title={ASSISTANT_CONTENT.title}
        description={ASSISTANT_CONTENT.description}
        actions={
          hasConversation ? (
            <Button variant="white" size="sm" onClick={chat.reset}>
              {ASSISTANT_CONTENT.newChatLabel}
            </Button>
          ) : null
        }
      />
      <SurfaceCard className="flex flex-col gap-4 p-4 sm:p-6">
        {/* role="log": new answers are announced without moving focus away from the question box. */}
        <div
          role="log"
          aria-label={ASSISTANT_CONTENT.logLabel}
          tabIndex={0}
          className="h-[min(60vh,560px)] overflow-y-auto rounded-xl pr-1"
        >
          {chat.status === "empty" ? (
            <EmptyState
              icon={<NavItemIcon id="assistant" className="size-10" />}
              title={ASSISTANT_CONTENT.emptyTitle}
              description={ASSISTANT_CONTENT.emptyDescription}
              className="h-full"
              action={
                <ul className="flex flex-wrap justify-center gap-2">
                  {ASSISTANT_CONTENT.suggestions.map((question) => (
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
                      <AnswerChecklist
                        message={message}
                        disabled={busy}
                        onDone={(outcomes) => {
                          chat.recordChecklist(message.id, { outcomes });
                          chat.send(ASSISTANT_CONTENT.proposalFollowUp(outcomes.length), outcomes);
                        }}
                        onDismiss={() => chat.recordChecklist(message.id, { dismissed: true })}
                      />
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

        {chat.status === "error" ? (
          <Alert variant="error" title={ASSISTANT_CONTENT.errorTitle}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p>{toUserMessage(chat.error, "aiChat")}</p>
              <Button size="sm" onClick={chat.retry}>
                {ASSISTANT_CONTENT.retryLabel}
              </Button>
            </div>
          </Alert>
        ) : null}

        <ChatComposer onSend={chat.send} busy={busy} />

        <div className="flex flex-col gap-1 text-xs text-text-muted">
          <p>{ASSISTANT_CONTENT.privacyNotice}</p>
          <p>{ASSISTANT_CONTENT.accuracyNotice}</p>
        </div>
      </SurfaceCard>
    </>
  );
}
