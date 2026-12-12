import { useMessages } from "next-intl";
import { Skeleton } from "@/components/ui/Skeleton";

/** Loading state of an answer: Messenger-style "typing" bubble with three dots that jump one after another. */
export function TypingIndicator() {
  const content = useMessages().assistant.content;
  return (
    <li className="flex items-start">
      <div role="status" aria-busy="true" className="flex w-56 flex-col gap-2 rounded-2xl rounded-bl-md bg-surface-muted px-4 py-3">
        <span className="sr-only">{content.typingLabel}</span>
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-2/3" />
      </div>
    </li>
  );
}
