"use client";

import { useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/Button";
import { inputClasses } from "@/components/ui/TextInput";
import { ASSISTANT_CONTENT } from "@/features/assistant/config/content";
import { CHAT_LIMITS } from "@/features/assistant/types/assistant";
import { cn } from "@/libs/cn";

type ChatComposerProps = {
  onSend: (text: string) => void;
  /** An answer is on its way: typing stays possible, sending waits. */
  busy: boolean;
};

/** The question box. Enter sends, Shift + Enter adds a line; IME composition (Vietnamese input) is never cut off. */
export function ChatComposer({ onSend, busy }: ChatComposerProps) {
  const [text, setText] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const canSend = !busy && text.trim().length > 0;

  // One line tall, the same height as the Send button; grows with the text up to the CSS max height, then scrolls.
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
    <form onSubmit={handleSubmit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
      {/* No visible label: the placeholder says what to type; screen readers get the label through aria-label. */}
      <div className="flex-1">
        <textarea
          ref={textareaRef}
          aria-label={ASSISTANT_CONTENT.inputLabel}
          rows={1}
          value={text}
          maxLength={CHAT_LIMITS.maxMessageLength}
          placeholder={ASSISTANT_CONTENT.inputPlaceholder}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={handleKeyDown}
          className={cn(inputClasses, "block max-h-40 resize-none py-2.5 leading-6")}
        />
      </div>
      <Button type="submit" size="lg" disabled={!canSend} isLoading={busy}>
        {busy ? ASSISTANT_CONTENT.sendingLabel : ASSISTANT_CONTENT.sendLabel}
      </Button>
    </form>
  );
}
