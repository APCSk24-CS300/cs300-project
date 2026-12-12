import { useTranslations } from "next-intl";
import Image from "next/image";
import { ArrowRightIcon } from "@/components/icons/ArrowRightIcon";
import { SERVICE_CARD_CLASSES } from "@/features/services/components/card-styles";
import { cn } from "@/libs/cn";

/** What a card needs. A card without `href` is a picture only (guest preview). */
export type ServiceCardData = {
  id: string;
  name: string;
  description?: string | null;
  href?: string;
  icon: { src: string; alt: string };
};

type ServiceCardProps = {
  service: ServiceCardData;
  /** Locked cards are hidden from assistive tech and cannot be focused or clicked. */
  locked?: boolean;
  /** Show the description line (hub page) or keep the compact landing look. */
  showDescription?: boolean;
};

/** One university service. Unlocked cards with an href open the service in a new tab. */
export function ServiceCard({ service, locked = false, showDescription = false }: ServiceCardProps) {
  const t = useTranslations("services.hub");
  const content = (
    <>
      <span className="flex size-12 shrink-0 items-center justify-center self-start overflow-hidden rounded-xl bg-guide-gradient-to">
        <Image
          src={service.icon.src}
          alt={service.icon.alt}
          width={48}
          height={48}
          className="size-12 object-cover"
        />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="line-clamp-2 break-words text-base font-semibold text-text">
          {service.name}
        </span>
        {showDescription && service.description ? (
          <span className="line-clamp-2 break-words text-sm text-text-muted">
            {service.description}
          </span>
        ) : null}
        <span className="mt-auto inline-flex items-center gap-1 pt-1 text-xs font-medium text-primary">
          {t("accessLabel")}
          <ArrowRightIcon aria-hidden="true" className="size-3.5" />
        </span>
      </span>
    </>
  );

  if (locked || !service.href) {
    return (
      <div
        aria-hidden="true"
        inert
        className={cn(SERVICE_CARD_CLASSES, "pointer-events-none select-none opacity-75")}
      >
        {content}
      </div>
    );
  }

  return (
    <a
      href={service.href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${service.name} (${t("externalLinkLabel")})`}
      className={cn(
        SERVICE_CARD_CLASSES,
        "lift hover:border-primary/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
      )}
    >
      {content}
    </a>
  );
}
