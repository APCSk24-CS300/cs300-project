"use client";

import { useState, type FormEvent, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/Button";
import { FormField } from "@/components/ui/FormField";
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
  const canSend = !busy && text.trim().length > 0;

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
      <FormField
        label={ASSISTANT_CONTENT.inputLabel}
        hint={ASSISTANT_CONTENT.inputHint}
        hideRequirementBadge
        className="flex-1"
      >
        <textarea
          rows={2}
          value={text}
          maxLength={CHAT_LIMITS.maxMessageLength}
          placeholder={ASSISTANT_CONTENT.inputPlaceholder}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={handleKeyDown}
          className={cn(inputClasses, "h-auto resize-none py-3")}
        />
      </FormField>
      <Button type="submit" disabled={!canSend} isLoading={busy} className="sm:mb-7">
        {busy ? ASSISTANT_CONTENT.sendingLabel : ASSISTANT_CONTENT.sendLabel}
      </Button>
    </form>
  );
}
