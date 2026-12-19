import { useTranslations } from "next-intl";
import { SERVICE_GRID_CLASSES } from "@/features/services/components/card-styles";
import { cn } from "@/libs/cn";
import { ServiceCard } from "@/features/services/components/ServiceCard";
import type { UniversityService } from "@/features/services/types/service";

type ServiceGridProps = {
  services: UniversityService[];
  showDescription?: boolean;
};

/** Responsive grid of clickable service cards (1 column on phones, up to 3 on desktop). */
export function ServiceGrid({ services, showDescription = false }: ServiceGridProps) {
  const t = useTranslations("services.grid");
  return (
    <ul className={cn("stagger", SERVICE_GRID_CLASSES)} aria-label={t("label")}>
      {services.map((service) => (
        <li key={service.id} className="flex min-w-0">
          <ServiceCard service={service} showDescription={showDescription} />
        </li>
      ))}
    </ul>
  );
}
