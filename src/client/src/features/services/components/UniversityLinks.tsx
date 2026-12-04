"use client";

import { useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { AdminServiceLinks } from "@/features/services/admin/components/AdminServiceLinks";
import { ServiceHub } from "@/features/services/components/ServiceHub";
import { HUB_CONTENT } from "@/features/services/config/content";
import { useAuth } from "@/hooks/useAuth";

export const UNIVERSITY_LINKS_CONTENT = {
  manage: "Manage links",
  back: "Back to links",
  manageDescription: "Add, edit, deactivate and reactivate the links that every user sees here.",
};

/**
 * University Links (UC-07), the one page for the hub. Everyone sees the links; an administrator also gets "Manage links"
 * on the same page (BR-ADM-01), which swaps the grid for the link management table instead of a second navigation item.
 * The API still checks `hub.services.manage` on every change, so the button is only a convenience (constitution IV).
 */
export function UniversityLinks({ initialManage = false }: { initialManage?: boolean }) {
  const { user } = useAuth();
  const isAdministrator = user?.role === "administrator";
  const [managing, setManaging] = useState(initialManage);
  const showManagement = isAdministrator && managing;

  return (
    <>
      <PageHeader
        title={HUB_CONTENT.title}
        description={showManagement ? UNIVERSITY_LINKS_CONTENT.manageDescription : HUB_CONTENT.description}
        actions={
          isAdministrator ? (
            <Button type="button" variant={showManagement ? "outline" : "primary"} aria-pressed={showManagement} onClick={() => setManaging(!showManagement)}>
              {showManagement ? UNIVERSITY_LINKS_CONTENT.back : UNIVERSITY_LINKS_CONTENT.manage}
            </Button>
          ) : undefined
        }
      />
      {showManagement ? <AdminServiceLinks embedded /> : <ServiceHub />}
    </>
  );
}
