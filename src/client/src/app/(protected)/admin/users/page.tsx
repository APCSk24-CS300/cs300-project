import { Suspense } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { LoadingState } from "@/components/ui/LoadingState";
import { RolePermissionsEditor } from "@/features/admin-users/components/RolePermissionsEditor";
import { UserListView } from "@/features/admin-users/components/UserListView";

/** User Management (UC-29 steps 1–2, A1). */
export default function UserManagementPage() {
  return (
    <>
      <PageHeader
        title="User Management"
        description="Accounts and their roles."
        actions={
          <div className="flex flex-wrap gap-3">
            <Button variant="outline" href="/admin/users/import">
              Import from file
            </Button>
            <Button href="/admin/users/new">Create account</Button>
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
