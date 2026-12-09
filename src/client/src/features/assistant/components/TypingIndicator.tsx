import { useMessages } from "next-intl";

/** Loading state of an answer: Messenger-style "typing" bubble with three dots that jump one after another. */
export function TypingIndicator() {
  const content = useMessages().assistant.content;
  return (
    <li className="flex animate-fade-up items-start">
      <div
        role="status"
        aria-busy="true"
        className="flex items-center gap-1 rounded-2xl rounded-bl-md bg-surface-muted px-4 py-3.5"
      >
        <span className="sr-only">{content.typingLabel}</span>
        {[0, 1, 2].map((dot) => (
          <span
            key={dot}
            aria-hidden="true"
            className="size-2 animate-typing-bounce rounded-full bg-text-muted motion-reduce:animate-none"
            style={{ animationDelay: `${dot * 160}ms` }}
          />
        ))}
      </div>
    </li>
  );
}
