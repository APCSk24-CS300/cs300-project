import Link from "next/link";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { ArrowLeftIcon } from "@/components/icons/NavIcons";
import { LinkPending } from "@/components/ui/progress/LinkPending";

type PageHeaderProps = {
  title: string;
  description?: string;
  actions?: ReactNode;
  backHref?: string;
  backLabel?: string;
};

/** The one page-title pattern used by every protected screen. */
export function PageHeader({ title, description, actions, backHref, backLabel }: PageHeaderProps) {
  const t = useTranslations("common");
  return (
    <div className="mb-6 flex flex-col gap-3">
      {backHref ? (
        <div>
          <Link
            href={backHref}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-text-muted transition-colors hover:text-primary"
          >
            <ArrowLeftIcon className="size-4" />
            <span>{backLabel ?? t("back")}</span>
            <LinkPending />
          </Link>
        </div>
      ) : null}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[1.875rem] font-extrabold leading-tight tracking-display text-heading sm:text-[2.25rem]">{title}</h1>
          <span aria-hidden="true" className="mt-2 block h-1 w-12 rounded-pill bg-gradient-to-r from-primary to-accent-gold" />
        </div>
        {/* Without a description the actions sit beside the title; with one they share the description's row below. */}
        {actions && !description ? <div className="flex flex-wrap items-center gap-3">{actions}</div> : null}
      </div>
      {description ? (
        <div className="-mt-1.5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[0.9375rem] leading-relaxed text-text-muted">{description}</p>
          {/* Negative margin: a tall button stays centred on the line without pushing the description down. */}
          {actions ? <div className="flex flex-wrap items-center gap-3 sm:-my-2">{actions}</div> : null}
        </div>
      ) : null}
    </div>
  );
}
