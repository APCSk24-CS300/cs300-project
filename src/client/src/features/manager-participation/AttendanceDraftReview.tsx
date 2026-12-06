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
import { attendanceApi, type AttendanceConfirmation, type AttendancePreview, type AttendancePreviewData } from "./attendance-api";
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
    case "accepted": return "";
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

export function AttendanceDraftReview({ draft, locale, busy, retryBody, onConfirm, onExclude, onReturn, onDiscard, blocked }: {
  draft: AttendancePreview; locale: ParticipationLocale; busy: boolean; retryBody?: AttendanceConfirmation;
  onConfirm: (body: AttendanceConfirmation) => void; onExclude: (rowId: string) => void; onReturn: () => void; onDiscard: () => void; blocked: boolean;
}) {
  const m = attendanceB2[locale];
  const { data } = draft;
  const [view, setView] = useState<AttendancePreviewData["view"]>(data.summary.invalid > 0 ? "input" : data.summary.removed > 0 ? "removed" : "final");
  const [page, setPage] = useState(1);
  const [ack, setAck] = useState(false);
  const [reason, setReason] = useState("");
  const resource = useAsyncResource(() => attendanceApi.get(draft, view, page), [draft.etag, view, page]);
  const active = resource.data?.data;
  const counts = data.summary;
  const lockControls = busy || blocked || Boolean(retryBody);
  const ready = retryBody || (active && resource.data?.etag === draft.etag && active.canSave && (!data.requiresDestructiveAcknowledgement || ack)
    && (!data.requiresReason || reason.trim()));
  const tabs = [{ value: "final", label: m.final }, { value: "added", label: m.added },
    { value: "removed", label: m.removed }, { value: "input", label: m.input }] as const;
  return <SurfaceCard className="space-y-4 p-5">
    <h2 className="text-xl font-semibold text-heading">{m.review}</h2>
    <AttendanceCounts copy={m} counts={{ added: counts.added, removed: counts.removed,
      unchanged: Math.max(0, counts.finalCount - counts.added), final: counts.finalCount }} />
    {data.operation === "replace" && <Alert variant="warning">{m.replaceWarning}</Alert>}
    <div role="group" aria-label={m.reviewList} className="flex flex-wrap gap-2">
      {tabs.map(tab => <Button key={tab.value} size="sm" variant={view === tab.value ? "activitySelected" : "activity"}
        aria-pressed={view === tab.value} disabled={busy} onClick={() => { setView(tab.value); setPage(1); }}>{tab.label}</Button>)}
    </div>
    {!blocked && <AttendanceResource resource={resource} copy={m}>
      {active && <>
        <DataTable caption={m.reviewList} rows={active.items} rowKey={row => row.kind === "input" ? row.rowId : row.student.registrationId}
          empty={<EmptyState title={m.empty} />} columns={[
            { key: "number", header: m.number, cell: row => row.student?.studentNumber ?? (row.kind === "input" ? row.studentNumber ?? "—" : "—") },
            { key: "name", header: m.name, cell: row => row.student?.studentName ?? "—" },
            ...(view === "input" ? [{ key: "status", header: m.state, cell: (row: Row) => <span className="flex flex-wrap items-center gap-2">
              {statusFor(row, m)}
              {row.kind === "input" && row.disposition === "invalid" &&
                <Button disabled={lockControls} size="sm" variant="ghost" onClick={() => onExclude(row.rowId)}>{m.exclude}</Button>}
            </span> }] : []),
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
      <Button variant="ghost" disabled={busy || Boolean(retryBody)} onClick={onReturn}>{m.reviewChanges}</Button>
      <Button variant="ghost" disabled={busy || Boolean(retryBody)} onClick={onDiscard}>{m.cancel}</Button>
      <Button disabled={blocked || !ready} isLoading={busy} variant={data.requiresDestructiveAcknowledgement ? "danger" : "primary"}
        onClick={() => onConfirm(retryBody ?? { confirmed: true, acknowledgeDestructive: ack, ...(reason.trim() ? { reason: reason.trim() } : {}) })}>
        {retryBody ? m.retry : m.confirm}
      </Button>
    </div>
  </SurfaceCard>;
}
