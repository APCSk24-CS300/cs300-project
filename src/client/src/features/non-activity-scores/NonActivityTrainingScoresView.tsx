"use client";

import { useRef, useState, type ReactNode } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FormField } from "@/components/ui/FormField";
import { LoadingState } from "@/components/ui/LoadingState";
import { Select, type SelectOption } from "@/components/ui/Select";
import { TextInput } from "@/components/ui/TextInput";
import { ParticipationPager } from "@/features/manager-participation/ParticipationPager";
import { participationInstant, participationLocale, type ParticipationLocale } from "@/features/participation-shared/locale";
import { useAsyncResource, type Resource } from "@/hooks/useAsyncResource";
import { isApiError } from "@/libs/api-client";
import type { components } from "@/types/openapi.gen";
import { countMessages } from "./messages";
import { nonActivityScoreApi as api, type CountReview } from "./non-activity-score-api";

type Schema = components["schemas"];
type Row = Schema["CountPreviewRow"];
type Messages = (typeof countMessages)[ParticipationLocale];
type Entry = { key: number; studentNumber: string; count: string };
type Edit = Omit<Entry, "key"> & { rowId: string; criterionId: string };
const emptyEntry = (key: number): Entry => ({ key, studentNumber: "", count: "" });
const selectable = (row: Row) => ["ready", "unchanged", "duplicate_group"].includes(row.disposition);

function labelError(code: string, messages: Messages) {
  const message = Object.hasOwn(messages, code) ? messages[code as keyof Messages] : undefined;
  return typeof message === "string" ? message : messages.error;
}

function displayPoints(value: string | null, locale: ParticipationLocale, showPlus = true) {
  if (value === null) return "—";
  const localized = locale === "vi" ? value.replace(".", ",") : value;
  return showPlus && /^(?:[1-9]|0\.[0-9]*[1-9])/.test(value) ? "+" + localized : localized;
}

function validCount(value: string) {
  return /^\d+$/.test(value.trim()) && Number(value) <= 2147483647;
}

function Options<T>({ resource, messages, empty, children }: {
  resource: Resource<{ items: T[] }>; messages: Messages; empty: string; children: (items: T[]) => ReactNode;
}) {
  if (resource.status === "loading") return <LoadingState label={messages.loading} />;
  if (!resource.data) {
    return <div role="alert"><ErrorState title={labelError(isApiError(resource.error) ? resource.error.code : "", messages)}
      onRetry={resource.retry} retryLabel={messages.retry} /></div>;
  }
  return resource.data.items.length ? children(resource.data.items) : <EmptyState title={empty} />;
}

function Picker({ label, value, options, onChange, placeholder, disabled }: {
  label: string; value: string; options: SelectOption[]; onChange: (value: string) => void; placeholder: string; disabled?: boolean;
}) {
  return <FormField label={label} hideRequirementBadge>
    <Select value={value} placeholder={placeholder} options={options} disabled={disabled} onChange={event => onChange(event.target.value)} />
  </FormField>;
}

function EntryFields({ value, onChange, messages: m, disabled }: {
  value: Omit<Entry, "key">; onChange: (value: Omit<Entry, "key">) => void; messages: Messages; disabled?: boolean;
}) {
  return <>
    <FormField label={m.student} hideRequirementBadge>
      <TextInput value={value.studentNumber} disabled={disabled} onChange={event => onChange({ ...value, studentNumber: event.target.value })} />
    </FormField>
    <FormField label={m.submitted} hideRequirementBadge>
      <TextInput inputMode="numeric" value={value.count} disabled={disabled} onChange={event => onChange({ ...value, count: event.target.value })} />
    </FormField>
  </>;
}

export function NonActivityTrainingScoresView({ language }: { language?: string }) {
  const locale = participationLocale(language);
  const m = countMessages[locale];
  const [facultyId, setFaculty] = useState("");
  const [semesterId, setSemester] = useState("");
  const [criterionId, setCriterion] = useState("");
  const [entries, setEntries] = useState<Entry[]>([emptyEntry(1)]);
  const nextEntry = useRef(2);
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<CountReview>();
  const [selected, setSelected] = useState<Row[]>([]);
  const [receipt, setReceipt] = useState<Schema["CountReceipt"]>();
  const [receiptRows, setReceiptRows] = useState<Row[]>([]);
  const [cancelled, setCancelled] = useState(false);
  const [editing, setEditing] = useState<Edit>();
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState("");
  const [acknowledged, setAcknowledged] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [recovery, setRecovery] = useState("");
  const busy = useRef(false);
  const scope = { facultyId, semesterId };
  const faculties = useAsyncResource(api.faculties, []);
  const semesters = useAsyncResource(() => api.semesters(facultyId), [facultyId], Boolean(facultyId));
  const criteria = useAsyncResource(() => api.criteria(scope), [facultyId, semesterId], Boolean(facultyId && semesterId));
  const policyOptions = criteria.data?.items.map(item => ({
    value: item.criterionId,
    label: `${item.code} · ${m.criterionNames[item.code as keyof typeof m.criterionNames] ?? item.label} (${displayPoints(item.pointsPerOccurrence, locale, false)})`,
  })) ?? [];
  const chosenPolicy = criteria.data?.items.find(item => item.criterionId === criterionId);
  const reductions = selected.filter(row => row.requiresReductionConfirmation);
  const previewState = preview?.data.state;
  const terminal = previewState === "expired" || previewState === "cancelled" || previewState === "confirmed" ||
    ["IMPORT_EXPIRED", "INVALID_STATE", "ALREADY_CONFIRMED"].includes(recovery);
  const stale = recovery === "STALE_PREVIEW" || recovery === "PRECONDITION_FAILED";
  const locked = Boolean(preview) || pending;
  const rowActionsDisabled = pending || terminal || stale;

  function clearConfirmation() {
    setConfirming(false);
    setReason("");
    setAcknowledged([]);
  }

  function updateReview(review: CountReview) {
    setPreview(review);
    setRecovery("");
    setSelected([]);
    setEditing(undefined);
    clearConfirmation();
  }

  function returnToEntry() {
    setPreview(undefined);
    setRecovery("");
    setSelected([]);
    setError("");
    setFile(undefined);
  }

  function resetResults() {
    setReceipt(undefined);
    setCancelled(false);
    setError("");
  }

  async function run(action: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      await action();
    } catch (failure) {
      const code = isApiError(failure) ? failure.code : "UNKNOWN";
      setError(code);
      if (["STALE_PREVIEW", "PRECONDITION_FAILED", "IMPORT_EXPIRED", "INVALID_STATE", "ALREADY_CONFIRMED"].includes(code)) {
        setRecovery(code);
        setSelected([]);
        setEditing(undefined);
        clearConfirmation();
      }
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  function begin(body: Schema["CountProposal"] | FormData) {
    resetResults();
    void run(async () => {
      updateReview(await api.create(body));
      setFile(undefined);
    });
  }

  function changeScope(nextFaculty: string, nextSemester: string) {
    setFaculty(nextFaculty);
    setSemester(nextSemester);
    setCriterion("");
    setFile(undefined);
    resetResults();
  }

  function manual() {
    if (!entries.every(entry => entry.studentNumber.trim() && validCount(entry.count))) {
      setError("enterBoth");
      return;
    }
    begin({ ...scope, rows: entries.map(entry => ({
      studentNumber: entry.studentNumber.trim(), occurrenceCount: Number(entry.count), criterionId,
    })) });
  }

  function repair(body: Schema["CountRepair"]) {
    if (!preview) return;
    void run(async () => updateReview(await api.repair(preview.data.previewId, preview.etag, body)));
  }

  function pageTo(page: number) {
    if (!preview) return;
    void run(async () => {
      const result = await api.get(preview.data.previewId, page);
      if (result.etag !== preview.etag || result.data.state !== "review") updateReview(result);
      else setPreview(result);
    });
  }

  function cancel() {
    if (!preview) return;
    void run(async () => {
      await api.cancel(preview.data.previewId, preview.etag);
      returnToEntry();
      setCancelled(true);
    });
  }

  function confirm() {
    if (!preview || !reason.trim() || reductions.length !== acknowledged.length) return;
    void run(async () => {
      const result = await api.confirm(preview.data.previewId, preview.etag, {
        rowIds: selected.map(row => row.rowId), reductionConfirmations: acknowledged, reason: reason.trim(),
      });
      setReceipt(result);
      setReceiptRows(selected);
      setEntries([emptyEntry(nextEntry.current++)]);
      clearConfirmation();
      returnToEntry();
    });
  }

  const failure = error && <Alert variant="error">{labelError(error, m)}</Alert>;
  const previewData = preview?.data;
  const statusError = previewState === "expired" ? m.IMPORT_EXPIRED : previewState === "cancelled" ? m.INVALID_STATE :
    previewState === "confirmed" ? m.ALREADY_CONFIRMED : undefined;

  return <main lang={locale} className="space-y-6 p-4 sm:p-6">
    <h1 className="text-2xl font-semibold">{m.title}</h1>
    <div className="grid gap-3 sm:grid-cols-3">
      <Options resource={faculties} messages={m} empty={m.noFaculty}>{items =>
        <Picker label={m.faculty} value={facultyId} placeholder={m.choose} disabled={locked}
          options={items.map(item => ({ value: item.facultyId,
            label: locale === "vi" && item.facultyId === "120" ? "Công nghệ thông tin" : item.name }))}
          onChange={value => changeScope(value, "")} />}</Options>
      {facultyId && <Options resource={semesters} messages={m} empty={m.noSemester}>{items =>
        <Picker label={m.semester} value={semesterId} placeholder={m.choose} disabled={locked}
          options={items.map(item => ({ value: item.semesterId, label: `${m.term} ${item.name} · ${item.academicYear}` }))}
          onChange={value => changeScope(facultyId, value)} />}</Options>}
      {semesterId && <Options resource={criteria} messages={m} empty={m.noCriteria}>{() =>
        <div className="space-y-1">
          <Picker label={m.criterion} value={criterionId} placeholder={m.choose} disabled={locked}
            options={policyOptions} onChange={value => { setCriterion(value); resetResults(); }} />
          {chosenPolicy && <p className="text-sm text-text-muted">
            {m.fixed} {displayPoints(chosenPolicy.pointsPerOccurrence, locale, false)}
          </p>}
        </div>}</Options>}
    </div>

    {pending && <p role="status">{m.pending}</p>}
    {!editing && !confirming && failure}
    {cancelled && <Alert variant="success">{m.cancelled}</Alert>}
    {receipt && <section className="space-y-3" aria-label={m.updated}>
      <Alert variant="success">{m.updated}</Alert>
      <dl className="text-sm text-text-muted">
        <div className="flex flex-wrap gap-x-2"><dt>{m.confirmedAt}</dt><dd>{participationInstant(receipt.confirmedAt, locale)}</dd></div>
        {receipt.auditRef && <div className="flex flex-wrap gap-x-2"><dt>{m.auditRef}</dt><dd className="break-all">{receipt.auditRef}</dd></div>}
      </dl>
      <DataTable caption={m.updated} rows={receipt.resultRows} rowKey={row => row.rowId} columns={[
        { key: "student", header: m.student, cell: row => receiptRows.find(item => item.rowId === row.rowId)?.studentNumber ?? "—" },
        { key: "old", header: m.existing, cell: row => row.beforeCount },
        { key: "new", header: m.submitted, cell: row => row.afterCount },
        { key: "effect", header: m.impact, cell: row => displayPoints(row.signedScoreChange, locale) },
        { key: "status", header: m.status, cell: row => m[row.outcome] },
      ]} />
    </section>}

    {!previewData && policyOptions.length > 0 && <div className="grid items-start gap-4 lg:grid-cols-2">
      {criterionId && <section className="space-y-3 rounded-xl border border-divider bg-surface p-4" aria-label={m.manual}>
        <h2 className="text-lg font-semibold">{m.manual}</h2>
        {entries.map((entry, index) =>
          <fieldset key={entry.key} className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <legend className="sr-only">{m.row} {index + 1}</legend>
            <EntryFields value={entry} messages={m} disabled={pending}
              onChange={value => setEntries(items => items.map(item => item.key === entry.key ? { ...item, ...value } : item))} />
            {entries.length > 1 && <Button variant="secondary" disabled={pending}
              aria-label={`${m.remove} ${m.row.toLowerCase()} ${index + 1}`}
              onClick={() => setEntries(items => items.filter(item => item.key !== entry.key))}>{m.remove}</Button>}
          </fieldset>)}
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={pending || entries.length >= 5000}
            onClick={() => setEntries([...entries, emptyEntry(nextEntry.current++)])}>{m.add}</Button>
          <Button disabled={pending} onClick={manual}>{m.previewManual}</Button>
        </div>
      </section>}
      <section className="space-y-3 rounded-xl border border-divider bg-surface p-4" aria-label={m.upload}>
        <h2 className="text-lg font-semibold">{m.upload}</h2>
        <FormField label={m.file} hint={m.csvHint} hideRequirementBadge>
          <TextInput type="file" accept=".csv,text/csv" disabled={pending} onChange={event => setFile(event.target.files?.[0])} />
        </FormField>
        <Button disabled={pending || !file} onClick={() => {
          if (!file) return;
          const form = new FormData();
          form.set("facultyId", facultyId);
          form.set("semesterId", semesterId);
          form.set("file", file);
          begin(form);
        }}>{m.previewFile}</Button>
      </section>
    </div>}

    {preview && previewData && <section className="space-y-3" aria-label={m.preview} aria-busy={pending}>
      <h2 className="text-xl font-semibold">{m.preview}</h2>
      {statusError && <Alert variant="warning">{statusError}</Alert>}
      <DataTable caption={m.preview} rows={previewData.rows.items} rowKey={row => row.rowId}
        empty={<EmptyState title={m.empty} />} columns={[
          { key: "select", header: m.select, cell: row => selectable(row) && <input type="checkbox" disabled={rowActionsDisabled}
            aria-label={`${m.select} ${row.rowNumbers.length > 1 ? m.rows.toLowerCase() : m.row.toLowerCase()} ${row.rowNumbers.join(", ")}`}
            checked={selected.some(item => item.rowId === row.rowId)}
            onChange={event => {
              const checked = event.target.checked;
              setSelected(items => checked ? [...items, row] : items.filter(item => item.rowId !== row.rowId));
            }} /> },
          { key: "references", header: m.rows, cell: row => row.rowNumbers.join(", ") },
          { key: "student", header: m.student, cell: row => row.studentNumber ?? "—" },
          { key: "criterion", header: m.criterion, cell: row => row.criterionId ?? "—" },
          { key: "current", header: m.existing, cell: row => row.currentCount ?? "—" },
          { key: "submitted", header: m.submitted, cell: row => row.submittedCount ?? "—" },
          { key: "change", header: m.impact, cell: row => displayPoints(row.signedScoreChange, locale) },
          { key: "status", header: m.status, cell: row => <>
            <p>{m[row.disposition]}</p>
            {row.requiresReductionConfirmation && <p className="font-semibold text-warning">{m.reduction}</p>}
            {row.issues.map(issue => <p key={issue.code} className="text-sm text-text-muted">{labelError(issue.code, m)}</p>)}
          </> },
          { key: "actions", header: m.actions, cell: row => row.disposition !== "excluded" && !terminal &&
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" disabled={rowActionsDisabled} aria-label={`${m.repair} ${m.row.toLowerCase()} ${row.rowNumbers.join(", ")}`}
                onClick={() => setEditing({ rowId: row.rowId, studentNumber: row.studentNumber ?? "",
                  count: row.submittedCount === null ? "" : String(row.submittedCount), criterionId: row.criterionId ?? criterionId })}>
                {m.repair}
              </Button>
              <Button variant="secondary" disabled={rowActionsDisabled} aria-label={`${m.exclude} ${m.row.toLowerCase()} ${row.rowNumbers.join(", ")}`}
                onClick={() => repair({ excludeRowIds: [row.rowId] })}>{m.exclude}</Button>
            </div> },
        ]} />
      <ParticipationPager locale={locale} page={previewData.rows.pagination.page} totalPages={previewData.rows.pagination.totalPages}
        onChange={pageTo} disabled={rowActionsDisabled} />
      <div className="flex flex-wrap gap-2">
        {terminal ? <Button onClick={returnToEntry}>{m.back}</Button> : <>
          <Button variant="secondary" disabled={pending} onClick={cancel}>{m.cancel}</Button>
          {stale ? <Button disabled={pending} onClick={() => {
            if (recovery === "PRECONDITION_FAILED") void run(async () => updateReview(await api.get(previewData.previewId)));
            else repair({});
          }}>{m.refresh}</Button> :
            <Button disabled={pending || !selected.length}
              onClick={() => { setError(""); setConfirming(true); }}>{m.confirm}</Button>}
        </>}
      </div>
    </section>}

    <Dialog open={Boolean(editing)} title={m.repair} onClose={() => { if (!pending) { setEditing(undefined); setError(""); } }}>
      {editing && <div className="space-y-3">
        {failure}
        <EntryFields value={editing} messages={m} disabled={pending} onChange={value => setEditing({ ...editing, ...value })} />
        <Picker label={m.criterion} value={editing.criterionId} placeholder={m.choose} options={policyOptions} disabled={pending}
          onChange={value => setEditing({ ...editing, criterionId: value })} />
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={pending} onClick={() => { setEditing(undefined); setError(""); }}>{m.close}</Button>
          <Button disabled={pending || !editing.studentNumber.trim() || !validCount(editing.count) || !editing.criterionId}
            onClick={() => repair({ edits: [{ rowId: editing.rowId, studentNumber: editing.studentNumber,
              occurrenceCount: Number(editing.count), criterionId: editing.criterionId }] })}>{m.save}</Button>
        </div>
      </div>}
    </Dialog>

    <Dialog open={confirming} title={m.confirm} description={m.reviewPrompt} onClose={() => { if (!pending) clearConfirmation(); }}>
      <div className="space-y-3">
        {failure}
        <ul className="max-h-48 space-y-1 overflow-y-auto">
          {selected.map(row => <li key={row.rowId} className="text-sm">
            {row.studentNumber} · {row.criterionId} · {row.currentCount} → {row.submittedCount} ({displayPoints(row.signedScoreChange, locale)})
          </li>)}
        </ul>
        {reductions.map(row => <label key={row.rowId} className="flex gap-2 text-sm font-semibold">
          <input type="checkbox" disabled={pending} checked={acknowledged.includes(row.rowId)} onChange={event => {
            const checked = event.target.checked;
            setAcknowledged(items => checked ? [...items, row.rowId] : items.filter(id => id !== row.rowId));
          }} />
          {m.acknowledge} {row.studentNumber} · {row.criterionId} ({row.currentCount} → {row.submittedCount})
        </label>)}
        <FormField label={m.reason} hideRequirementBadge required>
          <TextInput value={reason} disabled={pending} onChange={event => setReason(event.target.value)} />
        </FormField>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={pending} onClick={clearConfirmation}>{m.close}</Button>
          <Button disabled={pending || !reason.trim() || acknowledged.length !== reductions.length} onClick={confirm}>{m.submit}</Button>
        </div>
      </div>
    </Dialog>
  </main>;
}
