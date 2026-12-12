import { useTranslations } from "next-intl";
import { ROLE_LABEL } from "@/libs/roles";
import type { DashboardUser } from "@/features/dashboard/types";

/** Compact identity & academic context strip so the dashboard prioritizes role workflows. */
export function AccountDetailsCard({ user }: { user: DashboardUser }) {
  const t = useTranslations("dashboard.account");
  const tRoot = useTranslations();
  const rows: [string, string][] = [
    [t("email"), user.email],
    [t("role"), tRoot(ROLE_LABEL[user.role])],
  ];
  if (user.role === "student") {
    rows.push([t("studentNumber"), user.studentNumber ?? "—"]);
    rows.push([t("faculty"), user.faculty?.name ?? "—"]);
  }

  const initials = user.fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(-2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <section
      aria-labelledby="account-details-heading"
      className="flex animate-fade-up flex-wrap items-center justify-between gap-4 rounded-card border border-divider bg-gradient-to-r from-info-surface via-surface to-surface px-5 py-4 shadow-card"
    >
      <div className="flex items-center gap-3.5">
        <span
          aria-hidden="true"
          className="flex size-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary to-primary-dark text-sm font-bold text-on-primary shadow-sm"
        >
          {initials}
        </span>
        <div>
          <h2 id="account-details-heading" className="text-base font-semibold text-heading">
            {t("title")}
          </h2>
          <p className="text-[0.8125rem] text-text-muted">{t("university")}</p>
        </div>
      </div>

      <dl className="flex flex-wrap items-center gap-x-7 gap-y-2.5">
        {rows.map(([term, value]) => (
          <div key={term} className="flex flex-col">
            <dt className="text-xs font-semibold uppercase tracking-wider text-text-muted">{term}</dt>
            <dd className="text-[0.9375rem] font-medium text-heading">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
