import Link from "next/link";
import { useTranslations } from "next-intl";
import { LinkPending } from "@/components/ui/progress/LinkPending";
import { cn } from "@/libs/cn";

type LogoProps = {
  variant?: "default" | "light";
  href?: string;
  className?: string;
  onClick?: React.MouseEventHandler<HTMLAnchorElement>;
};

export function Logo({
  variant = "default",
  href = "/",
  className,
  onClick,
}: LogoProps) {
  const t = useTranslations("shell");
  return (
    <Link
      href={href}
      onClick={onClick}
      aria-label={t("home")}
      className={cn(
        "inline-flex items-baseline text-xl font-extrabold tracking-tight",
        className,
      )}
    >
      <span className="font-serif italic text-accent-gold">my</span>
      <span className={variant === "light" ? "text-on-primary" : "text-primary"}>
        HCMUS
      </span>
      <LinkPending />
    </Link>
  );
}
