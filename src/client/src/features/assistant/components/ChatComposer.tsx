"use client";

import { useMessages } from "next-intl";
import { useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react";
import { inputClasses } from "@/components/ui/TextInput";
import { CHAT_LIMITS } from "@/features/assistant/types/assistant";
import { cn } from "@/libs/cn";

type ChatComposerProps = {
  onSend: (text: string) => void;
  /** Optional smaller cap when the caller adds trusted context to the outgoing message. */
  maxLength?: number;
  /** An answer is on its way: typing stays possible, sending waits. */
  busy: boolean;
};

/** The question box. Enter sends, Shift + Enter adds a line; IME composition (Vietnamese input) is never cut off. */
export function ChatComposer({ onSend, busy, maxLength = CHAT_LIMITS.maxMessageLength }: ChatComposerProps) {
  const content = useMessages().assistant.content;
  const [text, setText] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const canSend = !busy && text.trim().length > 0;

  // One line tall, the same height as the send button; grows with the text up to the CSS max height, then scrolls.
  useLayoutEffect(() => {
    const box = textareaRef.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight + box.offsetHeight - box.clientHeight}px`;
  }, [text]);

  function submit() {
    if (!canSend) return;
    onSend(text);
    setText("");
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submit();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex items-end gap-2">
      {/* No visible label: the placeholder says what to type; screen readers get the label through aria-label. */}
      <div className="flex-1">
        <textarea
          ref={textareaRef}
          aria-label={content.inputLabel}
          rows={1}
          value={text}
          maxLength={maxLength}
          placeholder={content.inputPlaceholder}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={handleKeyDown}
          className={cn(inputClasses, "block max-h-40 resize-none py-2.5 leading-6")}
        />
      </div>
      {/* Messenger-style send: a filled paper airplane. The icon has no text, so the name comes from aria-label. */}
      <button
        type="submit"
        disabled={!canSend}
        aria-label={busy ? content.sendingLabel : content.sendLabel}
        title={content.sendLabel}
        className={cn(
          "inline-flex size-11 shrink-0 items-center justify-center rounded-full text-primary",
          "transition-[color,background-color,scale,opacity] hover:bg-hover-tint active:scale-90",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
          "disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:active:scale-100",
        )}
      >
        <PaperPlaneTiltIcon aria-hidden="true" weight="fill" className="size-6" />
      </button>
    </form>
  );
}
