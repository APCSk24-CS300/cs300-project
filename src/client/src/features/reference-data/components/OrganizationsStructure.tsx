"use client";

import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { ArrowsOutCardinalIcon, PencilSimpleIcon, TrashIcon } from "@phosphor-icons/react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { Select } from "@/components/ui/Select";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TextInput } from "@/components/ui/TextInput";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { useMessage } from "@/i18n/useMessage";
import { msg } from "@/i18n/message";
import { toUserMessage } from "@/libs/error-messages";
import { ChangeErrors, useChange } from "@/features/admin-users/components/ChangeFeedback";
import { adminUsersService } from "@/features/admin-users/services/admin-users.service";
import { CheckboxField, NameFields, fieldMessage, removeNotice } from "@/features/reference-data/components/shared";
import { useLocalName } from "@/features/reference-data/hooks/useLocalName";
import { referenceDataService } from "@/features/reference-data/services/reference-data.service";
import {
  NEW_ORGANIZATION_TYPES,
  type OrganizationForm, type OrganizationType, type ReferenceOrganization, type Removal,
} from "@/features/reference-data/types/reference-data";

const blankForm = (): OrganizationForm => ({
  code: "", nameVi: "", nameEn: "", type: NEW_ORGANIZATION_TYPES[0], parentOrganizationId: null, facultyId: null, isActive: true,
});
const formOf = (o: ReferenceOrganization): OrganizationForm => ({
  code: o.code ?? "", nameVi: o.nameVi ?? "", nameEn: o.nameEn ?? "", type: o.type, parentOrganizationId: o.parentOrganizationId, facultyId: o.facultyId, isActive: o.isActive,
});

/** Every organization below `id` (its children, their children, ...), so a move cannot make a cycle. */
function descendantIds(orgs: ReferenceOrganization[], id: string): Set<string> {
  const found = new Set<string>();
  let frontier = [id];
  while (frontier.length > 0) {
    const next = orgs.filter((o) => o.parentOrganizationId !== null && frontier.includes(o.parentOrganizationId) && !found.has(o.id)).map((o) => o.id);
    next.forEach((x) => found.add(x));
    frontier = next;
  }
  return found;
}

/** The organizations as a tree, parents first, children sorted by name; `depth` drives the indent. */
function orderTree(orgs: ReferenceOrganization[], nameOf: (o: ReferenceOrganization) => string): { org: ReferenceOrganization; depth: number }[] {
  const ids = new Set(orgs.map((o) => o.id));
  const childrenOf = new Map<string | null, ReferenceOrganization[]>();
  for (const o of orgs) {
    const parent = o.parentOrganizationId && ids.has(o.parentOrganizationId) ? o.parentOrganizationId : null;
    childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), o]);
  }
  const rows: { org: ReferenceOrganization; depth: number }[] = [];
  const visit = (parent: string | null, depth: number) => {
    for (const org of (childrenOf.get(parent) ?? []).sort((a, b) => nameOf(a).localeCompare(nameOf(b)))) {
      rows.push({ org, depth });
      visit(org.id, depth + 1);
    }
  };
  visit(null, 0);
  return rows;
}

/** The organization tree with add, edit, move (change parent) and remove-or-deactivate (specs/011). */
export function OrganizationsStructure({ onNotice }: { onNotice: (notice: string) => void }) {
  const t = useTranslations("referenceData.organizations");
  const tc = useTranslations("referenceData.common");
  const tm = useMessage();
  const localName = useLocalName();
  const list = useAsyncResource(() => referenceDataService.listOrganizations(), ["organizations"]);
  const faculties = useAsyncResource(() => adminUsersService.listFaculties(), ["organization-faculties"]);
  const orgs = list.data ?? [];
  const change = useChange(() => list.retry());
  const error = (field: string) => fieldMessage(change.error, field);

  // The form dialog edits `editing` (an organization, or "new"); the move dialog edits `moving`.
  const [editing, setEditing] = useState<ReferenceOrganization | "new" | null>(null);
  const [form, setForm] = useState<OrganizationForm>(blankForm);
  const [moving, setMoving] = useState<ReferenceOrganization | null>(null);
  const [moveParent, setMoveParent] = useState("");
  const [removing, setRemoving] = useState<{ name: string; call: () => Promise<Removal> } | null>(null);

  const reload = () => list.retry();
  const nameOf = (o: ReferenceOrganization) => localName(o);
  const rows = orderTree(orgs, nameOf);

  // Editing a row: its own type stays selectable even when a new organization may not have it.
  const typeOptions = (current: OrganizationType | null) => {
    const types: OrganizationType[] = [...NEW_ORGANIZATION_TYPES];
    if (current && !types.includes(current)) types.push(current);
    return types.map((type) => ({ value: type, label: t(`types.${type}`) }));
  };
  const parentOptions = (exclude: Set<string>) => orgs.filter((o) => !exclude.has(o.id)).map((o) => ({ value: o.id, label: localName(o) }));

  function open(target: ReferenceOrganization | "new") {
    setForm(target === "new" ? blankForm() : formOf(target));
    change.clearError();
    setEditing(target);
  }
  function close() { setEditing(null); reload(); }

  function openMove(target: ReferenceOrganization) {
    setMoveParent(target.parentOrganizationId ?? "");
    change.clearError();
    setMoving(target);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const target = editing;
    if (target === null) return;
    const saved = await change.run(() => (target === "new"
      ? referenceDataService.createOrganization(form)
      : referenceDataService.updateOrganization(target, form)));
    if (saved) {
      onNotice(msg(target === "new" ? "referenceData.common.created" : "referenceData.common.saved", { name: localName(saved) }));
      close();
    }
  }

  async function submitMove(event: FormEvent) {
    event.preventDefault();
    const target = moving;
    if (!target) return;
    const saved = await change.run(() => referenceDataService.updateOrganization(target, { ...formOf(target), parentOrganizationId: moveParent || null }));
    if (saved) {
      onNotice(msg("referenceData.common.saved", { name: localName(saved) }));
      setMoving(null);
      reload();
    }
  }

  async function confirmRemove() {
    const target = removing;
    setRemoving(null);
    if (!target) return;
    const notice = await removeNotice(change, target.name, target.call);
    if (notice) onNotice(notice);
    reload();
  }

  const moveExcluded = moving ? new Set([moving.id, ...descendantIds(orgs, moving.id)]) : new Set<string>();
  const formTarget = editing === "new" ? null : editing;

  return (
    <section aria-labelledby="organizations-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="organizations-heading" className="text-xl font-semibold text-heading">{t("title")}</h2>
          <p className="mt-1 text-sm text-text-muted">{t("description")}</p>
        </div>
        <Button size="sm" onClick={() => open("new")}>{t("add")}</Button>
      </div>
      <ChangeErrors change={change} />
      {list.status === "error" ? <ErrorState className="min-h-0" title={tc("loadFailed")} description={tm(toUserMessage(list.error, "load"))} onRetry={list.retry} /> : null}
      {list.status === "loading" && list.data === null ? <p role="status" className="text-sm text-text-muted">…</p> : null}
      {list.status === "success" && rows.length === 0 ? <EmptyState className="min-h-0" title={t("none")} /> : null}

      <ul aria-label={t("treeLabel")} className="flex flex-col rounded-card border border-divider bg-surface">
        {rows.map(({ org, depth }) => (
          <li
            key={org.id}
            style={{ paddingInlineStart: `${depth * 1.5 + 1}rem` }}
            className="flex flex-wrap items-center justify-between gap-3 border-b border-divider px-4 py-3 last:border-b-0"
          >
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="font-semibold text-heading">{localName(org)}</span>
              {org.code ? <span className="text-sm text-text-muted">{org.code}</span> : null}
              <Badge tone="neutral">{t(`types.${org.type}`)}</Badge>
              {org.isActive ? null : <StatusBadge status="inactive" />}
              {org.facultyId ? <Badge tone="info">{t("facultyLink")}</Badge> : null}
            </div>
            <div className="flex flex-nowrap gap-2">
              <IconButton size="sm" variant="outline" icon={PencilSimpleIcon} label={`${tc("edit")}: ${localName(org)}`} onClick={() => open(org)} />
              <IconButton size="sm" variant="outline" icon={ArrowsOutCardinalIcon} label={`${t("move")}: ${localName(org)}`} onClick={() => openMove(org)} />
              <IconButton size="sm" variant="dangerOutline" icon={TrashIcon} label={`${tc("remove")}: ${localName(org)}`} onClick={() => setRemoving({ name: localName(org), call: () => referenceDataService.removeOrganization(org) })} />
            </div>
          </li>
        ))}
      </ul>

      {editing !== null ? (
        <Dialog open title={editing === "new" ? t("add") : t("edit")} onClose={close}>
          <form onSubmit={submit} noValidate aria-label={editing === "new" ? t("add") : t("edit")} className="flex flex-col gap-4">
            <ChangeErrors change={change} />
            <FormField label={tc("code")} size="comfortable" required error={error("code")}>
              <TextInput value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} />
            </FormField>
            <NameFields vi={form.nameVi} en={form.nameEn} enRequired={false} onVi={(nameVi) => setForm({ ...form, nameVi })} onEn={(nameEn) => setForm({ ...form, nameEn })} error={error} />
            <FormField label={t("type")} size="comfortable" required error={error("type")}>
              <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as OrganizationType })} options={typeOptions(formTarget?.type ?? null)} />
            </FormField>
            <FormField label={t("parent")} size="comfortable" error={error("parentOrganizationId")}>
              <Select
                value={form.parentOrganizationId ?? ""} placeholder={t("topLevel")}
                onChange={(e) => setForm({ ...form, parentOrganizationId: e.target.value || null })}
                options={parentOptions(new Set(formTarget ? [formTarget.id] : []))}
              />
            </FormField>
            {form.type === "faculty" ? (
              <FormField label={t("facultyLink")} size="comfortable" hint={t("facultyLinkHint")} error={error("facultyId")}>
                <Select
                  value={form.facultyId ?? ""} placeholder={t("noFaculty")}
                  onChange={(e) => setForm({ ...form, facultyId: e.target.value || null })}
                  options={(faculties.data ?? []).map((f) => ({ value: f.id, label: f.name }))}
                />
              </FormField>
            ) : null}
            <CheckboxField label={tc("active")} checked={form.isActive} onChange={(isActive) => setForm({ ...form, isActive })} />
            <div className="flex flex-wrap justify-end gap-3">
              <Button variant="ghost" onClick={close}>{tc("cancel")}</Button>
              <Button type="submit" isLoading={change.pending} disabled={!form.code.trim() || !form.nameVi.trim()}>{tc("save")}</Button>
            </div>
          </form>
        </Dialog>
      ) : null}

      {moving !== null ? (
        <Dialog open title={t("moveTitle", { name: localName(moving) })} onClose={() => setMoving(null)}>
          <form onSubmit={submitMove} noValidate aria-label={t("move")} className="flex flex-col gap-4">
            <ChangeErrors change={change} />
            <FormField label={t("parent")} size="comfortable" error={error("parentOrganizationId")}>
              <Select value={moveParent} placeholder={t("topLevel")} onChange={(e) => setMoveParent(e.target.value)} options={parentOptions(moveExcluded)} />
            </FormField>
            <div className="flex flex-wrap justify-end gap-3">
              <Button variant="ghost" onClick={() => setMoving(null)}>{tc("cancel")}</Button>
              <Button type="submit" isLoading={change.pending}>{t("move")}</Button>
            </div>
          </form>
        </Dialog>
      ) : null}

      <ConfirmDialog
        open={removing !== null}
        title={removing ? tc("removeQuestion", { name: removing.name }) : ""}
        confirmLabel={tc("removeAction")}
        confirmVariant="danger"
        onConfirm={confirmRemove}
        onCancel={() => setRemoving(null)}
      >
        {tc("removeBody")}
      </ConfirmDialog>
    </section>
  );
}
