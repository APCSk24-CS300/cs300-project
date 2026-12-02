"use client";

import { useState, type FormEvent } from "react";
import { ForbiddenView } from "@/components/layout/ForbiddenView";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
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

const dateFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const TONE: Record<PolicyStatus, "success" | "warning" | "neutral" | "info"> = { active: "success", scheduled: "info", draft: "warning", superseded: "neutral" };
const EMPTY_POLICY: PolicyForm = { semesterId: "", activationAt: "", weight: "1", minPoints: "0", maxPoints: "10", semesterCap: "30" };

const fieldMessage = (error: unknown, field: string) => (isApiError(error) ? error.fieldErrors[field] : undefined);

function VersionRow({ v, onPreview, onActivate, busy }: { v: PolicyVersion; onPreview: () => void; onActivate: () => void; busy: boolean }) {
  return (
    <tr className="border-t border-divider align-top">
      <td className="px-3 py-2 tabular-nums">{v.semesterId}</td>
      <td className="px-3 py-2 tabular-nums">{dateFormat.format(v.activationAt)}</td>
      <td className="px-3 py-2 tabular-nums">
        {v.minPoints}–{v.maxPoints} points, weight {v.weight}, cap {v.semesterCap}
      </td>
      <td className="px-3 py-2">
        <Badge tone={TONE[v.status]} withDot>
          {PROTECTED_STATUS_LABEL[v.status]}
        </Badge>
        {v.isUsed ? <span className="ml-2 text-xs text-text-muted">used by awards, never changes</span> : null}
        {v.status === "scheduled" ? <p className="mt-1 text-xs text-text-muted">Takes effect on this date. The current rules stay active until then.</p> : null}
      </td>
      <td className="px-3 py-3">
        {v.status === "draft" ? (
          <div className="flex flex-nowrap justify-end gap-2">
            <Button size="sm" variant="outline" onClick={onPreview} disabled={busy} aria-label={`Preview impact of the ${v.semesterId} rule`}>
              Preview impact
            </Button>
            <Button size="sm" onClick={onActivate} disabled={busy} aria-label={`Activate the ${v.semesterId} rule`}>
              Activate
            </Button>
          </div>
        ) : null}
      </td>
    </tr>
  );
}

function PreviewPanel({ preview }: { preview: PolicyPreview }) {
  const [now] = useState(() => Date.now());
  const future = preview.proposedVersion.activationAt.getTime() > now;
  return (
    <Alert variant="info" title="Impact of activating this rule">
      <ul className="list-disc pl-4 text-sm">
        <li>Semesters affected: {preview.affectedSemesters.join(", ") || "none"}.</li>
        <li>
          {preview.currentVersion
            ? `It replaces the current rule (${preview.currentVersion.minPoints}–${preview.currentVersion.maxPoints} points) from ${dateFormat.format(preview.proposedVersion.activationAt)}.`
            : "There is no current rule for that semester."}
        </li>
        <li>Awards already made ({preview.existingAwardCount}) keep the rule they were made under; nothing is recalculated.</li>
        <li>Activities in the semester that use this criterion: {preview.affectedActivityCount}.</li>
        {future ? <li>Effective semester {preview.proposedVersion.semesterId} from {dateFormat.format(preview.proposedVersion.activationAt)}; the current rules stay active until then.</li> : null}
        {preview.warnings.map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ul>
    </Alert>
  );
}

function CriterionCard({ criterion, onChanged }: { criterion: Criterion; onChanged: () => void }) {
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
      setNotice("Rule version saved as a draft. Preview its impact, then activate it.");
      onChanged();
    }
  }

  async function saveDetails(event: FormEvent) {
    event.preventDefault();
    if (!editing || !editing.name.trim()) return;
    const saved = await change.run(() => adminConfigService.updateCriterion(criterion.id, editing, criterion.version, ""));
    if (saved) {
      setEditing(null);
      setNotice(`Criterion "${saved.name}" saved.`);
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
      setNotice(done.status === "scheduled" ? "Rule activated. It takes effect on its date; the current rules stay active until then." : "Rule activated.");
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
            <p className="text-sm text-text-muted">{criterion.awardCount} awards recorded</p>
          </div>
          <div className="flex items-center gap-2">
            <Badge tone={criterion.isActive ? "success" : "neutral"} withDot>
              {criterion.isActive ? "Active" : "Inactive"}
            </Badge>
            <Button size="sm" variant="outline" onClick={() => setEditing({ name: criterion.name, description: criterion.description })} aria-label={`Edit ${criterion.name}`}>
              Edit
            </Button>
            {criterion.isActive ? (
              <Button
                size="sm"
                variant="outline"
                className="border-danger/30 text-danger hover:border-danger/50 hover:bg-danger-surface"
                onClick={() => setRemoving(true)}
                aria-label={`Deactivate ${criterion.name}`}
              >
                Deactivate
              </Button>
            ) : null}
          </div>
        </div>
        {notice ? <p role="status" className="text-sm font-medium text-success">{notice}</p> : null}
        {editing ? null : <ChangeErrors change={change} />}
        <Dialog open={editing !== null} title={`Edit ${criterion.name}`} description="Change the name or description. Its scoring rule versions and the awards already made are not changed." onClose={closeEditor}>
          {editing ? (
            <form onSubmit={saveDetails} noValidate aria-label={`Edit ${criterion.name}`} className="flex flex-col gap-4">
              <ChangeErrors change={change} />
              <FormField label="Name" size="comfortable" required error={fieldMessage(change.error, "name")}>
                <TextInput value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
              </FormField>
              <FormField label="Description" size="comfortable">
                <TextInput value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
              </FormField>
              <div className="flex flex-wrap justify-end gap-3">
                <Button variant="ghost" onClick={closeEditor}>
                  Cancel
                </Button>
                <Button type="submit" isLoading={change.pending} disabled={!editing.name.trim()}>
                  Save criterion
                </Button>
              </div>
            </form>
          ) : null}
        </Dialog>
        {criterion.policyVersions.length === 0 ? (
          <p className="text-sm text-text-muted">No scoring rule yet. Add one for a semester.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Scoring rule versions of {criterion.name}</caption>
              <thead>
                <tr className="text-text-muted">
                  <th scope="col" className="px-3 py-2">Semester</th>
                  <th scope="col" className="px-3 py-2">Effective from</th>
                  <th scope="col" className="px-3 py-2">Range</th>
                  <th scope="col" className="px-3 py-2">Status</th>
                  <th scope="col" className="px-3 py-2"><span className="sr-only">Actions</span></th>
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
          <form onSubmit={create} noValidate aria-label={`Add a rule version to ${criterion.name}`} className="grid gap-4 sm:grid-cols-2">
            <SemesterSelect required value={form.semesterId} onChange={(v) => setForm((f) => ({ ...f, semesterId: v }))} error={fieldMessage(change.error, "semesterId")} />
            <FormField label="Effective from (Vietnam time)" required error={fieldMessage(change.error, "activationAt")}>
              <TextInput type="datetime-local" value={form.activationAt} onChange={set("activationAt")} />
            </FormField>
            <FormField label="Minimum points" required error={fieldMessage(change.error, "minPoints")}>
              <TextInput inputMode="decimal" value={form.minPoints} onChange={set("minPoints")} />
            </FormField>
            <FormField label="Maximum points" required error={fieldMessage(change.error, "maxPoints")}>
              <TextInput inputMode="decimal" value={form.maxPoints} onChange={set("maxPoints")} />
            </FormField>
            <FormField label="Weight" required error={fieldMessage(change.error, "weight")}>
              <TextInput inputMode="decimal" value={form.weight} onChange={set("weight")} />
            </FormField>
            <FormField label="Semester cap" required error={fieldMessage(change.error, "semesterCap")}>
              <TextInput inputMode="decimal" value={form.semesterCap} onChange={set("semesterCap")} />
            </FormField>
            <div className="flex gap-3 sm:col-span-2">
              <Button type="submit" isLoading={change.pending} disabled={!complete}>
                Save as draft
              </Button>
              <Button variant="ghost" onClick={() => setAdding(false)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <div>
            <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
              Add a rule version
            </Button>
          </div>
        )}
      </div>
      <ConfirmDialog open={activating !== null} title="Activate this rule version?" confirmLabel="Activate" onConfirm={activate} onCancel={() => setActivating(null)}>
        {activating ? `Semester ${activating.semesterId}, effective ${dateFormat.format(activating.activationAt)}. Earlier rules and awards already made are not changed.` : null}
      </ConfirmDialog>
      <ConfirmDialog open={removing} title="Deactivate this criterion?" confirmLabel="Deactivate" onConfirm={deactivate} onCancel={() => setRemoving(false)}>
        {`"${criterion.name}" can no longer be used for new awards. Its history is kept.`}
      </ConfirmDialog>
    </SurfaceCard>
  );
}

/** UC-30: criteria with their ranges and effective semesters; add criteria and rule versions (as drafts) with an impact preview. */
export function CriteriaSection() {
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
          Training-score criteria
        </h2>
        <label className="flex items-center gap-2 text-sm text-text-muted">
          <input type="checkbox" checked={list.includeInactive} onChange={(e) => list.setIncludeInactive(e.target.checked)} />
          Show inactive
        </label>
      </div>
      {list.status === "loading" && !list.data ? <LoadingState label="Loading criteria…" /> : null}
      {list.status === "error" ? <ErrorState title="The criteria could not be loaded" description={toUserMessage(list.error, "load")} onRetry={list.retry} /> : null}
      {list.data && list.data.length === 0 ? <EmptyState title="No criteria" description="Add the first training-score criterion below." /> : null}
      {list.data ? list.data.map((c) => <CriterionCard key={c.id} criterion={c} onChanged={list.retry} />) : null}
      <SurfaceCard className="p-6">
        <form onSubmit={add} noValidate aria-label="Add a criterion" className="flex flex-col gap-4">
          <h3 className="text-lg font-semibold text-heading">Add a criterion</h3>
          <ChangeErrors change={change} />
          <FormField label="Code" size="comfortable" required error={fieldMessage(change.error, "code")}>
            <TextInput value={code} onChange={(e) => setCode(e.target.value)} />
          </FormField>
          <FormField label="Name" size="comfortable" required error={fieldMessage(change.error, "name")}>
            <TextInput value={name} onChange={(e) => setName(e.target.value)} />
          </FormField>
          <FormField label="Description" size="comfortable">
            <TextInput value={description} onChange={(e) => setDescription(e.target.value)} />
          </FormField>
          <div>
            <Button type="submit" isLoading={change.pending} disabled={!code.trim() || !name.trim()}>
              Add criterion
            </Button>
          </div>
        </form>
      </SurfaceCard>
    </section>
  );
}
