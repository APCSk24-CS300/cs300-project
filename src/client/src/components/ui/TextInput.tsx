import { forwardRef, type InputHTMLAttributes, type ReactNode } from "react";
import { cn } from "@/libs/cn";

export const inputClasses =
  "h-12 w-full rounded-2xl border-2 border-border bg-surface px-4 text-base text-heading shadow-xs outline-none transition-[border-color,box-shadow,outline-offset] placeholder:text-placeholder hover:border-border-strong focus:border-primary focus:shadow-card aria-[invalid=true]:border-danger disabled:cursor-not-allowed disabled:opacity-60";

export const authInputClasses =
  "h-11 w-full rounded-xl border border-border-subtle bg-surface px-3.5 text-[0.9375rem] text-heading outline-none transition-colors placeholder:text-placeholder hover:border-border-strong focus:border-primary focus:ring-2 focus:ring-primary/15 aria-[invalid=true]:border-danger disabled:cursor-not-allowed disabled:opacity-60";

export type TextInputProps = InputHTMLAttributes<HTMLInputElement> & {
  variant?: "default" | "auth";
  leftIcon?: ReactNode;
};

export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(function TextInput(
  { className, type = "text", variant = "default", leftIcon, ...rest },
  ref,
) {
  const base = variant === "auth" ? authInputClasses : inputClasses;
  if (!leftIcon) {
    return <input ref={ref} type={type} className={cn(base, className)} {...rest} />;
  }
  return (
    <div className="relative">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-text-muted"
      >
        {leftIcon}
      </span>
      <input ref={ref} type={type} className={cn(base, "pl-10", className)} {...rest} />
    </div>
  );
});
