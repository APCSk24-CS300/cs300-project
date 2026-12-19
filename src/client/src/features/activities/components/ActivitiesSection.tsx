"use client";

import { useTranslations } from "next-intl";
import { useRef } from "react";
import { CalendarIcon } from "@/components/icons/CalendarIcon";
import { Container } from "@/components/ui/Container";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Section } from "@/components/ui/Section";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { ActivitiesSkeleton } from "@/features/activities/components/ActivitiesSkeleton";
import { ActivityGrid } from "@/features/activities/components/ActivityGrid";
import { useLandingActivities } from "@/features/activities/hooks/useLandingActivities";

export function ActivitiesSection() {
  const t = useTranslations("activities.section");
  const { status, data, refetch } = useLandingActivities();
  const headingRef = useRef<HTMLDivElement>(null);

  const announcement =
    status === "loading"
      ? t("loadingAnnouncement")
      : status === "empty"
        ? t("emptyAnnouncement")
        : status === "error"
          ? t("errorAnnouncement")
          : t("successAnnouncement");

  const handleRetry = () => {
    headingRef.current?.focus();
    refetch();
  };

  return (
    <Section id="activities" labelledBy="activities-heading">
      <Container className="reveal">
        <div ref={headingRef} tabIndex={-1}>
          <SectionHeader
            id="activities-heading"
            eyebrow={t("eyebrow")}
            title={t("title")}
            align="center"
          />
        </div>

        <div
          className="mt-10"
          aria-busy={status === "loading"}
          data-status={status}
        >
          <p className="sr-only" role="status" aria-live="polite">
            {announcement}
          </p>

          {status === "loading" ? <ActivitiesSkeleton /> : null}

          {status === "success" && data ? (
            <ActivityGrid activities={data} />
          ) : null}

          {status === "empty" ? (
            <EmptyState
              icon={<CalendarIcon className="size-10" />}
              title={t("empty.title")}
              description={t("empty.description")}
            />
          ) : null}

          {status === "error" ? (
            <ErrorState
              title={t("error.title")}
              description={t("error.description")}
              retryLabel={t("error.retryLabel")}
              onRetry={handleRetry}
            />
          ) : null}
        </div>
      </Container>
    </Section>
  );
}
