import { useMessages } from "next-intl";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/Badge";
import { cn } from "@/libs/cn";

type ChatBubbleProps = {
  role: "user" | "assistant";
  children: ReactNode;
  /** A refused question: the fixed refusal is shown with a label. */
  blocked?: boolean;
  /** A question that failed to send. */
  notSent?: boolean;
  /** Shown under the bubble, e.g. the activity cards of an answer. */
  footer?: ReactNode;
};

/** One message. User messages sit on the right in the primary colour; the assistant's on the left. */
export function ChatBubble({ role, children, blocked = false, notSent = false, footer }: ChatBubbleProps) {
  const content = useMessages().assistant.content;
  const isUser = role === "user";
  return (
    <li className={cn("flex animate-fade-up flex-col gap-1", isUser ? "items-end" : "items-start")}>
      <span className="sr-only">{isUser ? content.youLabel : content.assistantLabel}:</span>
      <div
        className={cn(
          "max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-4 py-3 text-[0.9375rem] leading-relaxed sm:max-w-[75%]",
          isUser ? "rounded-br-md bg-primary text-on-primary" : "rounded-bl-md bg-surface-muted text-text",
          notSent && "opacity-70",
        )}
      >
        {children}
      </div>
      {blocked ? <Badge tone="warning" withDot>{content.blockedLabel}</Badge> : null}
      {notSent ? <Badge tone="neutral" withDot>{content.notSentLabel}</Badge> : null}
      {footer}
    </li>
  );
}
