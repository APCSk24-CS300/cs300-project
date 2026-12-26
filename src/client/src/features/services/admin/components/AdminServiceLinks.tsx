"use client";

import { msg } from "@/i18n/message";
import en from "@/messages/en.json";
import { useTranslations } from "next-intl";
import { useMessage } from "@/i18n/useMessage";
import { useState } from "react";
import { ArrowCounterClockwiseIcon, PencilSimpleIcon, ProhibitIcon } from "@phosphor-icons/react";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { IconButton } from "@/components/ui/IconButton";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ServiceLinkForm } from "@/features/services/admin/components/ServiceLinkForm";
import { useAdminServiceLinks } from "@/features/services/admin/hooks/useAdminServiceLinks";
import type { AdminHubService } from "@/features/services/admin/services/admin-hub.service";
import type { ServiceLinkFormValues } from "@/features/services/admin/schema/serviceLink.schema";
import type { UniversityService } from "@/features/services/types/service";
import { useAuth } from "@/hooks/useAuth";
import { useForbidden } from "@/hooks/useForbidden";
import { ApiError, isApiError } from "@/libs/api-client";
import { toUserMessage } from "@/libs/error-messages";
import { getDashboardPath } from "@/libs/navigation";

type Mode = { kind: "list" } | { kind: "add" } | { kind: "edit"; link: UniversityService };

type Banner = { tone: "success" | "error"; text: string; reload?: boolean } | null;

/** English wording, for tests; the screen reads the `services.admin` catalogue. */
export const ADMIN_CONTENT = {
  ...en.services.admin,
  stale: toUserMessage(new ApiError({ status: 412, code: "PRECONDITION_FAILED" }), "manageServiceLink"),
};

function toFormValues(link: UniversityService): ServiceLinkFormValues {
  return {
    name: link.name,
    url: link.href,
    description: link.description ?? "",
    displayOrder: String(link.displayOrder),
    isActive: link.isActive,
  };
}

/** Error copy comes from toUserMessage (FR-011); stale (412) and missing (404) links offer a reload. */
function bannerFor(error: unknown): Banner {
  const reload = isApiError(error) && (error.code === "PRECONDITION_FAILED" || error.code === "NOT_FOUND");
  return { tone: "error", text: toUserMessage(error, "manageServiceLink"), reload };
}

/**
 * Service-link administration (BR-ADM-01, spec 004 US3): every link with its status; add and edit in a
 * dialog, deactivate after confirmation (FR-015), reactivate.
 */
export function AdminServiceLinks({ service, embedded = false }: { service?: AdminHubService; embedded?: boolean }) {
  const t = useTranslations("services.admin");
  const tm = useMessage();
  const links = useAdminServiceLinks(service);
  const { user } = useAuth();
  // Wiring rule: the component that runs mutations owns useForbidden; the read hook reports "forbidden".
  const forbidden = useForbidden();
  const [mode, setMode] = useState<Mode>({ kind: "list" });
  const [confirming, setConfirming] = useState<UniversityService | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [banner, setBanner] = useState<Banner>(null);

  async function run(link: UniversityService, action: () => Promise<UniversityService>, done: (l: UniversityService) => string) {
    setBusy(link.id);
    setBanner(null);
    try {
      const saved = await action();
      setBanner({ tone: "success", text: done(saved) });
    } catch (error) {
      if (!forbidden.handleError(error)) setBanner(bannerFor(error));
    } finally {
      setBusy(null);
    }
  }

  async function submitForm(payload: Parameters<typeof links.create>[0]) {
    setBanner(null);
    try {
      const saved = mode.kind === "edit" ? await links.update(mode.link, payload) : await links.create(payload);
      setMode({ kind: "list" });
      setBanner({ tone: "success", text: msg("services.admin.saved", { name: saved.name }) });
    } catch (error) {
      if (forbidden.handleError(error)) return;
      if (error instanceof ApiError && Object.keys(error.fieldErrors).length > 0) throw error; // the form shows these
      setMode({ kind: "list" });
      setBanner(bannerFor(error));
    }
  }

  if (links.status === "forbidden" || forbidden.isForbidden) {
    return <ForbiddenView dashboardHref={getDashboardPath(user?.role)} />;
  }

  const columns: Column<UniversityService>[] = [
    {
      key: "order",
      header: t("order"),
      className: "w-24 text-right whitespace-nowrap tabular-nums text-text-muted",
      cell: (link) => link.displayOrder,
    },
    {
      key: "service",
      header: t("service"),
      cell: (link) => (
        <div className="min-w-0">
          <p className="font-semibold text-heading">{link.name}</p>
          <a
            href={link.href}
            target="_blank"
            rel="noopener noreferrer"
            className="break-all text-sm text-primary underline-offset-2 hover:underline"
          >
            {link.href}
            <span className="sr-only"> {t("newTab")}</span>
          </a>
        </div>
      ),
    },
    {
      key: "status",
      header: t("status"),
      className: "whitespace-nowrap",
      cell: (link) => <StatusBadge status={link.isActive ? "active" : "inactive"} />,
    },
    {
      key: "actions",
      header: t("actions"),
      className: "text-right whitespace-nowrap",
      cell: (link) => (
        <div className="flex flex-nowrap justify-end gap-2">
          <IconButton
            size="sm"
            variant="outline"
            icon={PencilSimpleIcon}
            label={t("editName", { name: link.name })}
            onClick={() => {
              setBanner(null);
              setMode({ kind: "edit", link });
            }}
          />
          {link.isActive ? (
            <IconButton
              size="sm"
              variant="dangerOutline"
              icon={ProhibitIcon}
              label={t("deactivateName", { name: link.name })}
              isLoading={busy === link.id}
              onClick={() => setConfirming(link)}
            />
          ) : (
            <IconButton
              size="sm"
              variant="outline"
              icon={ArrowCounterClockwiseIcon}
              label={t("reactivateName", { name: link.name })}
              isLoading={busy === link.id}
              onClick={() => run(link, () => links.reactivate(link), (l) => msg("services.admin.restored", { name: l.name }))}
            />
          )}
        </div>
      ),
    },
  ];

  const addButton =
    links.status === "ready" ? (
      <Button
        onClick={() => {
          setBanner(null);
          setMode({ kind: "add" });
        }}
      >
        {t("add")}
      </Button>
    ) : undefined;

  return (
    <div className="flex flex-col gap-4">
      {embedded ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-text-muted">{t("description")}</p>
          {addButton}
        </div>
      ) : (
        <PageHeader title={t("title")} description={t("description")} actions={addButton} />
      )}

      {banner ? (
        <Alert variant={banner.tone}>
          <div className="flex flex-wrap items-center gap-3">
            <span>{tm(banner.text)}</span>
            {banner.reload ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setBanner(null);
                  links.reload();
                }}
              >
                {t("reload")}
              </Button>
            ) : null}
          </div>
        </Alert>
      ) : null}

      <DataTable
        caption={t("title")}
        columns={columns}
        rows={links.links ?? []}
        rowKey={(link) => link.id}
        loading={links.status === "loading"}
        skeletonRows={4}
        error={
          links.status === "error" ? (
            <ErrorState
              className="min-h-0 border-0"
              title={t("loadError")}
              description={toUserMessage(links.error, "load")}
              onRetry={links.reload}
            />
          ) : undefined
        }
        empty={<EmptyState className="min-h-0 border-0" title={t("emptyTitle")} description={t("emptyDescription")} />}
      />

      <Dialog
        open={mode.kind !== "list"}
        title={mode.kind === "edit" ? t("editName", { name: mode.link.name }) : t("add")}
        onClose={() => setMode({ kind: "list" })}
      >
        <ServiceLinkForm
          key={mode.kind === "edit" ? mode.link.id : "add"}
          initial={mode.kind === "edit" ? toFormValues(mode.link) : undefined}
          submitLabel={mode.kind === "edit" ? t("save") : t("add")}
          onSubmit={submitForm}
          onCancel={() => setMode({ kind: "list" })}
        />
      </Dialog>

      <ConfirmDialog
        open={confirming !== null}
        title={confirming ? t("deactivateQuestion", { name: confirming.name }) : t("deactivate")}
        confirmLabel={t("deactivate")}
        confirmVariant="danger"
        onCancel={() => setConfirming(null)}
        onConfirm={() => {
          const link = confirming;
          setConfirming(null);
          if (link) void run(link, () => links.deactivate(link), (l) => msg("services.admin.hidden", { name: l.name }));
        }}
      >
        {t("confirmBody")}
      </ConfirmDialog>
    </div>
  );
}
