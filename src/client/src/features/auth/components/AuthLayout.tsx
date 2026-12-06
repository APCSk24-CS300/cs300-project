import Image from "next/image";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { CopyrightYear } from "@/components/layout/CopyrightYear";
import { CreditLine } from "@/components/layout/CreditLine";
import { LanguageSwitcher } from "@/components/layout/LanguageSwitcher";
import { SchoolLogo } from "@/components/layout/SchoolLogo";
import { BRANDING } from "@/config/branding";
import { ArrowLeftIcon } from "@/components/icons/NavIcons";

type AuthLayoutProps = {
  title: string;
  subtitle?: string;
  showBackLink?: boolean;
  children: ReactNode;
};

const VALUE_POINTS = [
  {
    id: "discover",

    icon: (
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.75} aria-hidden="true" className="size-4.5">
        <rect x="2.5" y="3.75" width="15" height="13.75" rx="2" />
        <path strokeLinecap="round" d="M6.5 2v3.5M13.5 2v3.5M2.5 8h15" />
      </svg>
    ),
  },
  {
    id: "score",

    icon: (
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.75} aria-hidden="true" className="size-4.5">
        <path strokeLinecap="round" strokeLinejoin="round" d="m10 2.5 2.2 4.46 4.92.72-3.56 3.47.84 4.9L10 13.73l-4.4 2.32.84-4.9-3.56-3.47 4.92-.72L10 2.5Z" />
      </svg>
    ),
  },
  {
    id: "register",

    icon: (
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.75} aria-hidden="true" className="size-4.5">
        <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 10.5 9.5 12.5 13 8.5M4.5 3.5h11a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 15V5a1.5 1.5 0 0 1 1.5-1.5Z" />
      </svg>
    ),
  },
] as const;

/** Shared two-panel authentication layout (brand panel + centered form card). */
export function AuthLayout({ title, subtitle, showBackLink = true, children }: AuthLayoutProps) {
  const tAuthLayout = useTranslations("auth.layout");
  const t = useTranslations("shell");
  const tLayout = useTranslations("auth.layout");
  return (
    <main className="flex min-h-screen flex-col bg-page lg:flex-row">
      {/* Brand panel */}
      <section
        aria-label={tAuthLayout("brandPanel")}
        className="relative flex w-full shrink-0 flex-col justify-between overflow-hidden bg-primary-navy px-6 py-6 text-on-primary lg:w-[46%] lg:px-12 lg:py-10"
      >
        <Image
          src="/images/hcmus-campus.png"
          alt=""
          fill
          priority
          sizes="(max-width: 1024px) 100vw, 46vw"
          className="object-cover object-center"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-br from-auth-overlay-from to-auth-overlay-to"
        />

        <div className="relative z-10">
          {/* The logo is drawn for a light plate, in both themes. */}
          <div className="inline-flex rounded-xl bg-on-primary px-3.5 py-2 shadow-xs">
            <Image
              src="/images/logo.svg"
              alt={tAuthLayout("logoAlt")}
              width={140}
              height={35}
              priority
              className="h-auto w-[132px]"
            />
          </div>
          <p className="mt-4 max-w-md text-lg font-medium leading-snug text-on-primary lg:mt-10 lg:text-2xl lg:font-semibold">
            {tAuthLayout("tagline")}
          </p>
        </div>

        <ul className="relative z-10 hidden flex-col gap-3.5 lg:flex">
          {VALUE_POINTS.map((item) => (
            <li key={item.id} className="flex items-center gap-3 text-[0.9375rem] text-on-primary/95">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-on-primary/15 text-accent-gold">
                {item.icon}
              </span>
              <span>{tLayout(item.id)}</span>
            </li>
          ))}
        </ul>

        <p className="relative z-10 hidden text-xs text-on-primary/80 lg:block">
          © <CopyrightYear /> VNU-HCMUS
        </p>
      </section>

      {/* Form panel */}
      <section className="flex flex-1 flex-col px-5 py-6 sm:px-8 lg:px-12 lg:py-10">
        <div className="flex items-center justify-between gap-3">
        {showBackLink ? (
          <div>
            <Link
              href="/"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-medium text-text-muted transition-colors hover:text-primary"
            >
              <ArrowLeftIcon className="size-4" />
              <span>{tAuthLayout("backHome")}</span>
            </Link>
          </div>
        ) : null}
          <LanguageSwitcher className="ml-auto" />
        </div>

        <div className="my-auto flex w-full flex-col items-center py-6">
          <div className="w-full max-w-[420px] rounded-[var(--radius-auth-card)] border border-border-subtle bg-surface p-6 shadow-[var(--shadow-auth-card)] sm:p-8">
            <header className="mb-6">
              <SchoolLogo className="mb-4 border border-divider" />
              <h1 className="text-2xl font-bold tracking-tight text-heading">{title}</h1>
              {subtitle ? <p className="mt-1.5 text-sm text-text-muted">{subtitle}</p> : null}
            </header>
            {children}
          </div>
        </div>

        <footer className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-xs text-text-muted">
          <CreditLine />
          <Link href={BRANDING.aboutHref} className="inline-flex min-h-6 items-center font-semibold underline underline-offset-4 hover:text-heading print:hidden">
            {t("aboutLink")}
          </Link>
        </footer>
      </section>
    </main>
  );
}
