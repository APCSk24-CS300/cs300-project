"use client";

import { useLayoutEffect, useRef, type InputHTMLAttributes } from "react";
import { groupDigits, ungroup } from "@/features/admin-ai/components/console";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> & {
  /** The plain value, without spaces ("1000000"). */
  value: string;
  onChange: (value: string) => void;
  decimal?: boolean;
};

/**
 * A number field that shows its digits in groups of three ("1 000 000") while the value stays plain. The caret keeps
 * its place among the digits as the spaces move. Text, not type="number", since a number field cannot show spaces.
 */
export function GroupedNumberInput({ value, onChange, decimal = false, ...rest }: Props) {
  const ref = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null);

  useLayoutEffect(() => {
    const input = ref.current;
    if (!input || caret.current === null || document.activeElement !== input) return;
    let seen = 0;
    let at = 0;
    while (at < input.value.length && seen < caret.current) {
      if (!/\s/.test(input.value[at]!)) seen += 1;
      at += 1;
    }
    input.setSelectionRange(at, at);
    caret.current = null;
  }, [value]);

  return (
    <input
      {...rest}
      ref={ref}
      type="text"
      inputMode={decimal ? "decimal" : "numeric"}
      autoComplete="off"
      value={groupDigits(value, " ")}
      onChange={(event) => {
        const typed = event.target.value;
        const end = event.target.selectionStart ?? typed.length;
        caret.current = ungroup(typed.slice(0, end)).length;
        onChange(ungroup(typed));
      }}
    />
  );
}
