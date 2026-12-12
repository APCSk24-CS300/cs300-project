import { useLandingContent } from "@/features/landing/hooks/useLandingContent";
import { Container } from "@/components/ui/Container";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { FeatureCard } from "@/features/landing/components/FeatureCard";

export function HighlightsSection() {
  const { highlightsContent, highlights } = useLandingContent();
  return (
    <section
      id="about"
      aria-labelledby="highlights-heading"
      tabIndex={-1}
      className="relative z-10 -mt-16 scroll-mt-[calc(var(--header-height)+2rem)] pb-16"
    >
      <Container>
        <SurfaceCard className="animate-fade-up px-6 py-10 shadow-lg sm:px-10 lg:px-12 lg:py-12">
          <SectionHeader
            id="highlights-heading"
            eyebrow={highlightsContent.eyebrow}
            title={highlightsContent.title}
            description={highlightsContent.description}
            align="split"
          />
          <div className="stagger mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-3 lg:gap-10">
            {highlights.map((highlight) => (
              <FeatureCard key={highlight.id} highlight={highlight} />
            ))}
          </div>
        </SurfaceCard>
      </Container>
    </section>
  );
}
