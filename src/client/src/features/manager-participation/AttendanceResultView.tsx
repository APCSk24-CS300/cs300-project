"use client";

import { useRef, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import { Select } from "@/components/ui/Select";
import { TextInput } from "@/components/ui/TextInput";
import { useActivity, useActivityList } from "@/features/manager-activities/hooks/useManagerActivities";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { isApiError } from "@/libs/api-client";
import { formatActivityTime } from "@/libs/format";
import { participationLocale, type ParticipationLocale } from "../participation-shared/locale";
import { attendanceApi, type AttendancePreview, type AttendanceState } from "./attendance-api";
import { attendanceMessages } from "./attendance-messages";
import { ParticipationPager } from "./ParticipationPager";
import { ParticipationReviewView } from "./ParticipationReviewView";

type Labels = (typeof attendanceMessages)[ParticipationLocale];
const stateOptions = (m: Labels) => (["attended", "absent"] as const).map(value => ({ value, label: m[value] }));

function errorLabel(error: unknown, messages: Labels) {
  return isApiError(error) ? messages[error.code as keyof Labels] ?? messages.error : messages.error;
}

export function AttendanceResultView({ language }: { language?: string } = {}) {
  const locale = participationLocale(language);
  const m = attendanceMessages[locale];
  const [activityId, setActivityId] = useState("");
  const [page, setPage] = useState(1);
  const activities = useActivityList({ page, limit: 50 });
  const options = activities.data?.items.filter(item => item.canManage).map(item => ({ value: item.activityId, label: item.title })) ?? [];
  return (
    <main lang={locale} className="space-y-6 p-4 sm:p-6">
      <h1 className="text-2xl font-semibold">{m.title}</h1>
      {activities.status === "loading" && <LoadingState label={m.loading} />}
      {activities.status !== "success" && activities.status !== "loading" &&
        <ErrorState title={errorLabel(activities.error, m)} onRetry={activities.retry} retryLabel={m.retry} />}
      {activities.data && <>
        {options.length ? <Select aria-label={m.activity} options={options} value={activityId} placeholder={m.choose}
          onChange={event => setActivityId(event.target.value)} /> : <EmptyState title={m.noActivities} />}
        <ParticipationPager locale={locale} page={page} totalPages={activities.data.totalPages} onChange={next => {
          setActivityId("");
          setPage(next);
        }} />
      </>}
      {activityId && <ActivityAttendance key={activityId} id={activityId} locale={locale} />}
    </main>
  );
}

function ActivityAttendance({ id, locale }: { id: string; locale: ParticipationLocale }) {
  const activity = useActivity(id);
  const m = attendanceMessages[locale];
  const [sessionId, setSessionId] = useState("");
  if (activity.status === "loading") return <LoadingState label={m.loading} />;
  if (!activity.data) return <ErrorState title={errorLabel(activity.error, m)} onRetry={activity.retry} retryLabel={m.retry} />;
  const sessions = activity.data.activity.sessions;
  return <>
    <section className="space-y-4" aria-label={m.attendance}>
      <h2 className="text-xl font-semibold">{m.attendance}</h2>
      {sessions.length ? <Select aria-label={m.session} value={sessionId} placeholder={m.choose}
        options={sessions.map(session => ({ value: session.sessionId, label: formatActivityTime(new Date(session.startsAt), new Date(session.endsAt)) }))}
        onChange={event => setSessionId(event.target.value)} /> : <EmptyState title={m.noSessions} />}
      {sessionId && <SessionAttendance key={sessionId} activityId={id} sessionId={sessionId} locale={locale} />}
    </section>
    <ParticipationReviewView activityId={id} locale={locale} />
  </>;
}

function SessionAttendance({ activityId, sessionId, locale }: { activityId: string; sessionId: string; locale: ParticipationLocale }) {
  const m = attendanceMessages[locale];
  const [page, setPage] = useState(1);
  const [draft, setDraft] = useState<Record<string, AttendanceState>>({});
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<AttendancePreview>();
  const [selected, setSelected] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const busy = useRef(false);
  const roster = useAsyncResource(() => attendanceApi.roster(activityId, sessionId, page), [activityId, sessionId, page]);
  const current = roster.data;

  async function run(action: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (failure) {
      setError(errorLabel(failure, m));
    } finally {
      setPending(false);
      busy.current = false;
    }
  }

  function updatePreview(value: AttendancePreview, reset = true) {
    setPreview(value);
    if (reset) setSelected([]);
  }

  const selection = Object.entries(draft).map(([registrationId, attendanceState]) => ({ registrationId, attendanceState }));
  const id = preview?.data.previewId;
  return <div className="space-y-4" aria-busy={pending}>
    {pending && <p role="status">{m.pending}</p>}
    {notice && <Alert variant="success">{notice}</Alert>}
    {error && <Alert variant="error">{error}</Alert>}
    {roster.status === "loading" && <LoadingState label={m.loading} />}
    {roster.status !== "success" && roster.status !== "loading" &&
      <ErrorState title={errorLabel(roster.error, m)} onRetry={roster.retry} retryLabel={m.retry} />}
    {current?.evidenceStatus === "unavailable" && <Alert variant="warning">{m.ATTENDANCE_EVIDENCE_UNAVAILABLE}</Alert>}
    {current?.evidenceStatus === "supported" && <>
      <DataTable caption={m.attendance} rows={current.roster.items} rowKey={row => row.registrationId}
        empty={<EmptyState title={m.empty} />} columns={[
          { key: "student", header: m.student, cell: row => `${row.studentName} (${row.studentNumber})` },
          { key: "current", header: m.current, cell: row => m[row.attendanceState] },
          { key: "proposed", header: m.proposed, cell: row => (
            <Select aria-label={`${m.proposed} ${row.studentName}`} disabled={pending || Boolean(preview)}
              value={draft[row.registrationId] ?? ""} placeholder={m.choose} options={stateOptions(m)}
              onChange={event => {
                const value = event.target.value;
                setDraft(previous => {
                  const next = { ...previous };
                  if (value === "attended" || value === "absent") next[row.registrationId] = value;
                  else delete next[row.registrationId];
                  return next;
                });
              }} />
          ) },
        ]} />
      <ParticipationPager locale={locale} page={page} totalPages={current.roster.pagination.totalPages} onChange={setPage} />
      {!preview && <div className="flex flex-wrap items-center gap-3">
        <Button disabled={pending || !selection.length} onClick={() => void run(async () =>
          updatePreview(await attendanceApi.create(activityId, sessionId, { rows: selection, intent: "record" })))}>
          {m.manual}
        </Button>
        <TextInput aria-label={m.upload} type="file" accept=".csv,.xlsx" disabled={pending} onChange={event => setFile(event.target.files?.[0])} />
        <Button disabled={pending || !file} onClick={() => void run(async () => {
          if (!file) return;
          const body = new FormData();
          body.set("intent", "record");
          body.set("file", file);
          updatePreview(await attendanceApi.create(activityId, sessionId, body));
        })}>{m.file}</Button>
      </div>}
    </>}
    {preview && id && <section aria-label={m.preview} className="space-y-3 rounded-xl border border-divider p-4">
      <h3 className="font-semibold">{m.preview}</h3>
      {preview.data.state !== "review" && <Alert variant="warning">{preview.data.state === "expired" ? m.IMPORT_EXPIRED : m.INVALID_STATE}</Alert>}
      <DataTable caption={m.preview} rows={preview.data.rows.items} rowKey={row => `${preview.etag}:${row.rowId}`} columns={[
        { key: "select", header: m.select, cell: row => (
          <input type="checkbox" aria-label={`${m.select} ${row.rowId}`} checked={selected.includes(row.rowId)}
            disabled={pending || preview.data.state !== "review" || !["ready", "unchanged"].includes(row.disposition)}
            onChange={event => setSelected(event.target.checked ? [...selected, row.rowId] : selected.filter(key => key !== row.rowId))} />
        ) },
        { key: "row", header: m.row, cell: row => row.rowNumbers.join(", ") },
        { key: "current", header: m.current, cell: row => row.currentState ? m[row.currentState] : "—" },
        { key: "proposed", header: m.proposed, cell: row => row.proposedState ? m[row.proposedState] : "—" },
        { key: "issues", header: m.preview, cell: row => <>{m[row.disposition]}{row.issues.map(issue => (
          <p key={issue.code}>{m[issue.code as keyof Labels] ?? issue.message}</p>
        ))}</> },
        { key: "repair", header: m.repair, cell: row => (
          <RepairRow locale={locale} row={row} disabled={pending || preview.data.state !== "review"}
            update={repair => void run(async () => updatePreview(await attendanceApi.repair(id, preview.etag, repair)))} />
        ) },
      ]} />
      <ParticipationPager locale={locale} page={preview.data.rows.pagination.page}
        totalPages={preview.data.rows.pagination.totalPages} disabled={pending} onChange={next => void run(async () => {
          const result = await attendanceApi.get(id, next);
          updatePreview(result, result.etag !== preview.etag);
        })} />
      <div className="flex flex-wrap gap-2">
        <Button disabled={pending || !selected.length || preview.data.state !== "review"} onClick={() => setConfirming(true)}>{m.confirm}</Button>
        <Button variant="ghost" disabled={pending} onClick={() => void run(async () => updatePreview(await attendanceApi.get(id, 1)))}>{m.reload}</Button>
        <Button variant="ghost" disabled={pending || preview.data.state !== "review"} onClick={() => void run(async () => {
          await attendanceApi.cancel(id, preview.etag);
          setPreview(undefined);
          setSelected([]);
          setNotice(m.cancelled);
        })}>{m.cancel}</Button>
        <Button variant="ghost" disabled={pending} onClick={() => { setPreview(undefined); setSelected([]); }}>{m.dismiss}</Button>
      </div>
      <ConfirmDialog open={confirming} title={m.confirm} confirmLabel={m.confirm} cancelLabel={m.dismiss}
        confirmDisabled={pending} onCancel={() => setConfirming(false)} onConfirm={() => {
          setConfirming(false);
          void run(async () => {
            const result = await attendanceApi.confirm(id, preview.etag, selected);
            setPreview(undefined);
            setSelected([]);
            setDraft({});
            setFile(undefined);
            setNotice(result.auditRef ? `${m.saved} · ${m.audit} ${result.auditRef}` : m.saved);
            roster.retry();
          });
        }}>{m.confirmText} ({selected.length})</ConfirmDialog>
    </section>}
  </div>;
}

function RepairRow({ locale, row, disabled, update }: {
  locale: ParticipationLocale;
  row: AttendancePreview["data"]["rows"]["items"][number];
  disabled: boolean;
  update: (value: Parameters<typeof attendanceApi.repair>[2]) => void;
}) {
  const m = attendanceMessages[locale];
  const [studentNumber, setStudentNumber] = useState("");
  const [state, setState] = useState<AttendanceState>(row.proposedState ?? "attended");
  return <div className="flex flex-wrap gap-2">
    <TextInput aria-label={`${m.studentNumber} ${row.rowId}`} placeholder={m.studentNumber} value={studentNumber}
      disabled={disabled} onChange={event => setStudentNumber(event.target.value)} />
    <Select aria-label={`${m.proposed} ${row.rowId}`} value={state} disabled={disabled} options={stateOptions(m)}
      onChange={event => setState(event.target.value === "absent" ? "absent" : "attended")} />
    <Button size="sm" disabled={disabled || (!studentNumber.trim() && !row.registrationId)} onClick={() =>
      update({ edits: [{ rowId: row.rowId, attendanceState: state,
        ...(studentNumber.trim() ? { studentNumber: studentNumber.trim() } : { registrationId: row.registrationId }) }] })}>
      {m.repair}
    </Button>
    <Button size="sm" variant="ghost" disabled={disabled || row.disposition === "excluded"}
      onClick={() => update({ excludeRowIds: [row.rowId] })}>{m.exclude}</Button>
  </div>;
}
