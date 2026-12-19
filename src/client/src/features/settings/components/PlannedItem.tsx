import { useTranslations } from "next-intl";
import { ComingSoonBadge } from "@/components/ui/ComingSoonBadge";

export interface Planned {
  name: string;
  detail: string;
}

/** Preferences that are not built yet: text only, so there is nothing to operate (FR-021). */
export function PlannedList({ items }: { items: Planned[] }) {
  const t = useTranslations("settings.planned");
  return (
    <ul className="flex flex-col gap-3">
      {items.map((item) => (
        <li key={item.name} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-2xl border border-dashed border-border-subtle px-4 py-3.5">
          <div className="min-w-0">
            <p className="text-[0.9375rem] font-semibold text-heading">{item.name}</p>
            <p className="mt-0.5 text-sm text-text-muted">{item.detail}</p>
          </div>
          <span className="flex">
            <ComingSoonBadge />
            <span className="sr-only">{t("unavailable")}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
