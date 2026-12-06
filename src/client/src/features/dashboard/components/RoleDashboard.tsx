import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { NAVIGATION } from "@/libs/navigation";
import type { DashboardUser } from "@/features/dashboard/types";
import { AccountDetailsCard } from "@/features/dashboard/components/AccountDetailsCard";
import { AdminInsightsSection } from "@/features/dashboard/components/AdminInsightsSection";
import { ShortcutGrid } from "@/features/dashboard/components/ShortcutGrid";
import { OverviewData } from "@/features/dashboard/components/OverviewData";

/** Role-based university dashboard (UC-32, FR-025): tailored header, live insights, overview, shortcuts. */
export function RoleDashboard({ user }: { user: DashboardUser }) {
  const shortcuts = NAVIGATION[user.role].filter((item) => item.id !== "dashboard" && item.id !== "settings");

  const actions =
    user.role === "administrator" ? (
      <>
        <Button variant="outline" size="sm" href="/admin/users">
          Manage users
        </Button>
        <Button size="sm" href="/admin/users/new">
          Create account
        </Button>
      </>
    ) : undefined;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Dashboard" description={`Welcome, ${user.fullName}`} actions={actions} />
      <AccountDetailsCard user={user} />

      {user.role === "administrator" ? <AdminInsightsSection /> : null}

      <OverviewData role={user.role} />

      <ShortcutGrid items={shortcuts} />
    </div>
  );
}
