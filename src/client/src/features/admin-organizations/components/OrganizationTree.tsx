"use client";

import { useMessage } from "@/i18n/useMessage";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { FormField } from "@/components/ui/FormField";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { Tag } from "@/components/ui/Tag";
import { TextInput } from "@/components/ui/TextInput";
import { organizationLabel, type OrganizationOption } from "@/features/admin-lookups/types/admin-lookups";
import { buildOrganizationTree, filterOrganizationTree, organizationTypeLabel, type OrganizationNode } from "@/features/admin-organizations/types/organization-tree";
import { cn } from "@/libs/cn";

type Props = {
  organizations: OrganizationOption[];
  selectedId: string;
  onSelect: (id: string) => void;
};

/**
 * The organizations as their hierarchy: office, then faculties and departments, then clubs. Branches fold, and a search keeps the path to
 * every match. Plain nested lists and buttons, so Tab, Enter and Space work without special keys.
 */
export function OrganizationTree({ organizations, selectedId, onSelect }: Props) {
  const tm = useMessage();
  const t = useTranslations("adminOrganizations.tree");
  const [search, setSearch] = useState("");
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const searching = search.trim() !== "";
  const nodes = filterOrganizationTree(buildOrganizationTree(organizations), search);

  const toggle = (id: string) =>
    setClosed((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const branch = (list: OrganizationNode[]) =>
    list.map(({ organization, children }) => {
      const open = searching || !closed.has(organization.id);
      const selected = organization.id === selectedId;
      return (
        <li key={organization.id}>
          <div className="flex items-start gap-1">
            {children.length > 0 && !searching ? (
              <button
                type="button"
                aria-expanded={open}
                aria-label={t("under", { name: organization.name })}
                onClick={() => toggle(organization.id)}
                className="flex h-11 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-text-muted hover:bg-surface-muted hover:text-heading"
              >
                <span aria-hidden="true" className={cn("block size-2 border-b-2 border-r-2 border-current", open ? "rotate-45" : "-rotate-45")} />
              </button>
            ) : (
              <span aria-hidden="true" className="w-8 shrink-0" />
            )}
            <button
              type="button"
              aria-current={selected ? "true" : undefined}
              onClick={() => onSelect(organization.id)}
              className={cn(
                "flex min-h-11 min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-sm transition-colors",
                selected ? "border-primary bg-guide-gradient-to font-semibold text-heading" : "border-transparent text-text hover:bg-surface-muted",
              )}
            >
              <span className="min-w-0 break-words">{tm(organizationLabel(organization))}</span>
              <Tag className="shrink-0">{tm(organizationTypeLabel(organization.type))}</Tag>
            </button>
          </div>
          {children.length > 0 && open ? <ul className="ml-4 border-l border-divider pl-1">{branch(children)}</ul> : null}
        </li>
      );
    });

  return (
    <SurfaceCard className="flex flex-col gap-3 p-4">
      <FormField label={t("find")} size="comfortable" hideRequirementBadge>
        <TextInput type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("placeholder")} />
      </FormField>
      {nodes.length === 0 ? (
        <p role="status" className="py-2 text-sm text-text-muted">{t("noMatch")}</p>
      ) : (
        <nav aria-label={t("label")} className="max-h-80 overflow-y-auto overscroll-contain xl:max-h-[32rem]">
          <ul>{branch(nodes)}</ul>
        </nav>
      )}
    </SurfaceCard>
  );
}
