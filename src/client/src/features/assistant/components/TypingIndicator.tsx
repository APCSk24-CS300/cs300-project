import { Skeleton } from "@/components/ui/Skeleton";
import { ASSISTANT_CONTENT } from "@/features/assistant/config/content";

/** Loading state of an answer: a placeholder bubble the size of a short reply, so the layout stays put. */
export function TypingIndicator() {
  return (
    <li className="flex items-start">
      <div role="status" aria-busy="true" className="flex w-56 flex-col gap-2 rounded-2xl rounded-bl-md bg-surface-muted px-4 py-3">
        <span className="sr-only">{ASSISTANT_CONTENT.typingLabel}</span>
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-2/3" />
      </div>
    </li>
  );
}
