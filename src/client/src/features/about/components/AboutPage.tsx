import { useMessages, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Logo } from "@/components/layout/Logo";
import { SchoolLogo } from "@/components/layout/SchoolLogo";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { Button } from "@/components/ui/Button";
import { Container } from "@/components/ui/Container";
import { Section } from "@/components/ui/Section";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { buildAboutContent } from "@/features/about/config/content";
import { useLandingContent } from "@/features/landing/hooks/useLandingContent";

function AboutSection({ id, heading, children }: { id: string; heading: string; children: ReactNode }) {
  return (
    <Section id={id} labelledBy={`${id}-heading`} className="py-8">
      <Container className="flex flex-col gap-5">
        <h2 id={`${id}-heading`} className="text-2xl font-bold tracking-tight text-heading">
          {heading}
        </h2>
        {children}
      </Container>
    </Section>
  );
}

function CardList({ items }: { items: readonly { id: string; title: string; text: string }[] }) {
  return (
    <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((item) => (
        <li key={item.id} className="flex">
          <SurfaceCard className="w-full p-5">
            <h3 className="text-base font-semibold text-heading">{item.title}</h3>
            <p className="mt-1.5 text-sm leading-6 text-text-muted">{item.text}</p>
          </SurfaceCard>
        </li>
      ))}
    </ul>
  );
}

/** The public "About Us" page. */
export function AboutPage() {
  const content = buildAboutContent(useMessages().about);
  const { purpose, features, team, build } = content;
  const { footer } = useLandingContent();
  const tShell = useTranslations("shell");
  return (
    <div className="flex min-h-screen flex-col bg-page">
      <header className="border-b border-divider bg-surface">
        <Container className="flex h-16 items-center justify-between gap-4">
          <Logo href="/" />
          <Button href="/login" size="sm">
            {tShell("logIn")}
          </Button>
        </Container>
      </header>
      <main className="flex-1 pb-8">
        <Container className="pb-2 pt-12">
          <h1 className="text-3xl font-extrabold leading-tight tracking-display text-heading md:text-[2.625rem]">{content.title}</h1>
          <p className="mt-3 max-w-2xl text-base leading-7 text-text-muted">{content.lead}</p>
        </Container>
        <AboutSection id="purpose" heading={purpose.heading}>
          <p className="max-w-2xl text-sm leading-6 text-text">{purpose.text}</p>
          <CardList items={purpose.audiences} />
        </AboutSection>
        <AboutSection id="features" heading={features.heading}>
          <CardList items={features.items} />
        </AboutSection>
        <AboutSection id="team" heading={team.heading}>
          <div className="flex flex-wrap items-center gap-4">
            <SchoolLogo className="border border-divider" />
            <div>
              <p className="text-sm font-semibold text-heading">{tShell("schoolName")}</p>
              <p className="text-sm text-text-muted">{team.text}</p>
            </div>
          </div>
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {team.members.map((member) => (
              <li key={member.name} className="flex">
                <SurfaceCard className="w-full p-5">
                  <p className="text-base font-semibold text-heading">{member.name}</p>
                  <p className="mt-1 text-sm text-text-muted">{member.role}</p>
                </SurfaceCard>
              </li>
            ))}
          </ul>
        </AboutSection>
        <AboutSection id="build" heading={build.heading}>
          <CardList items={build.items} />
        </AboutSection>
      </main>
      <SiteFooter content={footer} />
    </div>
  );
}
