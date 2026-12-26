"use client";

import { msg } from "@/i18n/message";
import { useMessage } from "@/i18n/useMessage";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { UserMinusIcon } from "@phosphor-icons/react";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { IconButton } from "@/components/ui/IconButton";
import { LoadingState } from "@/components/ui/LoadingState";
import { Pagination } from "@/components/ui/Pagination";
import { useOrganizations } from "@/features/admin-lookups/hooks/useLookups";
import { organizationLabel } from "@/features/admin-lookups/types/admin-lookups";
import { AssignManagerDialog } from "@/features/admin-organizations/components/AssignManagerDialog";
import { EndMembershipDialog } from "@/features/admin-organizations/components/EndMembershipDialog";
import { OrganizationTree } from "@/features/admin-organizations/components/OrganizationTree";
import { useOrganizationMembers } from "@/features/admin-organizations/hooks/useOrganizationMembers";
import type { OrganizationMember } from "@/features/admin-organizations/types/admin-organizations";
import { organizationTypeLabel } from "@/features/admin-organizations/types/organization-tree";
import { toUserMessage } from "@/libs/error-messages";

const date = (iso: string) => (iso ? new Date(iso).toLocaleDateString("en-GB", { timeZone: "Asia/Ho_Chi_Minh" }) : "");

/**
 * Organization managers (UC-29, spec 007 D-053, D-054): pick an organization from its hierarchy, see who manages it and at which level, assign a manager and end a
 * membership. The organization's parent is shown as read-only text (D-083): nothing here changes the tree.
 */
export function OrganizationManagersView() {
  const tm = useMessage();
  const tScope = useTranslations("adminOrganizations.scopeShort");
  const t = useTranslations("adminOrganizations.view");
  const organizations = useOrganizations();
  const [chosen, setChosen] = useState("");
  const [includeEnded, setIncludeEnded] = useState(false);
  const [page, setPage] = useState(1);
  const [assignKey, setAssignKey] = useState(0);
  const [assigning, setAssigning] = useState(false);
  const [ending, setEnding] = useState<OrganizationMember | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const all = organizations.data ?? [];
  const organizationId = chosen || all[0]?.id || "";
  const organization = all.find((o) => o.id === organizationId);
  const parent = organization?.parentOrganizationId ? all.find((o) => o.id === organization.parentOrganizationId) : undefined;
  const members = useOrganizationMembers(organizationId, includeEnded, page);

  if (organizations.status === "forbidden" || members.status === "forbidden") return <ForbiddenView dashboardHref="/admin/dashboard" />;
  if (organizations.status === "loading") return <LoadingState label={t("loading")} />;
  if (organizations.status === "error") {
    return <ErrorState title={t("loadFailed")} description={toUserMessage(organizations.error, "load")} onRetry={organizations.retry} />;
  }
  if (all.length === 0) return <EmptyState title={t("none")} description={t("noneDescription")} />;

  const columns: Column<OrganizationMember>[] = [
    { key: "name", header: t("manager"), cell: (m) => <span className="font-semibold text-heading">{m.userFullName}</span> },
    { key: "responsibility", header: t("responsibility"), cell: (m) => m.responsibility },
    { key: "level", header: t("scopeLevel"), className: "whitespace-nowrap", cell: (m) => tScope(m.scopeLevel ?? "none") },
    { key: "from", header: t("from"), className: "whitespace-nowrap tabular-nums text-text-muted", cell: (m) => date(m.startsAt) },
    { key: "status", header: t("status"), className: "whitespace-nowrap", cell: (m) => (m.isActive ? t("active") : t("ended", { date: date(m.endsAt ?? "") })) },
    {
      key: "actions",
      header: t("actions"),
      className: "text-right whitespace-nowrap",
      cell: (m) =>
        m.isActive ? (
          <IconButton
            variant="dangerOutline"
            size="sm"
            icon={UserMinusIcon}
            label={t("endName", { name: m.userFullName })}
            onClick={() => setEnding(m)}
          />
        ) : null,
    },
  ];

  const data = members.data;
  return (
    <section aria-label={t("label")} className="grid items-start gap-6 xl:grid-cols-[20rem_minmax(0,1fr)]">
      <OrganizationTree
        organizations={all}
        selectedId={organizationId}
        onSelect={(id) => {
          setChosen(id);
          setPage(1);
          setNotice(null);
        }}
      />
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold text-heading">
            {organization ? tm(organizationLabel(organization)) : ""}
            {organization ? <span className="ml-2 text-sm font-medium text-text-muted">{tm(organizationTypeLabel(organization.type))}</span> : null}
          </h2>
          <label className="flex min-h-11 items-center gap-2 text-sm text-text">
            <input type="checkbox" checked={includeEnded} onChange={(e) => { setIncludeEnded(e.target.checked); setPage(1); }} />
            {t("showEnded")}
          </label>
        </div>
        <p data-testid="organization-parent" className="text-sm text-text-muted">
          {t("parent")} <span className="font-medium text-text">{organization?.parentOrganizationId ? (parent?.name ?? `#${organization.parentOrganizationId}`) : t("top")}</span>
        </p>
        {notice ? (
          <p role="status" className="text-sm font-medium text-success">
            {tm(notice)}
          </p>
        ) : null}
        <div>
          <Button
            onClick={() => {
              setAssignKey((n) => n + 1);
              setAssigning(true);
            }}
          >
            {t("assign")}
          </Button>
        </div>
        <DataTable
          caption={t("caption")}
          columns={columns}
          rows={data?.items ?? []}
          rowKey={(m) => m.membershipId}
          loading={members.status === "loading"}
          error={members.status === "error" ? <ErrorState className="min-h-0 border-0" title={t("managersFailed")} description={toUserMessage(members.error, "load")} onRetry={members.retry} /> : undefined}
          empty={<EmptyState className="min-h-0 border-0" title={t("noManagers")} description={t("noManagersDescription")} />}
        />
        {data && data.totalPages > 1 ? <Pagination page={data.page} totalPages={data.totalPages} onPageChange={setPage} /> : null}
      </div>

      {organization ? (
        <AssignManagerDialog
          key={assignKey}
          open={assigning}
          organization={organization}
          onClose={() => setAssigning(false)}
          onAssigned={() => {
            setAssigning(false);
            setNotice(msg("adminOrganizations.view.assigned"));
            setPage(1);
            members.retry();
          }}
        />
      ) : null}
      <EndMembershipDialog
        key={ending?.membershipId ?? "none"}
        organizationId={organizationId}
        member={ending}
        onClose={() => setEnding(null)}
        onEnded={() => {
          setEnding(null);
          setNotice(msg("adminOrganizations.view.endedNotice"));
          members.retry();
        }}
      />
    </section>
  );
}
