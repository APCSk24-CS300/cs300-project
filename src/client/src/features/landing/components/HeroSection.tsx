import { useLandingContent } from "@/features/landing/hooks/useLandingContent";
import { Container } from "@/components/ui/Container";
import { HeroActions } from "@/features/landing/components/HeroActions";
import { HeroVisual } from "@/features/landing/components/HeroVisual";

export function HeroSection() {
  const { hero } = useLandingContent();
  return (
    <section
      id="home"
      aria-labelledby="hero-heading"
      tabIndex={-1}
      className="relative isolate flex min-h-[560px] scroll-mt-[calc(var(--header-height)+2rem)] items-center overflow-hidden pb-32 pt-36"
    >
      <HeroVisual
        src={hero.image.src}
        alt={hero.image.alt}
      />
      <Container className="relative">
        <div className="stagger max-w-xl lg:max-w-4xl">
        <h1
            id="hero-heading"
            className="text-4xl font-extrabold leading-tight tracking-tight text-hero-headline [text-shadow:4px_4px_1px_var(--color-hero-shadow)] sm:text-5xl lg:text-6xl"
          >
            {hero.headline}
          </h1>
          <p className="mt-3 max-w-md text-base leading-7 text-text sm:text-lg">
            {hero.subtitle}
          </p>
          <HeroActions activitiesHref={hero.activitiesHref} />
        </div>
      </Container>
    </section>
  );
}
