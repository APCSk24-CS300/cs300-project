"use client";

import { useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormField } from "@/components/ui/FormField";
import { TextInput } from "@/components/ui/TextInput";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import type { ParticipationLocale } from "../participation-shared/locale";
import { attendanceApi, type AttendanceAmendment, type AttendanceConfirmation, type AttendancePreview, type AttendancePreviewData } from "./attendance-api";
import { attendanceB2, type AttendanceCopy } from "./attendance-b2-messages";
import { AttendanceResource } from "./AttendanceScreen";
import { ParticipationPager } from "./ParticipationPager";

type Row = AttendancePreviewData["items"][number];
function statusFor(row: Row, m: AttendanceCopy) {
  if (row.kind !== "input") return "";
  switch (row.disposition) {
    case "invalid": return m.invalidRow;
    case "duplicate": return m.duplicateRow;
    case "already_present": return m.existingRow;
    case "no_match": return m.noMatchRow;
    case "excluded": return m.excludedRow;
    case "accepted": return m.acceptedRow;
  }
}

export function AttendanceCounts({ counts, copy }: {
  counts: { added: number; removed: number; unchanged: number; final: number }; copy: AttendanceCopy;
}) {
  return <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
    <div><dt className="text-text-muted">{copy.added}</dt><dd className="font-semibold tabular-nums">{counts.added}</dd></div>
    <div><dt className="text-text-muted">{copy.removed}</dt><dd className="font-semibold tabular-nums">{counts.removed}</dd></div>
    <div><dt className="text-text-muted">{copy.unchanged}</dt><dd className="font-semibold tabular-nums">{counts.unchanged}</dd></div>
    <div><dt className="text-text-muted">{copy.total}</dt><dd className="font-semibold tabular-nums">{counts.final}</dd></div>
  </dl>;
}

function RepairInput({ rowId, rowNumber, copy, disabled, onAmend }: {
  rowId: string; rowNumber: number; copy: AttendanceCopy; disabled: boolean;
  onAmend: (change: AttendanceAmendment) => void;
}) {
  const [studentNumber, setStudentNumber] = useState("");
  return <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
    event.preventDefault();
    if (studentNumber.trim()) onAmend({ repairs: [{ rowId, studentNumber: studentNumber.trim() }] });
  }}>
    <FormField label={copy.correctedNumber + " · " + copy.line + " " + rowNumber} hideRequirementBadge>
      <TextInput value={studentNumber} onChange={event => setStudentNumber(event.currentTarget.value)}
        required maxLength={128} disabled={disabled} />
    </FormField>
    <Button className="!rounded-md" type="submit" disabled={disabled || !studentNumber.trim()} variant="activity" size="sm">{copy.repair}</Button>
    <Button className="!rounded-md" disabled={disabled} size="sm" variant="ghost" onClick={() => onAmend({ excludeRowIds: [rowId] })}>{copy.exclude}</Button>
  </form>;
}

export function AttendanceDraftReview({ draft, locale, busy, retryBody, onConfirm, onAmend, onReturn, onDiscard, blocked }: {
  draft: AttendancePreview; locale: ParticipationLocale; busy: boolean; retryBody?: AttendanceConfirmation;
  onConfirm: (body: AttendanceConfirmation) => void; onAmend: (change: AttendanceAmendment) => void;
  onReturn: () => void; onDiscard: () => void; blocked: boolean;
}) {
  const m = attendanceB2[locale];
  const { data } = draft;
  const file = data.source !== "manual";
  const [view, setView] = useState<AttendancePreviewData["view"]>(
    file || data.summary.invalid > 0 ? "input" : data.summary.removed > 0 ? "removed" : "final");
  const [page, setPage] = useState(1);
  const [ack, setAck] = useState(false);
  const [reason, setReason] = useState("");
  const resource = useAsyncResource(() => attendanceApi.get(draft, view, page), [draft.etag, view, page], !blocked);
  const active = resource.data?.data;
  const counts = data.summary;
  const showDeltas = data.operation !== null;
  const expired = active?.state === "expired" || data.state === "expired";
  const lockControls = busy || blocked || expired || Boolean(retryBody);
  const ready = retryBody || (active && resource.data?.etag === draft.etag && active.canSave && (!file || view === "final")
    && (!data.requiresDestructiveAcknowledgement || ack) && (!data.requiresReason || reason.trim()));
  const tabs = [{ value: "final", label: m.final }, { value: "added", label: m.added },
    { value: "removed", label: m.removed }, { value: "input", label: m.input }] as const;
  const inputCounts = [
    [m.submittedRows, counts.submitted], [m.duplicateRows, counts.duplicatesSkipped], [m.invalidRows, counts.invalid],
    [m.excludedRows, counts.excluded],
    ...(data.operation === "add" ? [[m.existingRows, counts.alreadyPresent]] : []),
    ...(data.operation === "remove" ? [[m.nonmatchingRows, counts.nonmatching]] : []),
  ] as const;
  return <SurfaceCard className="space-y-4 p-5">
    <h2 className="text-xl font-semibold text-heading">{m.review}</h2>
    {file && <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3 lg:grid-cols-6">
      {inputCounts.map(([label, count]) => <div key={label}>
        <dt className="text-text-muted">{label}</dt><dd className="font-semibold tabular-nums">{count}</dd>
      </div>)}
    </dl>}
    {file && <fieldset disabled={lockControls} className="space-y-2">
      <legend className="font-medium text-heading">{m.chooseOperation}</legend>
      <div className="flex flex-wrap gap-2">{data.applicableOperations.map(operation =>
        <Button className="!rounded-md" key={operation} size="sm" disabled={lockControls} aria-pressed={operation === data.operation}
          variant={operation === data.operation ? "activitySelected" : "activity"}
          onClick={() => onAmend({ operation })}>{m.operations[operation]}</Button>)}</div>
    </fieldset>}
    {showDeltas && <AttendanceCounts copy={m} counts={{ added: counts.added, removed: counts.removed,
      unchanged: counts.finalCount - counts.added, final: counts.finalCount }} />}
    {file && showDeltas && <p className="text-sm text-text-muted">{m.reviewFile}</p>}
    {data.operation === "replace" && <Alert variant="warning">{m.replaceWarning}</Alert>}
    {file && showDeltas && counts.submitted === counts.invalid + counts.excluded + counts.duplicatesSkipped &&
      <Alert variant="warning">{m.noUsableRows}</Alert>}
    {expired && <Alert variant="warning">{m.expiredDraft}</Alert>}
    {showDeltas && <div role="group" aria-label={m.reviewList} className="flex flex-wrap gap-2">
      {tabs.map(tab => <Button className="!rounded-md" key={tab.value} size="sm" variant={view === tab.value ? "activitySelected" : "activity"}
        aria-pressed={view === tab.value} disabled={busy} onClick={() => { setView(tab.value); setPage(1); }}>{tab.label}</Button>)}
    </div>}
    {!blocked && <AttendanceResource resource={resource} copy={m}>
      {active && <>
        <DataTable caption={m.reviewList} rows={active.items} rowKey={row => row.kind === "input" ? row.rowId : row.student.registrationId}
          empty={<EmptyState title={m.empty} />} columns={[
            ...(view === "input" && file ? [{ key: "row", header: m.line, cell: (row: Row) => row.kind === "input" ? row.rowNumber : null }] : []),
            { key: "number", header: m.number, cell: row => row.student?.studentNumber ?? (row.kind === "input" ? row.studentNumber ?? "—" : "—") },
            { key: "name", header: m.name, cell: row => row.student?.studentName ?? "—" },
            ...(view === "input" ? [{ key: "status", header: m.state, cell: (row: Row) => <div className="space-y-2">
              <p>{statusFor(row, m)}</p>
              {row.kind === "input" && row.disposition === "invalid" && (file ?
                showDeltas && <RepairInput copy={m} rowId={row.rowId} rowNumber={row.rowNumber}
                  disabled={lockControls} onAmend={onAmend} /> :
                <Button className="!rounded-md" disabled={lockControls} size="sm" variant="ghost"
                  onClick={() => onAmend({ excludeRowIds: [row.rowId] })}>{m.exclude}</Button>)}
            </div> }] : []),
          ]} />
        <ParticipationPager locale={locale} page={page} totalPages={active.pagination.totalPages} onChange={setPage} disabled={busy} />
      </>}
    </AttendanceResource>}
    {data.requiresDestructiveAcknowledgement && <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" className="size-4 accent-primary" checked={ack} disabled={lockControls}
        onChange={event => setAck(event.currentTarget.checked)} />{m.acknowledge}
    </label>}
    {data.requiresReason && <FormField label={m.reason} hideRequirementBadge>
      <TextInput value={reason} required maxLength={500} disabled={lockControls}
        onChange={event => setReason(event.currentTarget.value)} />
    </FormField>}
    <div className="flex flex-wrap gap-2">
      {!file && <Button className="!rounded-md" variant="ghost" disabled={busy || Boolean(retryBody)} onClick={onReturn}>{m.reviewChanges}</Button>}
      <Button className="!rounded-md" variant="ghost" disabled={busy || Boolean(retryBody)} onClick={onDiscard}>{m.cancel}</Button>
      {showDeltas && <Button className="!rounded-md" disabled={blocked || !ready} isLoading={busy} variant={data.requiresDestructiveAcknowledgement ? "danger" : "primary"}
        onClick={() => onConfirm(retryBody ?? { confirmed: true, acknowledgeDestructive: ack, ...(reason.trim() ? { reason: reason.trim() } : {}) })}>
        {retryBody ? m.retry : m.confirm}
      </Button>}
    </div>
  </SurfaceCard>;
}
