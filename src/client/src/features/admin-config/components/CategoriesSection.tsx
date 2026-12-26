"use client";

import { msg } from "@/i18n/message";
import { useMessage } from "@/i18n/useMessage";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { PencilSimpleIcon, ProhibitIcon } from "@phosphor-icons/react";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { IconButton } from "@/components/ui/IconButton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { TextInput } from "@/components/ui/TextInput";
import { isApiError } from "@/libs/api-client";
import { toUserMessage } from "@/libs/error-messages";
import { ChangeErrors, useChange } from "@/features/admin-users/components/ChangeFeedback";
import { useCategories } from "@/features/admin-config/hooks/useConfiguration";
import { adminConfigService } from "@/features/admin-config/services/admin-config.service";
import type { Category } from "@/features/admin-config/types/admin-config";

const fieldMessage = (error: unknown, field: string) => (isApiError(error) ? error.fieldErrors[field] : undefined);

/** UC-30: list, add, edit and deactivate activity categories. A category that activities use cannot be deactivated (A6). */
export function CategoriesSection() {
  const tm = useMessage();
  const t = useTranslations("adminConfig.categories");
  const list = useCategories();
  const [editing, setEditing] = useState<Category | null>(null);
  const [removing, setRemoving] = useState<Category | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const change = useChange(() => {
    setEditing(null);
    list.retry();
  });

  function closeEditor() {
    change.clearError();
    setEditing(null);
  }

  if (list.status === "forbidden") return <ForbiddenView dashboardHref="/admin/dashboard" />;

  async function add(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    const created = await change.run(() => adminConfigService.createCategory({ name, description }, ""));
    if (created) {
      setName("");
      setDescription("");
      setNotice(msg("adminConfig.categories.added", { name: created.name }));
      list.retry();
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!editing || !editing.name.trim()) return;
    const saved = await change.run(() => adminConfigService.updateCategory(editing.id, { name: editing.name, description: editing.description }, editing.version, ""));
    if (saved) {
      setEditing(null);
      setNotice(msg("adminConfig.categories.saved", { name: saved.name }));
      list.retry();
    }
  }

  async function deactivate() {
    const target = removing;
    setRemoving(null);
    if (!target) return;
    const done = await change.run(() => adminConfigService.deactivateCategory(target.id, target.version, "").then(() => true));
    if (done) {
      setNotice(msg("adminConfig.categories.deactivated", { name: target.name }));
      list.retry();
    }
  }

  const columns: Column<Category>[] = [
    { key: "name", header: t("name"), cell: (c) => <span className="font-semibold text-heading">{c.name}</span> },
    { key: "description", header: t("description"), cell: (c) => c.description || "—" },
    {
      key: "status",
      header: t("status"),
      className: "whitespace-nowrap",
      cell: (c) => <StatusBadge status={c.isActive ? "active" : "inactive"} />,
    },
    { key: "used", header: t("activities"), className: "text-right whitespace-nowrap tabular-nums", cell: (c) => c.activityCount },
    {
      key: "actions",
      header: t("actions"),
      className: "text-right whitespace-nowrap",
      cell: (c) => (
        <div className="flex flex-nowrap justify-end gap-2">
          <IconButton size="sm" variant="outline" icon={PencilSimpleIcon} label={t("edit")} onClick={() => setEditing({ ...c })} />
          {c.isActive ? (
            <IconButton
              size="sm"
              variant="dangerOutline"
              icon={ProhibitIcon}
              label={t("deactivateName", { name: c.name })}
              onClick={() => setRemoving(c)}
            />
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <section aria-labelledby="categories-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="categories-heading" className="text-xl font-semibold text-heading">
          {t("title")}
        </h2>
        <label className="flex items-center gap-2 text-sm text-text-muted">
          <input type="checkbox" checked={list.includeInactive} onChange={(e) => list.setIncludeInactive(e.target.checked)} />
          {t("showInactive")}
        </label>
      </div>
      {notice ? (
        <p role="status" className="text-sm font-medium text-success">
          {tm(notice)}
        </p>
      ) : null}
      {editing ? null : <ChangeErrors change={change} />}
      <DataTable
        caption={t("title")}
        columns={columns}
        rows={list.data ?? []}
        rowKey={(c) => c.id}
        loading={list.status === "loading"}
        error={list.status === "error" ? <ErrorState className="min-h-0 border-0" title={t("loadFailed")} description={toUserMessage(list.error, "load")} onRetry={list.retry} /> : undefined}
        empty={<EmptyState className="min-h-0 border-0" title={t("none")} description={t("noneDescription")} />}
      />
      <SurfaceCard className="p-6">
        <form onSubmit={add} noValidate aria-label={t("addTitle")} className="flex flex-col gap-4">
          <h3 className="text-lg font-semibold text-heading">{t("addTitle")}</h3>
          <FormField label={t("name")} size="comfortable" required error={fieldMessage(change.error, "name")}>
            <TextInput value={name} onChange={(e) => setName(e.target.value)} />
          </FormField>
          <FormField label={t("description")} size="comfortable">
            <TextInput value={description} onChange={(e) => setDescription(e.target.value)} />
          </FormField>
          <div>
            <Button type="submit" isLoading={change.pending} disabled={!name.trim()}>
              {t("add")}
            </Button>
          </div>
        </form>
      </SurfaceCard>


      <Dialog open={editing !== null} title={t("editTitle")} description={t("editDescription")} onClose={closeEditor}>
        {editing ? (
          <form onSubmit={save} noValidate aria-label={t("editTitle")} className="flex flex-col gap-4">
            <ChangeErrors change={change} />
            <FormField label={t("name")} size="comfortable" required error={fieldMessage(change.error, "name")}>
              <TextInput value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
            </FormField>
            <FormField label={t("description")} size="comfortable">
              <TextInput value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
            </FormField>
            <div className="flex flex-wrap justify-end gap-3">
              <Button variant="ghost" onClick={closeEditor}>
                {t("cancel")}
              </Button>
              <Button type="submit" isLoading={change.pending} disabled={!editing.name.trim()}>
                {t("save")}
              </Button>
            </div>
          </form>
        ) : null}
      </Dialog>

      <ConfirmDialog open={removing !== null} title={t("question")} confirmLabel={t("deactivate")} confirmVariant="danger" onConfirm={deactivate} onCancel={() => setRemoving(null)}>
        {removing ? t("removeBody", { name: removing.name }) : null}
      </ConfirmDialog>
    </section>
  );
}
