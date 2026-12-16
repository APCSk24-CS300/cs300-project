import { useMessages, useTranslations } from "next-intl";
import { Button } from "@/components/ui/Button";
import { Container } from "@/components/ui/Container";
import { Logo } from "@/components/layout/Logo";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { useLandingContent } from "@/features/landing/hooks/useLandingContent";
import type { Messages } from "@/i18n/messages";

export type HelpPageTopic = keyof Messages["helpPages"];

function HelpSection({
  id,
  title,
  body,
  items,
}: {
  id: string;
  title: string;
  body: string;
  items: readonly string[];
}) {
  return (
    <section aria-labelledby={`${id}-heading`} className="py-7 first:pt-0">
      <h2 id={`${id}-heading`} className="text-xl font-bold tracking-tight text-heading">
        {title}
      </h2>
      <p className="mt-3 max-w-3xl text-sm leading-7 text-text">{body}</p>
      {items.length > 0 ? (
        <ul className="mt-4 grid gap-3 sm:grid-cols-2">
          {items.map((item) => (
            <li key={item} className="rounded-xl border border-divider bg-surface-muted px-4 py-3 text-sm leading-6 text-text">
              {item}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

export function HelpPage({ topic }: { topic: HelpPageTopic }) {
  const messages = useMessages() as Messages;
  const content = messages.helpPages[topic];
  const { footer } = useLandingContent();
  const shell = useTranslations("shell");
  const common = useTranslations("common");

  return (
    <div className="flex min-h-screen flex-col bg-page">
      <header className="border-b border-divider bg-surface">
        <Container className="flex h-16 items-center justify-between gap-4">
          <Logo href="/" />
          <Button href="/login" size="sm">
            {shell("logIn")}
          </Button>
        </Container>
      </header>
      <main className="flex-1 pb-12">
        <Container className="pt-12">
          <p className="text-sm font-semibold uppercase tracking-[0.14em] text-primary">{content.eyebrow}</p>
          <h1 className="mt-3 max-w-3xl text-3xl font-extrabold leading-tight tracking-display text-heading md:text-[2.625rem]">
            {content.title}
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-7 text-text-muted">{content.intro}</p>
        </Container>
        <Container className="mt-10">
          <SurfaceCard className="p-6 sm:p-8">
            <div className="divide-y divide-divider">
              {content.sections.map((section, index) => (
                <HelpSection key={section.title} id={`${topic}-section-${index}`} {...section} />
              ))}
            </div>
          </SurfaceCard>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button href="/" variant="outline">
              {common("back")}
            </Button>
            <Button href="/login">{shell("logIn")}</Button>
          </div>
        </Container>
      </main>
      <SiteFooter content={footer} />
    </div>
  );
}
