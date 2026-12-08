"use client";

import { useTranslations } from "next-intl";
import { forwardRef, useState, type ReactNode } from "react";
import { cn } from "@/libs/cn";
import { authInputClasses, inputClasses, type TextInputProps } from "@/components/ui/TextInput";

function EyeIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.75} aria-hidden="true" className="size-5">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M2.25 10s2.75-5.25 7.75-5.25S17.75 10 17.75 10 15 15.25 10 15.25 2.25 10 2.25 10Z"
      />
      <circle cx="10" cy="10" r="2.25" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.75} aria-hidden="true" className="size-5">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M3 3l14 14M8.4 8.5a2.25 2.25 0 0 0 3.1 3.1M6.2 6.3C4.05 7.55 2.25 10 2.25 10s2.75 5.25 7.75 5.25c1.58 0 2.96-.42 4.1-1.08M12.35 5.15A7.6 7.6 0 0 0 10 4.75C5 4.75 2.25 10 2.25 10"
      />
    </svg>
  );
}

type PasswordInputProps = Omit<TextInputProps, "type"> & {
  variant?: "default" | "auth";
  leftIcon?: ReactNode;
};

export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(function PasswordInput(
  { className, variant = "default", leftIcon, ...rest },
  ref,
) {
  const t = useTranslations("ui");
  const [visible, setVisible] = useState(false);
  const base = variant === "auth" ? authInputClasses : inputClasses;

  return (
    <div className="relative">
      {leftIcon ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-text-muted"
        >
          {leftIcon}
        </span>
      ) : null}
      <input
        ref={ref}
        type={visible ? "text" : "password"}
        className={cn(base, leftIcon ? "pl-10 pr-12" : "pr-12", className)}
        {...rest}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-pressed={visible}
        aria-label={visible ? t("hidePassword") : t("showPassword")}
        className="absolute inset-y-0 right-1 my-auto flex size-10 items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-hover-tint hover:text-heading"
      >
        {visible ? <EyeOffIcon /> : <EyeIcon />}
      </button>
    </div>
  );
});
