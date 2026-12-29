"use client";

import { INTL_TAG, type Locale } from "@/i18n/config";
import { msg } from "@/i18n/message";
import { useMessage } from "@/i18n/useMessage";
import { useTranslations, useLocale } from "next-intl";
import { useState, type FormEvent } from "react";
import { PencilSimpleIcon, ProhibitIcon } from "@phosphor-icons/react";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { IconButton } from "@/components/ui/IconButton";
import { LoadingState } from "@/components/ui/LoadingState";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { TextInput } from "@/components/ui/TextInput";
import { isApiError } from "@/libs/api-client";
import { toUserMessage } from "@/libs/error-messages";
import { ChangeErrors, useChange } from "@/features/admin-users/components/ChangeFeedback";
import { useCriteria } from "@/features/admin-config/hooks/useConfiguration";
import { SemesterSelect } from "@/features/admin-lookups/components/LookupSelect";
import { adminConfigService } from "@/features/admin-config/services/admin-config.service";
import {
  PROTECTED_STATUS_LABEL,
  type Criterion,
  type PolicyForm,
  type PolicyPreview,
  type PolicyStatus,
  type PolicyVersion,
} from "@/features/admin-config/types/admin-config";

const DATE_OPTIONS: Intl.DateTimeFormatOptions = { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
const formatDate = (value: Date, locale: Locale) => new Intl.DateTimeFormat(INTL_TAG[locale], DATE_OPTIONS).format(value);
const TONE: Record<PolicyStatus, "success" | "warning" | "neutral" | "info"> = { active: "success", scheduled: "info", draft: "warning", superseded: "neutral" };
const EMPTY_POLICY: PolicyForm = { semesterId: "", activationAt: "", weight: "1", minPoints: "0", maxPoints: "10", semesterCap: "30" };

const fieldMessage = (error: unknown, field: string) => (isApiError(error) ? error.fieldErrors[field] : undefined);

function VersionRow({ v, onPreview, onActivate, busy }: { v: PolicyVersion; onPreview: () => void; onActivate: () => void; busy: boolean }) {
  const locale = useLocale();
  const tm = useMessage();
  const t = useTranslations("adminConfig.criteria");
  return (
    <tr className="border-t border-divider align-top">
      <td className="px-3 py-2 tabular-nums">{v.semesterId}</td>
      <td className="px-3 py-2 tabular-nums">{formatDate(v.activationAt, locale)}</td>
      <td className="px-3 py-2 tabular-nums">
        {t("rangeValue", { min: String(v.minPoints), max: String(v.maxPoints), weight: String(v.weight), cap: String(v.semesterCap) })}
      </td>
      <td className="px-3 py-2">
        <Badge tone={TONE[v.status]} withDot>
          {tm(PROTECTED_STATUS_LABEL[v.status])}
        </Badge>
        {v.isUsed ? <span className="ml-2 text-xs text-text-muted">{t("used")}</span> : null}
        {v.status === "scheduled" ? <p className="mt-1 text-xs text-text-muted">{t("scheduledNote")}</p> : null}
      </td>
      <td className="px-3 py-3">
        {v.status === "draft" ? (
          <div className="flex flex-nowrap justify-end gap-2">
            <Button size="sm" variant="outline" onClick={onPreview} disabled={busy} aria-label={t("previewLabel", { semester: v.semesterId })}>
              {t("previewImpact")}
            </Button>
            <Button size="sm" onClick={onActivate} disabled={busy} aria-label={t("activateLabel", { semester: v.semesterId })}>
              {t("activate")}
            </Button>
          </div>
        ) : null}
      </td>
    </tr>
  );
}

function PreviewPanel({ preview }: { preview: PolicyPreview }) {
  const locale = useLocale();
  const t = useTranslations("adminConfig.criteria");
  const [now] = useState(() => Date.now());
  const future = preview.proposedVersion.activationAt.getTime() > now;
  return (
    <Alert variant="info" title={t("impactTitle")}>
      <ul className="list-disc pl-4 text-sm">
        <li>{t("affected", { semesters: preview.affectedSemesters.join(", ") || t("noSemesters") })}</li>
        <li>
          {preview.currentVersion
            ? t("replaces", { min: String(preview.currentVersion.minPoints), max: String(preview.currentVersion.maxPoints), date: formatDate(preview.proposedVersion.activationAt, locale) })
            : t("noCurrent")}
        </li>
        <li>{t("awardsKept", { count: String(preview.existingAwardCount) })}</li>
        <li>{t("usingCriterion", { count: String(preview.affectedActivityCount) })}</li>
        {future ? <li>{t("future", { semester: preview.proposedVersion.semesterId, date: formatDate(preview.proposedVersion.activationAt, locale) })}</li> : null}
        {preview.warnings.map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ul>
    </Alert>
  );
}

function CriterionCard({ criterion, onChanged }: { criterion: Criterion; onChanged: () => void }) {
  const locale = useLocale();
  const tm = useMessage();
  const t = useTranslations("adminConfig.criteria");
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState<PolicyForm>(EMPTY_POLICY);
  const [preview, setPreview] = useState<PolicyPreview | null>(null);
  const [activating, setActivating] = useState<PolicyVersion | null>(null);
  const [removing, setRemoving] = useState(false);
  const [editing, setEditing] = useState<{ name: string; description: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const change = useChange(() => {
    setEditing(null);
    onChanged();
  });

  function closeEditor() {
    change.clearError();
    setEditing(null);
  }
  const complete = form.semesterId.trim() !== "" && form.activationAt !== "" && [form.weight, form.minPoints, form.maxPoints, form.semesterCap].every((x) => x.trim() !== "");

  async function create(event: FormEvent) {
    event.preventDefault();
    if (!complete) return;
    const draft = await change.run(() => adminConfigService.createPolicyVersion(criterion.id, form, ""));
    if (draft) {
      setAdding(false);
      setForm(EMPTY_POLICY);
      setNotice(msg("adminConfig.criteria.draftSaved"));
      onChanged();
    }
  }

  async function saveDetails(event: FormEvent) {
    event.preventDefault();
    if (!editing || !editing.name.trim()) return;
    const saved = await change.run(() => adminConfigService.updateCriterion(criterion.id, editing, criterion.version, ""));
    if (saved) {
      setEditing(null);
      setNotice(msg("adminConfig.criteria.criterionSaved", { name: saved.name }));
      onChanged();
    }
  }

  async function showPreview(v: PolicyVersion) {
    const result = await change.run(() => adminConfigService.previewPolicyVersion(criterion.id, v.id));
    if (result) setPreview(result);
  }

  async function activate() {
    const target = activating;
    setActivating(null);
    if (!target) return;
    const done = await change.run(() => adminConfigService.activatePolicyVersion(criterion.id, target.id, target.version, ""));
    if (done) {
      setPreview(null);
      setNotice(done.status === "scheduled" ? msg("adminConfig.criteria.scheduledNotice") : msg("adminConfig.criteria.activated"));
      onChanged();
    }
  }

  async function deactivate() {
    setRemoving(false);
    const done = await change.run(() => adminConfigService.deactivateCriterion(criterion.id, criterion.version, "").then(() => true));
    if (done) onChanged();
  }

  const set = (key: keyof PolicyForm) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });

  return (
    <SurfaceCard className="p-6">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold text-heading">
              {criterion.name} <span className="font-mono text-sm text-text-muted">({criterion.code})</span>
            </h3>
            <p className="text-sm text-text-muted">{t("awards", { count: String(criterion.awardCount) })}</p>
          </div>
          <div className="flex items-center gap-2">
            <Badge tone={criterion.isActive ? "success" : "neutral"} withDot>
              {criterion.isActive ? t("active") : t("inactive")}
            </Badge>
            <IconButton
              size="sm"
              variant="outline"
              icon={PencilSimpleIcon}
              label={t("editName", { name: criterion.name })}
              onClick={() => setEditing({ name: criterion.name, description: criterion.description })}
            />
            {criterion.isActive ? (
              <IconButton
                size="sm"
                variant="dangerOutline"
                icon={ProhibitIcon}
                label={t("deactivateName", { name: criterion.name })}
                onClick={() => setRemoving(true)}
              />
            ) : null}
          </div>
        </div>
        {notice ? <p role="status" className="text-sm font-medium text-success">{tm(notice)}</p> : null}
        {editing ? null : <ChangeErrors change={change} />}
        <Dialog open={editing !== null} title={t("editName", { name: criterion.name })} description={t("editDescription")} onClose={closeEditor}>
          {editing ? (
            <form onSubmit={saveDetails} noValidate aria-label={t("editName", { name: criterion.name })} className="flex flex-col gap-4">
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
        {criterion.policyVersions.length === 0 ? (
          <p className="text-sm text-text-muted">{t("noRule")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">{t("versionsCaption", { name: criterion.name })}</caption>
              <thead>
                <tr className="text-text-muted">
                  <th scope="col" className="px-3 py-2">{t("semester")}</th>
                  <th scope="col" className="px-3 py-2">{t("effectiveFrom")}</th>
                  <th scope="col" className="px-3 py-2">{t("range")}</th>
                  <th scope="col" className="px-3 py-2">{t("status")}</th>
                  <th scope="col" className="px-3 py-2"><span className="sr-only">{t("actions")}</span></th>
                </tr>
              </thead>
              <tbody>
                {criterion.policyVersions.map((v) => (
                  <VersionRow key={v.id} v={v} busy={change.pending} onPreview={() => showPreview(v)} onActivate={() => setActivating(v)} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {preview ? <PreviewPanel preview={preview} /> : null}
        {adding ? (
          <form onSubmit={create} noValidate aria-label={t("addRuleLabel", { name: criterion.name })} className="grid gap-4 sm:grid-cols-2">
            <SemesterSelect required value={form.semesterId} onChange={(v) => setForm((f) => ({ ...f, semesterId: v }))} error={fieldMessage(change.error, "semesterId")} />
            <FormField label={t("effectiveFromVn")} required error={fieldMessage(change.error, "activationAt")}>
              <TextInput type="datetime-local" value={form.activationAt} onChange={set("activationAt")} />
            </FormField>
            <FormField label={t("minPoints")} required error={fieldMessage(change.error, "minPoints")}>
              <TextInput inputMode="decimal" value={form.minPoints} onChange={set("minPoints")} />
            </FormField>
            <FormField label={t("maxPoints")} required error={fieldMessage(change.error, "maxPoints")}>
              <TextInput inputMode="decimal" value={form.maxPoints} onChange={set("maxPoints")} />
            </FormField>
            <FormField label={t("weight")} required error={fieldMessage(change.error, "weight")}>
              <TextInput inputMode="decimal" value={form.weight} onChange={set("weight")} />
            </FormField>
            <FormField label={t("cap")} required error={fieldMessage(change.error, "semesterCap")}>
              <TextInput inputMode="decimal" value={form.semesterCap} onChange={set("semesterCap")} />
            </FormField>
            <div className="flex gap-3 sm:col-span-2">
              <Button type="submit" isLoading={change.pending} disabled={!complete}>
                {t("saveDraft")}
              </Button>
              <Button variant="ghost" onClick={() => setAdding(false)}>
                {t("cancel")}
              </Button>
            </div>
          </form>
        ) : (
          <div>
            <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
              {t("addRule")}
            </Button>
          </div>
        )}
      </div>
      <ConfirmDialog open={activating !== null} title={t("activateTitle")} confirmLabel={t("activate")} onConfirm={activate} onCancel={() => setActivating(null)}>
        {activating ? t("activateBody", { semester: activating.semesterId, date: formatDate(activating.activationAt, locale) }) : null}
      </ConfirmDialog>
      <ConfirmDialog open={removing} title={t("deactivateTitle")} confirmLabel={t("deactivate")} confirmVariant="danger" onConfirm={deactivate} onCancel={() => setRemoving(false)}>
        {t("deactivateBody", { name: criterion.name })}
      </ConfirmDialog>
    </SurfaceCard>
  );
}

/** UC-30: criteria with their ranges and effective semesters; add criteria and rule versions (as drafts) with an impact preview. */
export function CriteriaSection() {
  const t = useTranslations("adminConfig.criteria");
  const list = useCriteria();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const change = useChange(() => list.retry());

  if (list.status === "forbidden") return <ForbiddenView dashboardHref="/admin/dashboard" />;

  async function add(event: FormEvent) {
    event.preventDefault();
    if (!code.trim() || !name.trim()) return;
    const created = await change.run(() => adminConfigService.createCriterion({ code, name, description }, ""));
    if (created) {
      setCode("");
      setName("");
      setDescription("");
      list.retry();
    }
  }

  return (
    <section aria-labelledby="criteria-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="criteria-heading" className="text-xl font-semibold text-heading">
          {t("sectionTitle")}
        </h2>
        <label className="flex items-center gap-2 text-sm text-text-muted">
          <input type="checkbox" checked={list.includeInactive} onChange={(e) => list.setIncludeInactive(e.target.checked)} />
          {t("showInactive")}
        </label>
      </div>
      {list.status === "loading" && !list.data ? <LoadingState label={t("loading")} /> : null}
      {list.status === "error" ? <ErrorState title={t("loadFailed")} description={toUserMessage(list.error, "load")} onRetry={list.retry} /> : null}
      {list.data && list.data.length === 0 ? <EmptyState title={t("none")} description={t("noneDescription")} /> : null}
      {list.data ? list.data.map((c) => <CriterionCard key={c.id} criterion={c} onChanged={list.retry} />) : null}
      <SurfaceCard className="p-6">
        <form onSubmit={add} noValidate aria-label={t("addTitle")} className="flex flex-col gap-4">
          <h3 className="text-lg font-semibold text-heading">{t("addTitle")}</h3>
          <ChangeErrors change={change} />
          <FormField label={t("code")} size="comfortable" required error={fieldMessage(change.error, "code")}>
            <TextInput value={code} onChange={(e) => setCode(e.target.value)} />
          </FormField>
          <FormField label={t("name")} size="comfortable" required error={fieldMessage(change.error, "name")}>
            <TextInput value={name} onChange={(e) => setName(e.target.value)} />
          </FormField>
          <FormField label={t("description")} size="comfortable">
            <TextInput value={description} onChange={(e) => setDescription(e.target.value)} />
          </FormField>
          <div>
            <Button type="submit" isLoading={change.pending} disabled={!code.trim() || !name.trim()}>
              {t("add")}
            </Button>
          </div>
        </form>
      </SurfaceCard>
    </section>
  );
}
