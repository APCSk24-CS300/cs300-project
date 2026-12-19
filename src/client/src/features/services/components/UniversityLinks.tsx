"use client";

import { useTranslations } from "next-intl";
import en from "@/messages/en.json";
import { useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { AdminServiceLinks } from "@/features/services/admin/components/AdminServiceLinks";
import { ServiceHub } from "@/features/services/components/ServiceHub";
import { useAuth } from "@/hooks/useAuth";

export const UNIVERSITY_LINKS_CONTENT = en.services.links;

/**
 * University Links (UC-07), the one page for the hub. Everyone sees the links; an administrator also gets "Manage links"
 * on the same page (BR-ADM-01), which swaps the grid for the link management table instead of a second navigation item.
 * The API still checks `hub.services.manage` on every change, so the button is only a convenience (constitution IV).
 */
export function UniversityLinks({ initialManage = false }: { initialManage?: boolean }) {
  const tServicesLinks = useTranslations("services.links");
  const t = useTranslations("services.hub");
  const { user } = useAuth();
  const isAdministrator = user?.role === "administrator";
  const [managing, setManaging] = useState(initialManage);
  const showManagement = isAdministrator && managing;

  return (
    <>
      <PageHeader
        title={t("title")}
        description={showManagement ? tServicesLinks("manageDescription") : t("description")}
        actions={
          isAdministrator ? (
            <Button type="button" variant={showManagement ? "outline" : "primary"} aria-pressed={showManagement} onClick={() => setManaging(!showManagement)}>
              {showManagement ? tServicesLinks("back") : tServicesLinks("manage")}
            </Button>
          ) : undefined
        }
      />
      {showManagement ? <AdminServiceLinks embedded /> : <ServiceHub />}
    </>
  );
}
