import { useTranslations } from "next-intl";
import { useMessage } from "@/i18n/useMessage";
import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from "react";
import { cn } from "@/libs/cn";

type FieldControlProps = {
  id?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
  "aria-required"?: boolean;
};

type FormFieldProps = {
  label: string;
  /** Shows "Required" or "Optional" next to the label (NFR-USA-05). */
  required?: boolean;
  /** Hide the Required/Optional label suffix (e.g. for search/filter controls). */
  hideRequirementBadge?: boolean;
  /** Typography scale: "default" preserves existing forms; "comfortable" uses 15px labels; "auth" uses 14px semibold + error icon. */
  size?: "default" | "comfortable" | "auth";
  hint?: string;
  error?: string;
  /** The single input/select/textarea element. Receives id + aria wiring. */
  children: ReactElement<FieldControlProps>;
  className?: string;
  id?: string;
  /** Extra content under the control (e.g. a retry button). */
  footer?: ReactNode;
};

export function FormField({
  label,
  required = false,
  hideRequirementBadge = false,
  size = "default",
  hint,
  error,
  children,
  className,
  id,
  footer,
}: FormFieldProps) {
  const t = useTranslations("common");
  const tm = useMessage();
  const autoId = useId();
  const controlId = id ?? children.props.id ?? `field-${autoId}`;
  const hintId = hint ? `${controlId}-hint` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  const comfortable = size === "comfortable";

  const control = isValidElement(children)
    ? cloneElement(children, {
        id: controlId,
        "aria-describedby": describedBy,
        "aria-invalid": error ? true : undefined,
        "aria-required": required || undefined,
      })
    : children;

  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <label
        htmlFor={controlId}
        className={cn(
          "flex items-baseline justify-between gap-3 font-semibold text-heading",
          comfortable ? "text-[0.9375rem]" : "text-sm",
        )}
      >
        <span>{label}</span>
        {hideRequirementBadge ? null : (
          <span className={cn("font-normal text-text-muted", comfortable ? "text-[0.8125rem]" : "text-xs")}>
            {required ? t("required") : t("optional")}
          </span>
        )}
      </label>
      {control}
      {hint ? (
        <p id={hintId} className={cn("text-text-muted", comfortable ? "text-sm" : "text-xs")}>
          {tm(hint)}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="flex items-start gap-1.5 text-sm text-danger">
          {size === "auth" ? (
            <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className="mt-0.5 size-4 shrink-0">
              <path d="M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Zm0 3.25a.75.75 0 0 1 .75.75v3a.75.75 0 0 1-1.5 0v-3A.75.75 0 0 1 8 4.75Zm0 6.5a.875.875 0 1 1 0-1.75.875.875 0 0 1 0 1.75Z" />
            </svg>
          ) : null}
          <span>{tm(error)}</span>
        </p>
      ) : null}
      {footer}
    </div>
  );
}
