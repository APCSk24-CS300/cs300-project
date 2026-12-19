import { useTranslations } from "next-intl";
import { Suspense } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { LoadingState } from "@/components/ui/LoadingState";
import { RolePermissionsEditor } from "@/features/admin-users/components/RolePermissionsEditor";
import { UserListView } from "@/features/admin-users/components/UserListView";

/** User Management (UC-29 steps 1–2, A1). */
export default function UserManagementPage() {
  const t = useTranslations("pages.users");
  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <div className="flex flex-wrap gap-3">
            <Button variant="outline" href="/admin/users/import">
              {t("import")}
            </Button>
            <Button href="/admin/users/new">{t("create")}</Button>
          </div>
        }
      />
      <Suspense fallback={<LoadingState />}>
        <UserListView />
      </Suspense>
      <div className="mt-10">
        <RolePermissionsEditor />
      </div>
    </>
  );
}
