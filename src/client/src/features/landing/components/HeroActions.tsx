"use client";

import { useLandingContent } from "@/features/landing/hooks/useLandingContent";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/hooks/useAuth";
import { getDashboardPath } from "@/libs/navigation";
import { scrollToSection } from "@/libs/scroll";

type HeroActionsProps = {
  activitiesHref: string;
};

export function HeroActions({ activitiesHref }: HeroActionsProps) {
  const { hero } = useLandingContent();
  const { user, isAuthenticated } = useAuth();
  const getStartedHref =
    isAuthenticated && user ? getDashboardPath(user.role) : "/login";

  if (activitiesHref.startsWith("#")) {
    const sectionId = activitiesHref.slice(1);

    return (
      <div className="mt-7 flex flex-col gap-3 sm:flex-row">
        <Button href={getStartedHref} variant="white" size="lg">
          {hero.primaryCta}
        </Button>
        <Button
          variant="secondary"
          size="lg"
          onClick={() => scrollToSection(sectionId)}
        >
          {hero.secondaryCta}
        </Button>
      </div>
    );
  }

  return (
    <div className="mt-7 flex flex-col gap-3 sm:flex-row">
      <Button href={getStartedHref} variant="white" size="lg">
        {hero.primaryCta}
      </Button>
      <Button href={activitiesHref} variant="secondary" size="lg">
        {hero.secondaryCta}
      </Button>
    </div>
  );
}
