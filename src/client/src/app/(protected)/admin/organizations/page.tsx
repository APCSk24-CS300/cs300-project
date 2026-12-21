"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useMessage } from "@/i18n/useMessage";
import { OrganizationManagersView } from "@/features/admin-organizations/components/OrganizationManagersView";
import { OrganizationsStructure } from "@/features/reference-data/components/OrganizationsStructure";

/**
 * Organizations: the structure (create, edit, move; specs/011) above who manages which organization and at which level
 * (UC-29, spec 007 D-054).
 */
export default function OrganizationManagersPage() {
  const t = useTranslations("pages.organizations");
  const tr = useTranslations("referenceData.organizations");
  const tm = useMessage();
  const [notice, setNotice] = useState<string | null>(null);
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="flex flex-col gap-10">
        {notice ? <p role="status" className="text-sm font-medium text-success">{tm(notice)}</p> : null}
        <section aria-labelledby="org-structure-heading" className="flex flex-col gap-4">
          <h2 id="org-structure-heading" className="text-xl font-semibold text-heading">{tr("structureHeading")}</h2>
          <OrganizationsStructure onNotice={setNotice} />
        </section>
        <section aria-labelledby="org-managers-heading" className="flex flex-col gap-4">
          <h2 id="org-managers-heading" className="text-xl font-semibold text-heading">{tr("managersHeading")}</h2>
          <OrganizationManagersView />
        </section>
      </div>
    </>
  );
}
