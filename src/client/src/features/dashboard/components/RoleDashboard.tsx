import { useMessages } from "next-intl";
import { useTranslations } from "next-intl";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { NAVIGATION, flattenNav } from "@/libs/navigation";
import { DASHBOARD_SECTIONS } from "@/features/dashboard/config/dashboard-sections";
import type { DashboardUser } from "@/features/dashboard/types";
import { AccountDetailsCard } from "@/features/dashboard/components/AccountDetailsCard";
import { AdminInsightsSection } from "@/features/dashboard/components/AdminInsightsSection";
import { ShortcutGrid } from "@/features/dashboard/components/ShortcutGrid";
import { UnavailableSection } from "@/features/dashboard/components/UnavailableSection";
import { StudentSemesterSummary } from "@/features/dashboard/components/StudentSemesterSummary";
import { dashboardHref } from "@/features/dashboard/model/overview-links";

const OVERVIEW_ACTIONS: Record<string, { destination: string; label: "calendar" | "registrations" | "activities" | "notifications" | "manageActivities" | "reports" }> = {
  upcoming: { destination: "calendar", label: "calendar" },
  registrations: { destination: "registrations", label: "registrations" },
  score: { destination: "activities", label: "activities" },
  requests: { destination: "notifications", label: "notifications" },
  activities: { destination: "activities", label: "manageActivities" },
  verifications: { destination: "reports", label: "reports" },
  activity: { destination: "reports", label: "reports" },
  participation: { destination: "reports", label: "reports" },
  scores: { destination: "reports", label: "reports" },
};

/** Role-based university dashboard (UC-32, FR-025): tailored header, live insights, overview, shortcuts. */
export function RoleDashboard({ user }: { user: DashboardUser }) {
  const t = useTranslations("dashboard.home");
  const tAction = useTranslations("dashboard.actions");
  const shortcuts = flattenNav(NAVIGATION[user.role]).filter((item) => item.id !== "dashboard" && item.id !== "settings");
  const sections = DASHBOARD_SECTIONS[user.role];
  const words = useMessages().dashboard.sections[user.role] as Record<string, { title: string; description: string }>;

  const actions =
    user.role === "administrator" ? (
      <>
        <Button variant="outline" size="sm" href="/admin/users">
          {t("manageUsers")}
        </Button>
        <Button size="sm" href="/admin/users/new">
          {t("createAccount")}
        </Button>
      </>
    ) : undefined;

  const overviewSubtitle =
    user.role === "student"
      ? t("subtitleStudent")
      : user.role === "manager"
        ? t("subtitleManager")
        : t("subtitleAdmin");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} description={t("welcome", { name: user.fullName })} actions={actions} />
      <AccountDetailsCard user={user} />

      {user.role === "administrator" ? <AdminInsightsSection /> : null}

      <section aria-labelledby="overview-heading">
        <div className="mb-3.5 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="overview-heading" className="text-xl font-semibold text-heading">{t("overview")}</h2>
          <span className="text-sm text-text-muted">{overviewSubtitle}</span>
        </div>
        <div className="stagger grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
          {sections.map((section) => {
            const action: (typeof OVERVIEW_ACTIONS)[string] | undefined = user.role === "manager" && section.id === "upcoming"
              ? { destination: "activities", label: "manageActivities" }
              : user.role === "administrator" && section.id === "registrations"
                ? { destination: "reports", label: "reports" }
                : OVERVIEW_ACTIONS[section.id];
            const href = action ? dashboardHref(user.role, action.destination) : undefined;
            return (
              <UnavailableSection
                key={section.id}
                id={section.id}
                title={words[section.id].title}
                description={words[section.id].description}
                href={href}
                actionLabel={href && action ? tAction(action.label) : undefined}
              />
            );
          })}
          {user.role === "student" ? <StudentSemesterSummary /> : null}
        </div>
      </section>

      <ShortcutGrid items={shortcuts} />
    </div>
  );
}
