import Link from "next/link";
import { useTranslations } from "next-intl";
import { CopyrightYear } from "@/components/layout/CopyrightYear";
import { CreditLine } from "@/components/layout/CreditLine";
import { SchoolLogo } from "@/components/layout/SchoolLogo";
import { BRANDING } from "@/config/branding";
import { cn } from "@/libs/cn";

/** The small footer of pages without the landing footer: the signed-in shell and public detail pages. */
export function CompactFooter({ className, fullWidthOnDesktop = false }: { className?: string; fullWidthOnDesktop?: boolean }) {
  const t = useTranslations("shell");
  return (
    <footer className={cn("border-t border-divider text-xs text-text-muted", className)}>
      <div
        className={cn(
          "mx-auto flex w-full max-w-[1440px] flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-4 sm:px-6",
          fullWidthOnDesktop ? "lg:max-w-[1520px] lg:px-5 xl:px-6" : "lg:px-8",
        )}
      >
        <div className="flex items-center gap-2.5">
          <SchoolLogo className="border border-divider" />
          <span>{t("schoolName")}</span>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <p>
            © <CopyrightYear /> myHCMUS
          </p>
          <CreditLine />
          <Link href={BRANDING.aboutHref} className="inline-flex min-h-6 items-center font-semibold underline underline-offset-4 hover:text-heading print:hidden">
            {t("aboutLink")}
          </Link>
        </div>
      </div>
    </footer>
  );
}
