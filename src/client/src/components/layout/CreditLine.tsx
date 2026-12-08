import { useTranslations } from "next-intl";
import { cn } from "@/libs/cn";

/** The group credit in a footer. Left out of print. */
export function CreditLine({ className }: { className?: string }) {
  const t = useTranslations("shell");
  return <p className={cn("print:hidden", className)}>{t("creditLine")}</p>;
}
