"use client";

import Link from "next/link";
import { useId, useRef, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { DataTable } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormField } from "@/components/ui/FormField";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { TextInput } from "@/components/ui/TextInput";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { useUnsavedChangesGuard } from "@/hooks/useUnsavedChangesGuard";
import { isApiError } from "@/libs/api-client";
import { participationInstant, type ParticipationLocale } from "../participation-shared/locale";
import { attendanceApi, AttendanceSnapshotChanged, type AttendanceConfirmation, type AttendancePreview,
  type AttendanceStudent, type ManualAttendance } from "./attendance-api";
import { attendanceB2 } from "./attendance-b2-messages";
import { attendanceHref, type AttendanceNavigation } from "./attendance-navigation";
import { AttendanceLanguage, AttendanceResource, attendanceErrorKey, attendanceLink, isAttendanceStale } from "./AttendanceScreen";
import { AttendanceCounts, AttendanceDraftReview } from "./AttendanceDraftReview";
import { ParticipationPager } from "./ParticipationPager";

type Snapshot = Awaited<ReturnType<typeof attendanceApi.snapshot>>;
const rowsPerPage = 10;

function difference(rows: AttendanceStudent[], other: AttendanceStudent[]) {
  const ids = new Set(other.map(student => student.registrationId));
  return rows.filter(student => !ids.has(student.registrationId));
}

function RegisteredStudents({ activityId, sessionId, locale, attendees, onAdd }: {
  activityId: string; sessionId: string; locale: ParticipationLocale; attendees: AttendanceStudent[]; onAdd: (student: AttendanceStudent) => void;
}) {
  const m = attendanceB2[locale];
  const [text, setText] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const resource = useAsyncResource(() => attendanceApi.session(activityId, sessionId, "registered", page, search),
    [activityId, sessionId, page, search]);
  const present = new Set(attendees.map(student => student.registrationId));
  return <SurfaceCard className="space-y-3 p-5">
    <h2 className="text-lg font-semibold text-heading">{m.registered}</h2>
    <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); setPage(1); setSearch(text.trim()); }}>
      <div className="min-w-56 flex-1">
        <FormField label={m.searchStudent} hideRequirementBadge><TextInput value={text} maxLength={150}
          onChange={event => setText(event.currentTarget.value)} /></FormField>
      </div>
      <Button type="submit" variant="activity">{m.findStudent}</Button>
    </form>
    <AttendanceResource resource={resource} copy={m}>
      {resource.data && <>
        {resource.data.data.items.length === 0 ? <EmptyState title={m.noStudents} /> :
          <ul className="space-y-1">{resource.data.data.items.filter(row => row.registrationEligible).map(({ student }) =>
            <li key={student.registrationId} className="flex items-center justify-between gap-3 rounded-md border border-divider px-3 py-2">
              <span><strong>{student.studentName}</strong> <span className="text-sm text-text-muted">{student.studentNumber}</span></span>
              <Button size="sm" variant="activity" disabled={present.has(student.registrationId)}
                aria-label={`${m.pickStudent} ${student.studentName}`} onClick={() => onAdd(student)}>{m.add}</Button>
            </li>)}</ul>}
        <ParticipationPager locale={locale} page={page} totalPages={resource.data.data.pagination.totalPages} onChange={setPage} />
      </>}
    </AttendanceResource>
  </SurfaceCard>;
}

export function AttendanceSessionView({ activityId, sessionId, navigation }: {
  activityId: string; sessionId: string; navigation: AttendanceNavigation;
}) {
  const m = attendanceB2[navigation.locale];
  const resource = useAsyncResource(() => attendanceApi.snapshot(activityId, sessionId), [activityId, sessionId]);
  return <main lang={navigation.locale} className="space-y-5 p-4 sm:p-6">
    <div className="flex flex-wrap justify-between gap-3">
      <Link className={attendanceLink} href={attendanceHref(navigation, activityId)}>{m.detailBack}</Link>
      <AttendanceLanguage navigation={navigation} />
    </div>
    <h1 className="text-2xl font-semibold text-heading">{m.state} · {m.session} {sessionId}</h1>
    <AttendanceResource resource={resource} copy={m}>
      {resource.data && <AttendanceEditor key={activityId + "/" + sessionId} initial={resource.data} locale={navigation.locale}
        activityId={activityId} sessionId={sessionId} />}
    </AttendanceResource>
  </main>;
}

function AttendanceEditor({ initial, locale, activityId, sessionId }: {
  initial: Snapshot; locale: ParticipationLocale; activityId: string; sessionId: string;
}) {
  const m = attendanceB2[locale];
  const scopeId = useId();
  const [snapshot, setSnapshot] = useState(initial);
  const [working, setWorking] = useState<AttendanceStudent[] | null>(null);
  const [replace, setReplace] = useState(false);
  const [preview, setPreview] = useState<AttendancePreview>();
  const [attempt, setAttempt] = useState<AttendanceConfirmation>();
  const [dialog, setDialog] = useState<"delete" | "replace" | "import" | null>(null);
  const [file, setFile] = useState<File>();
  const [reason, setReason] = useState("");
  const [needsReason, setNeedsReason] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<"" | "noChanges" | "saved" | "deleted" | "refreshed" | "cancelled">("");
  const [problem, setProblem] = useState<"" | ReturnType<typeof attendanceErrorKey> | "fileTooLarge" | "unsupportedFile" | "fileStructure" | "fileRowsLimit">("");
  const [stale, setStale] = useState(false);
  const [reloadOnly, setReloadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [checked, setChecked] = useState<string[]>([]);
  const inFlight = useRef(false);
  const session = snapshot.data.session;
  const base = snapshot.data.items.map(row => row.student);
  const attendees = working ?? base;
  const added = difference(attendees, base);
  const removed = difference(base, attendees);
  const changed = !!(added.length || removed.length || replace);
  const guard = useUnsavedChangesGuard(changed || !!preview || busy);
  const lastPage = Math.max(1, Math.ceil(attendees.length / rowsPerPage));
  const visiblePage = Math.min(page, lastPage);
  const visible = attendees.slice((visiblePage - 1) * rowsPerPage, visiblePage * rowsPerPage);
  const selected = visible.filter(row => checked.includes(row.registrationId));
  const available = session.registrationEvidenceAvailable;
  const editing = available && !busy && !preview && !stale;
  const canReview = editing && (changed || session.listState === "missing");
  const previousAssociations = new Map(snapshot.data.items.map(row => [row.student.registrationId, row.registrationEligible]));

  async function act(action: () => Promise<void>, onError?: (error: unknown) => void) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setProblem("");
    setMessage("");
    try {
      await action();
    } catch (error) {
      const conflict = isAttendanceStale(error) || (isApiError(error) && error.status === 409);
      if (conflict) setStale(true);
      setProblem(attendanceErrorKey(error));
      onError?.(error);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function resetWorking() {
    setWorking(null);
    setReplace(false);
    setChecked([]);
    setPage(1);
  }

  async function dismissPreview() {
    if (!preview) return;
    try {
      await attendanceApi.cancel(preview);
    } catch (error) {
      if (!(isAttendanceStale(error) || (isApiError(error) && [404, 409].includes(error.status)))) throw error;
    }
    setPreview(undefined);
    setAttempt(undefined);
  }

  async function refreshSaved(keepChanges: boolean) {
    const latest = await attendanceApi.snapshot(activityId, sessionId);
    if (keepChanges && working) {
      if (!replace) {
        const removes = new Set(removed.map(row => row.registrationId));
        const current = latest.data.items.map(row => row.student).filter(row => !removes.has(row.registrationId));
        setWorking([...current, ...difference(added, current)]);
      }
    } else resetWorking();
    setChecked([]);
    setPage(1);
    setSnapshot(latest);
    setStale(false);
    setReloadOnly(false);
  }

  function prepare() {
    void act(async () => {
      const latest = await attendanceApi.session(activityId, sessionId, "attendees", 1, "", 1);
      if (latest.etag !== snapshot.etag) throw new AttendanceSnapshotChanged();
      let operation: ManualAttendance["operation"];
      let students: AttendanceStudent[];
      if (session.listState === "missing") {
        operation = "create";
        students = attendees;
      } else if (replace || (added.length && removed.length)) {
        operation = "replace";
        students = attendees;
      } else if (added.length) {
        operation = "add";
        students = added;
      } else {
        operation = "remove";
        students = removed;
      }
      setPreview(await attendanceApi.create(activityId, sessionId, { operation, registrationIds: students.map(row => row.registrationId) }));
      setAttempt(undefined);
    });
  }

  function closeImport() {
    setDialog(null);
    setFile(undefined);
  }

  function upload() {
    if (!file || changed || preview) return;
    void act(async () => {
      const latest = await attendanceApi.session(activityId, sessionId, "attendees", 1, "", 1);
      if (latest.etag !== snapshot.etag) throw new AttendanceSnapshotChanged();
      setPreview(await attendanceApi.upload(activityId, sessionId, file));
      closeImport();
    }, error => {
      if (isAttendanceStale(error) || (isApiError(error) && error.status === 409)) closeImport();
      if (!isApiError(error)) return;
      if (error.status === 413) setProblem("fileTooLarge");
      else if (error.code === "UNSUPPORTED_FILE") setProblem("unsupportedFile");
      else if (error.status === 400) setProblem("fileStructure");
      else if (error.status === 422) setProblem("fileRowsLimit");
    });
  }

  function save(body: AttendanceConfirmation) {
    if (!preview) return;
    void act(async () => {
      const request = attempt ?? body;
      setAttempt(request);
      const receipt = await attendanceApi.confirm(preview, request);
      setPreview(undefined);
      setAttempt(undefined);
      resetWorking();
      setStale(true);
      setReloadOnly(true);
      await refreshSaved(false);
      setMessage(receipt.unchanged ? "noChanges" : "saved");
    }, error => {
      if (isApiError(error) && error.status < 500) setAttempt(undefined);
    });
  }

  function deleteList() {
    if (changed || preview) return;
    void act(async () => {
      await attendanceApi.deleteList(activityId, sessionId, snapshot.etag,
        { confirmed: true, ...(reason.trim() ? { reason: reason.trim() } : {}) });
      setDialog(null);
      setReason("");
      setNeedsReason(false);
      setStale(true);
      setReloadOnly(true);
      await refreshSaved(false);
      setMessage("deleted");
    }, error => {
      if (isApiError(error) && error.status === 422) setNeedsReason(true);
      if (isAttendanceStale(error) || (isApiError(error) && error.status === 409)) setDialog(null);
    });
  }

  function remove(ids: string[]) {
    const removals = new Set(ids);
    setWorking(attendees.filter(row => !removals.has(row.registrationId)));
    setChecked([]);
  }

  return <div className="space-y-5">
    <SurfaceCard className="space-y-3 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={session.listState === "missing" ? "neutral" : "success"}>{m[session.listState]}</Badge>
        {(changed || preview) && <Badge tone="warning">{m.draft}</Badge>}
      </div>
      <p className="text-sm text-text-muted">{participationInstant(session.startsAt, locale)} – {participationInstant(session.endsAt, locale)}
        {session.location && ` · ${session.location}`}</p>
      {session.listState === "missing" && <p className="text-sm text-text-muted">{m.missingDetail}</p>}
    </SurfaceCard>
    <div className="flex flex-wrap items-center gap-3">
      <Button disabled={!editing || changed} variant="activity" aria-describedby={changed ? scopeId + "-import" : undefined}
        onClick={() => { setProblem(""); setDialog("import"); }}>{m.import}</Button>
      <details className="rounded-md border border-divider px-3 py-2">
        <summary className="cursor-pointer text-sm font-medium text-heading">{m.templates}</summary>
        <div className="mt-2 flex flex-wrap gap-3">
          <a className={attendanceLink} href="/templates/attendance-import-template.csv" download>{m.csv}</a>
          <a className={attendanceLink} href="/templates/attendance-import-template.xlsx" download>{m.xlsx}</a>
        </div>
      </details>
      {changed && <p id={scopeId + "-import"} className="text-sm text-text-muted">{m.importDirty}</p>}
    </div>
    {!available && <Alert variant="warning">{m.registrationEvidence}</Alert>}
    {problem && dialog !== "delete" && dialog !== "import" && <Alert variant="error">{m[problem]}</Alert>}
    {message && <p role="status" className="text-sm font-medium text-heading">{m[message]}</p>}
    {stale && <Button disabled={busy} variant="activity" onClick={() => void act(async () => {
      await dismissPreview();
      await refreshSaved(!reloadOnly);
      setMessage("refreshed");
    })}>{m.refreshReview}</Button>}
    {!preview && <>
      <section aria-label={m.attendees} className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-heading">{m.attendees}</h2>
          <Button size="sm" variant="ghost" disabled={!editing || !selected.length}
            onClick={() => remove(selected.map(row => row.registrationId))}>{m.removeSelected}</Button>
        </div>
        <p id={scopeId} className="text-sm text-text-muted">{m.selectionScope}</p>
        <DataTable caption={m.attendees} rows={visible} rowKey={row => row.registrationId}
          empty={<EmptyState title={m.empty} />} columns={[
            { key: "selection", className: "w-14", header: <input type="checkbox" aria-label={m.selectAll} aria-describedby={scopeId}
              disabled={!editing || !visible.length} checked={visible.length > 0 && selected.length === visible.length}
              className="size-4 accent-primary" onChange={event => setChecked(event.currentTarget.checked ? visible.map(row => row.registrationId) : [])} />,
            cell: row => <input type="checkbox" aria-label={`${m.select} ${row.studentName}`} disabled={!editing}
              checked={checked.includes(row.registrationId)} className="size-4 accent-primary"
              onChange={event => { const mark = event.currentTarget.checked; setChecked(current =>
                mark ? [...current, row.registrationId] : current.filter(id => id !== row.registrationId)); }} /> },
            { key: "student-number", header: m.number, cell: row => row.studentNumber },
            { key: "full-name", header: m.name, cell: row => <>{row.studentName}
              {previousAssociations.get(row.registrationId) === false && <p className="text-xs text-text-muted">{m.unavailableStudent}</p>}</> },
            { key: "remove", header: m.remove, cell: row => <Button size="sm" variant="ghost" disabled={!editing}
              aria-label={`${m.remove} ${row.studentName}`} onClick={() => remove([row.registrationId])}>{m.remove}</Button> },
          ]} />
        <ParticipationPager locale={locale} page={visiblePage} totalPages={lastPage} disabled={busy} onChange={next => { setPage(next); setChecked([]); }} />
      </section>
      {editing && <RegisteredStudents locale={locale} activityId={activityId} sessionId={sessionId}
        attendees={attendees} onAdd={student => setWorking([...attendees, student])} />}
      <AttendanceCounts copy={m} counts={{ added: added.length, removed: removed.length,
        unchanged: base.length - removed.length, final: attendees.length }} />
      {replace && <Alert variant="warning">{m.replaceWarning}</Alert>}
      <div className="flex flex-wrap gap-2">
        <Button isLoading={busy} disabled={!canReview} onClick={prepare}>{m.save}</Button>
        <Button variant="ghost" disabled={busy || !changed} onClick={() => { resetWorking(); setMessage("cancelled"); }}>{m.cancel}</Button>
        {session.listState !== "missing" && <>
          <Button variant="activity" disabled={!editing} onClick={() => setDialog("replace")}>{m.replace}</Button>
          <Button variant="danger" disabled={busy || changed || stale}
            onClick={() => { setDialog("delete"); setProblem(""); setReason(""); setNeedsReason(false); }}>{m.delete}</Button>
        </>}
      </div>
    </>}
    {preview && <AttendanceDraftReview key={preview.etag} draft={preview} locale={locale} busy={busy} blocked={stale}
      retryBody={attempt} onConfirm={save} onReturn={() => void act(dismissPreview)}
      onDiscard={() => void act(async () => { await dismissPreview(); resetWorking(); setMessage("cancelled"); })}
      onAmend={change => void act(async () => { setPreview(await attendanceApi.repair(preview, change)); })} />}
    <Dialog open={dialog === "import"} title={m.import} description={m.uploadHint}
      onClose={() => { if (!inFlight.current) { closeImport(); setProblem(""); } }}>
      <form className="space-y-4" onSubmit={event => { event.preventDefault(); upload(); }}>
        {problem && dialog === "import" && <Alert variant="error">{m[problem]}</Alert>}
        <FormField label={m.uploadFile} hideRequirementBadge>
          <TextInput type="file" accept=".csv,.xlsx" required disabled={busy}
            className="h-auto py-2 file:mr-3 file:rounded-md file:border-0 file:bg-surface-muted file:px-3 file:py-1"
            onChange={event => { setFile(event.currentTarget.files?.[0]); setProblem(""); }} />
        </FormField>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" isLoading={busy} disabled={!file}>{m.uploadAction}</Button>
          <Button variant="ghost" disabled={busy} onClick={() => { closeImport(); setProblem(""); }}>{m.cancel}</Button>
        </div>
      </form>
    </Dialog>
    <ConfirmDialog open={dialog === "replace"} title={m.replacePrompt} confirmLabel={m.beginReplacement} cancelLabel={m.stay}
      onCancel={() => setDialog(null)} onConfirm={() => {
        setWorking([]); setChecked([]); setReplace(true); setPage(1); setDialog(null);
      }}>{m.replaceStart}</ConfirmDialog>
    <ConfirmDialog open={dialog === "delete"} title={m.confirmDelete} confirmLabel={m.delete} cancelLabel={m.stay}
      confirmVariant="danger" confirmDisabled={busy || (needsReason && !reason.trim())}
      onCancel={() => { if (!busy) setDialog(null); }} onConfirm={deleteList}>
      <p className="mb-3">{m.deleteWarning}</p>
      {problem && dialog === "delete" && <Alert variant="error">{needsReason ? m.requiredReason : m[problem]}</Alert>}
      <FormField label={m.reason} hideRequirementBadge><TextInput value={reason} disabled={busy} required={needsReason}
        maxLength={500} onChange={event => setReason(event.currentTarget.value)} /></FormField>
    </ConfirmDialog>
    <ConfirmDialog open={guard.open} title={m.unsaved} confirmLabel={m.leave} cancelLabel={m.stay} confirmVariant="danger"
      confirmDisabled={busy} onCancel={guard.stay} onConfirm={() => void act(async () => { await dismissPreview(); resetWorking(); guard.leave(); })}>
      {m.unsavedText}
    </ConfirmDialog>
  </div>;
}
