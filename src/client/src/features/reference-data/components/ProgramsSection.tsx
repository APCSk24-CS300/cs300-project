"use client";

import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { PencilSimpleIcon, TrashIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { IconButton } from "@/components/ui/IconButton";
import { Select } from "@/components/ui/Select";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TextInput } from "@/components/ui/TextInput";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { useMessage } from "@/i18n/useMessage";
import { msg } from "@/i18n/message";
import { toUserMessage } from "@/libs/error-messages";
import { ChangeErrors, useChange } from "@/features/admin-users/components/ChangeFeedback";
import { CheckboxField, NameFields, fieldMessage, removeNotice } from "@/features/reference-data/components/shared";
import { useLocalName } from "@/features/reference-data/hooks/useLocalName";
import { referenceDataService } from "@/features/reference-data/services/reference-data.service";
import type { Program, ProgramForm, ProgramGroup } from "@/features/reference-data/types/reference-data";

const GROUPS: readonly ProgramGroup[] = ["dai_tra", "de_an", "other"];
const blankForm = (): ProgramForm => ({ code: "", nameVi: "", nameEn: "", programGroup: "dai_tra", isActive: true });
const formOf = (p: Program): ProgramForm => ({ code: p.code, nameVi: p.nameVi, nameEn: p.nameEn, programGroup: p.programGroup, isActive: p.isActive });

/** Programs (đại trà, đề án, other) with add, edit and remove-or-deactivate (specs/011). */
export function ProgramsSection({ onNotice }: { onNotice: (notice: string) => void }) {
  const t = useTranslations("referenceData");
  const tm = useMessage();
  const localName = useLocalName();
  const [includeInactive, setIncludeInactive] = useState(false);
  const list = useAsyncResource<Program[]>(() => referenceDataService.listPrograms(includeInactive), ["programs", includeInactive]);
  // The dialog edits `editing` (a program, or "new" for an add); `form` holds its values.
  const [editing, setEditing] = useState<Program | "new" | null>(null);
  const [form, setForm] = useState<ProgramForm>(blankForm);
  const [removing, setRemoving] = useState<Program | null>(null);
  const change = useChange(() => list.retry());
  const error = (field: string) => fieldMessage(change.error, field);

  const close = () => { setEditing(null); list.retry(); };

  function open(target: Program | "new") {
    setForm(target === "new" ? blankForm() : formOf(target));
    change.clearError();
    setEditing(target);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const target = editing;
    if (target === null) return;
    const saved = await change.run(() => (target === "new"
      ? referenceDataService.createProgram(form)
      : referenceDataService.updateProgram(target.programId, form, target.version)));
    if (saved) {
      onNotice(msg(target === "new" ? "referenceData.common.created" : "referenceData.common.saved", { name: saved.code }));
      close();
    }
  }

  async function confirmRemove() {
    const target = removing;
    setRemoving(null);
    if (!target) return;
    const notice = await removeNotice(change, localName(target), () => referenceDataService.removeProgram(target.programId, target.version));
    if (notice) onNotice(notice);
    list.retry();
  }

  const columns: Column<Program>[] = [
    { key: "code", header: t("common.code"), className: "whitespace-nowrap font-semibold text-heading", cell: (p) => p.code },
    { key: "name", header: t("common.nameVi"), cell: (p) => localName(p) },
    { key: "group", header: t("programs.group"), className: "whitespace-nowrap", cell: (p) => t(`programs.groups.${p.programGroup}`) },
    { key: "status", header: t("common.status"), cell: (p) => <StatusBadge status={p.isActive ? "active" : "inactive"} /> },
    {
      key: "actions", header: t("common.actions"), className: "text-right whitespace-nowrap",
      cell: (p) => (
        <div className="flex flex-nowrap justify-end gap-2">
          <IconButton size="sm" variant="outline" icon={PencilSimpleIcon} label={`${t("common.edit")}: ${p.code}`} onClick={() => open(p)} />
          <IconButton size="sm" variant="dangerOutline" icon={TrashIcon} label={`${t("common.remove")}: ${p.code}`} onClick={() => setRemoving(p)} />
        </div>
      ),
    },
  ];

  return (
    <section aria-labelledby="programs-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="programs-heading" className="text-xl font-semibold text-heading">{t("programs.title")}</h2>
        <Button size="sm" onClick={() => open("new")}>{t("programs.add")}</Button>
      </div>
      <CheckboxField label={t("common.showInactive")} checked={includeInactive} onChange={setIncludeInactive} />
      <DataTable
        caption={t("programs.title")}
        columns={columns}
        rows={list.data ?? []}
        rowKey={(p) => p.programId}
        loading={list.status === "loading"}
        error={list.status === "error" ? <ErrorState className="min-h-0 border-0" title={t("common.loadFailed")} description={tm(toUserMessage(list.error, "load"))} onRetry={list.retry} /> : undefined}
        empty={<EmptyState className="min-h-0 border-0" title={t("programs.none")} description="" />}
      />

      <Dialog open={editing !== null} title={editing === "new" ? t("programs.add") : t("programs.edit")} onClose={close}>
        <form onSubmit={submit} noValidate aria-label={editing === "new" ? t("programs.add") : t("programs.edit")} className="flex flex-col gap-4">
          <ChangeErrors change={change} />
          <FormField label={t("common.code")} size="comfortable" required error={error("code")}>
            <TextInput value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} />
          </FormField>
          <NameFields
            vi={form.nameVi} en={form.nameEn}
            onVi={(nameVi) => setForm({ ...form, nameVi })} onEn={(nameEn) => setForm({ ...form, nameEn })} error={error}
          />
          <FormField label={t("programs.group")} size="comfortable" required error={error("programGroup")}>
            <Select
              value={form.programGroup}
              onChange={(e) => setForm({ ...form, programGroup: e.target.value as ProgramGroup })}
              options={GROUPS.map((g) => ({ value: g, label: t(`programs.groups.${g}`) }))}
            />
          </FormField>
          <CheckboxField label={t("common.active")} checked={form.isActive} onChange={(isActive) => setForm({ ...form, isActive })} />
          <div className="flex flex-wrap justify-end gap-3">
            <Button variant="ghost" onClick={close}>{t("common.cancel")}</Button>
            <Button type="submit" isLoading={change.pending} disabled={!form.code.trim()}>{t("common.save")}</Button>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        open={removing !== null}
        title={removing ? t("common.removeQuestion", { name: localName(removing) }) : ""}
        confirmLabel={t("common.removeAction")}
        confirmVariant="danger"
        onConfirm={confirmRemove}
        onCancel={() => setRemoving(null)}
      >
        {t("common.removeBody")}
      </ConfirmDialog>
    </section>
  );
}
