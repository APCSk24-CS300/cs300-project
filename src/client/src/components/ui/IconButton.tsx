import type { Icon } from "@phosphor-icons/react";
import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/libs/cn";
import { buttonVariantClasses, type ButtonVariant } from "@/components/ui/Button";

type IconButtonVariant = Extract<ButtonVariant, "primary" | "outline" | "ghost" | "dangerOutline">;
type IconButtonSize = "sm" | "md";

const sizeClasses: Record<IconButtonSize, string> = {
  sm: "size-9",
  md: "size-11",
};

type IconButtonProps = {
  /** Accessible name, also shown as the hover tooltip (the button has no visible label). */
  label: string;
  icon: Icon;
  variant?: IconButtonVariant;
  size?: IconButtonSize;
  isLoading?: boolean;
  className?: string;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "className" | "aria-label" | "title">;

/** A compact square button whose action is shown by an icon only; `label` carries the accessible name. */
export function IconButton({
  label,
  icon: IconComponent,
  variant = "outline",
  size = "sm",
  isLoading = false,
  disabled,
  className,
  type = "button",
  ...rest
}: IconButtonProps) {
  const isDisabled = Boolean(disabled) || isLoading;
  return (
    <button
      {...rest}
      type={type}
      aria-label={label}
      title={label}
      disabled={isDisabled}
      aria-busy={isLoading || undefined}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-xl transition-[color,background-color,border-color,box-shadow,outline-offset,scale] active:scale-[0.97] disabled:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:cursor-not-allowed disabled:opacity-55 disabled:shadow-none",
        buttonVariantClasses[variant],
        sizeClasses[size],
        className,
      )}
    >
      {isLoading ? (
        <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none" />
      ) : (
        <IconComponent size={18} weight="bold" aria-hidden="true" />
      )}
    </button>
  );
}
