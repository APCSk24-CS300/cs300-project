import { useTranslations } from "next-intl";
import { Container } from "@/components/ui/Container";
import { CopyrightYear } from "@/components/layout/CopyrightYear";
import { CreditLine } from "@/components/layout/CreditLine";
import { Logo } from "@/components/layout/Logo";
import { SchoolLogo } from "@/components/layout/SchoolLogo";
import type { FooterContent } from "@/types/site";

type SiteFooterProps = {
  content: FooterContent;
};

export function SiteFooter({ content }: SiteFooterProps) {
  const t = useTranslations("shell");
  return (
    <footer
      id="contact"
      aria-labelledby="footer-heading"
      className="scroll-mt-[calc(var(--header-height)+2rem)] bg-primary-dark text-on-primary"
    >
      <h2 id="footer-heading" className="sr-only">
        {t("contactHeading")}
      </h2>
      <Container className="grid gap-10 py-14 md:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <Logo variant="light" />
          <p className="mt-4 max-w-xs text-sm leading-6 text-on-primary/75">
            {content.brandDescription}
          </p>
          <div className="mt-5 flex items-center gap-3">
            <SchoolLogo />
            <span className="text-sm text-on-primary/85">{t("schoolName")}</span>
          </div>
        </div>

        <div>
          <h3 className="text-sm font-semibold uppercase tracking-[0.14em] text-on-primary/75">
            {content.contactHeading}
          </h3>
          <address className="mt-4 space-y-3 text-sm not-italic leading-6 text-on-primary/85">
            <p>{content.address}</p>
            <p className="space-y-1">
              {content.phones.map((phone) => (
                <a
                  key={phone}
                  href={`tel:${phone.replace(/[^\d+]/g, "")}`}
                  className="block underline-offset-4 hover:underline"
                >
                  {phone}
                </a>
              ))}
            </p>
            <a
              href={`mailto:${content.email}`}
              className="inline-block underline-offset-4 hover:underline"
            >
              {content.email}
            </a>
          </address>
        </div>

        <div>
          <h3 className="text-sm font-semibold uppercase tracking-[0.14em] text-on-primary/75">
            {content.quickLinksHeading}
          </h3>
          <ul className="mt-4 space-y-2 text-sm text-on-primary/85">
            {content.quickLinks.map((link) => (
              <li key={link.id}>
                <a
                  href={link.href}
                  className="underline-offset-4 hover:underline"
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </Container>

      <div className="border-t border-on-primary/15">
        <Container className="flex flex-wrap justify-between gap-x-6 gap-y-1.5 py-5 text-xs text-on-primary/75">
          <p>
            © <CopyrightYear /> {content.copyrightLabel}
          </p>
          <CreditLine />
        </Container>
      </div>
    </footer>
  );
}
