import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeftIcon } from "@/components/icons/NavIcons";

type PageHeaderProps = {
  title: string;
  description?: string;
  actions?: ReactNode;
  backHref?: string;
  backLabel?: string;
};

/** The one page-title pattern used by every protected screen. */
export function PageHeader({ title, description, actions, backHref, backLabel = "Back" }: PageHeaderProps) {
  return (
    <div className="mb-6 flex flex-col gap-3">
      {backHref ? (
        <div>
          <Link
            href={backHref}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-text-muted transition-colors hover:text-primary"
          >
            <ArrowLeftIcon className="size-4" />
            <span>{backLabel}</span>
          </Link>
        </div>
      ) : null}
      {/* Actions sit on the description line (or the title line when there is no description), centred on it. */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-[28px] font-bold leading-tight tracking-tight text-heading sm:text-[32px]">{title}</h1>
        {actions && !description ? <div className="flex flex-wrap items-center gap-3">{actions}</div> : null}
      </div>
      {description ? (
        <div className="-mt-1.5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[15px] leading-relaxed text-text-muted">{description}</p>
          {/* Negative margin: a tall button stays centred on the line without pushing the description down. */}
          {actions ? <div className="flex flex-wrap items-center gap-3 sm:-my-2">{actions}</div> : null}
        </div>
      ) : null}
    </div>
  );
}
