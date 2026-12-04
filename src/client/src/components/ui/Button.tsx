import Link from "next/link";
import type {
  ButtonHTMLAttributes,
  MouseEventHandler,
  ReactNode,
} from "react";
import { cn } from "@/libs/cn";

export type ButtonVariant = "primary" | "secondary" | "outline" | "white" | "ghost" | "danger" | "activity" | "activitySelected";
type ButtonSize = "sm" | "md" | "lg";

type ButtonProps = {
  variant?: ButtonVariant;
  size?: ButtonSize;
  href?: string;
  isLoading?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  children: ReactNode;
  className?: string;
  target?: string;
  rel?: string;
  onClick?: MouseEventHandler<HTMLElement>;
} & Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "children" | "className" | "onClick"
>;

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    "bg-primary text-on-primary shadow-sm hover:bg-primary-dark disabled:hover:bg-primary",
  secondary:
    "bg-primary-dark text-on-primary shadow-sm hover:bg-primary disabled:hover:bg-primary-dark",
  outline:
    "border border-border bg-surface text-heading shadow-xs hover:bg-surface-muted hover:border-border-strong disabled:hover:bg-surface",
  white:
    "bg-surface text-primary shadow-card hover:bg-guide-gradient-to disabled:hover:bg-surface",
  ghost:
    "bg-transparent text-text hover:bg-hover-tint disabled:hover:bg-transparent",
  danger:
    "bg-danger text-on-primary shadow-sm hover:bg-danger/90 disabled:hover:bg-danger",
  activity:
    "border-2 border-primary bg-white text-primary hover:bg-guide-gradient-to disabled:opacity-100 disabled:hover:bg-white",
  activitySelected:
    "border-2 border-primary bg-primary text-on-primary hover:bg-primary-dark disabled:opacity-100 disabled:hover:bg-primary",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "min-h-11 px-4 text-sm",
  md: "min-h-11 px-6 text-sm",
  lg: "min-h-12 px-8 text-base",
};

export function Button({
  variant = "primary",
  size = "md",
  href,
  isLoading = false,
  leftIcon,
  rightIcon,
  children,
  className,
  target,
  rel,
  onClick,
  disabled,
  type = "button",
  ...rest
}: ButtonProps) {
  const isDisabled = Boolean(disabled) || isLoading;
  const classes = cn(
    "inline-flex min-w-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-pill font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none",
    variantClasses[variant],
    sizeClasses[size],
    className,
  );

  const content = (
    <>
      {isLoading ? (
        <span
          aria-hidden="true"
          className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none"
        />
      ) : (
        leftIcon
      )}
      <span>{children}</span>
      {!isLoading && rightIcon}
    </>
  );

  if (href && !isDisabled) {
    return (
      <Link
        href={href}
        className={classes}
        target={target}
        rel={rel}
        onClick={onClick as MouseEventHandler<HTMLAnchorElement>}
        aria-busy={isLoading || undefined}
      >
        {content}
      </Link>
    );
  }

  if (href) {
    return (
      <span
        className={classes}
        aria-disabled="true"
        aria-busy={isLoading || undefined}
      >
        {content}
      </span>
    );
  }

  return (
    <button
      {...rest}
      type={type}
      disabled={isDisabled}
      onClick={onClick as MouseEventHandler<HTMLButtonElement>}
      aria-busy={isLoading || undefined}
      className={classes}
    >
      {content}
    </button>
  );
}
