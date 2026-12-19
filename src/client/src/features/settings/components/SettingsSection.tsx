import type { ReactNode } from "react";
import { SurfaceCard } from "@/components/ui/SurfaceCard";

/** One titled card of the Settings page; its id is the target of the section navigation. */
export function SettingsSection({ id, title, description, children }: { id: string; title: string; description?: string; children: ReactNode }) {
  const titleId = `${id}-heading`;
  return (
    <SurfaceCard className="p-6 sm:p-8">
      <section id={id} aria-labelledby={titleId} className="flex scroll-mt-[calc(var(--header-height)+2rem)] flex-col gap-6">
        <div>
          <h2 id={titleId} className="text-lg font-semibold text-heading">
            {title}
          </h2>
          {description ? <p className="mt-1 text-sm text-text-muted">{description}</p> : null}
        </div>
        {children}
      </section>
    </SurfaceCard>
  );
}
