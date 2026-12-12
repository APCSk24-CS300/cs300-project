"use client";

import { useTranslations } from "next-intl";
import { ImportWizard } from "@/features/admin-users/components/ImportWizard";
import { CategoriesSection } from "@/features/admin-config/components/CategoriesSection";
import { CriteriaSection } from "@/features/admin-config/components/CriteriaSection";
import { TrainingAuthoritySection } from "@/features/admin-config/components/TrainingAuthoritySection";
import { getApiMode } from "@/libs/service-mode";

/**
 * System Configuration (UC-30): activity categories and training-score criteria, managed by hand or by CSV/XLSX import.
 * Every change shows its impact first, historical scoring rules are never rewritten, and every change is audited.
 */
export function ConfigurationView() {
  const t = useTranslations("adminConfig.view");
  return (
    <div className="flex flex-col gap-10">
      <CategoriesSection />
      <CriteriaSection />
      {getApiMode() === "real" && <TrainingAuthoritySection />}
      <section aria-labelledby="config-import-heading" className="flex flex-col gap-4">
        <h2 id="config-import-heading" className="text-xl font-semibold text-heading">
          {t("importTitle")}
        </h2>
        <ImportWizard resources={["activity-categories", "score-criteria"]} />
      </section>
    </div>
  );
}
