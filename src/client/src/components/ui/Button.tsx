import Link from "next/link";
import type {
  ButtonHTMLAttributes,
  MouseEventHandler,
  ReactNode,
} from "react";
import { cn } from "@/libs/cn";
import { LinkPending } from "@/components/ui/progress/LinkPending";

export type ButtonVariant = "primary" | "secondary" | "outline" | "white" | "ghost" | "danger" | "dangerOutline" | "activity" | "activitySelected";
type ButtonSize = "sm" | "md" | "lg";

type ButtonProps = {
  variant?: ButtonVariant;
  size?: ButtonSize;
  href?: string;
  isLoading?: boolean;
  showLoadingSpinner?: boolean;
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

export const buttonVariantClasses: Record<ButtonVariant, string> = {
  primary:
    "bg-primary text-on-primary shadow-sm hover:bg-primary-dark hover:shadow-card disabled:hover:bg-primary disabled:hover:shadow-sm",
  secondary:
    "bg-primary-dark text-on-primary shadow-sm hover:bg-primary disabled:hover:bg-primary-dark",
  outline:
    "border border-border bg-surface text-heading shadow-xs hover:bg-surface-muted hover:border-border-strong disabled:hover:bg-surface",
  white:
    "bg-surface text-primary shadow-card ring-1 ring-inset ring-divider hover:bg-guide-gradient-to disabled:hover:bg-surface",
  ghost:
    "bg-transparent text-text hover:bg-hover-tint disabled:hover:bg-transparent",
  danger:
    "bg-danger text-on-primary shadow-sm hover:bg-danger/90 disabled:hover:bg-danger",
  dangerOutline:
    "border border-danger bg-surface text-danger shadow-xs hover:bg-danger/10 disabled:hover:bg-surface",
  activity:
    "border-2 border-primary bg-surface text-primary hover:bg-guide-gradient-to disabled:opacity-100 disabled:hover:bg-surface",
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
  showLoadingSpinner = true,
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
  const shouldShowSpinner = isLoading && showLoadingSpinner;
  const classes = cn(
    "inline-flex min-w-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl font-semibold transition-[color,background-color,border-color,box-shadow,outline-offset,scale] active:scale-[0.97] disabled:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:cursor-not-allowed disabled:opacity-55 disabled:shadow-none",
    buttonVariantClasses[variant],
    sizeClasses[size],
    // Anchors the spinner, which sits in the padding so the button keeps its width while pending.
    shouldShowSpinner && !leftIcon && "relative",
    className,
  );

  const content = (
    <>
      {shouldShowSpinner ? (
        <span
          aria-hidden="true"
          className={cn(
            "animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none",
            leftIcon ? "size-4" : "absolute left-1 size-3.5",
          )}
        />
      ) : (
        leftIcon
      )}
      <span>{children}</span>
      {shouldShowSpinner && rightIcon ? (
        <span aria-hidden="true" className="invisible inline-flex">
          {rightIcon}
        </span>
      ) : (
        rightIcon
      )}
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
        <LinkPending />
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
