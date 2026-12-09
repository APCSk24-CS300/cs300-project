"use client";

import { useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FilterBar } from "@/components/ui/FilterBar";
import { LoadingState } from "@/components/ui/LoadingState";
import { Pagination } from "@/components/ui/Pagination";
import { Select } from "@/components/ui/Select";
import { TextInput } from "@/components/ui/TextInput";
import { useAsyncResource, type Resource } from "@/hooks/useAsyncResource";
import { isApiError } from "@/libs/api-client";
import { participationInstant, participationLocale, type ParticipationLocale } from "../participation-shared/locale";
import { historyApi, type HistoryItem } from "./history-api";
import { historyMessages } from "./messages";

type Messages = (typeof historyMessages)[ParticipationLocale];

function status(item: HistoryItem, m: Messages) {
  return item.integrityIssue ? m.missing : item.outcome ? m[item.outcome] : m.unavailable;
}

function ResourceNotice<T>({ resource, m }: { resource: Resource<T>; m: Messages }) {
  if (resource.status === "loading") return <LoadingState label={m.loading} />;
  if (resource.status === "success") return null;
  const denied = isApiError(resource.error) && [401, 403, 404].includes(resource.error.status);
  return <ErrorState title={denied ? m.denied : m.error} onRetry={denied ? undefined : resource.retry} retryLabel={m.retry} />;
}

export function ParticipationHistoryView({ language }: { language?: string }) {
  const locale = participationLocale(language);
  const m = historyMessages[locale];
  const [semester, setSemester] = useState("");
  const [activityInput, setActivityInput] = useState("");
  const [activity, setActivity] = useState("");
  const [page, setPage] = useState(1);
  const [detailId, setDetailId] = useState("");
  const terms = useAsyncResource(historyApi.semesters, []);
  const history = useAsyncResource(() => historyApi.list(page, semester, activity), [page, semester, activity]);
  const detail = useAsyncResource(() => historyApi.detail(detailId), [detailId], Boolean(detailId));
  const termName = (id: string) => terms.data?.find(term => term.semesterId === id)?.name ?? id;
  const draftId = activityInput.trim();
  const validActivity = !draftId || /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(draftId);

  return <section lang={locale} aria-labelledby="participation-history-title" className="space-y-6 p-4 sm:p-6">
    <h1 id="participation-history-title" className="text-2xl font-semibold">{m.title}</h1>
    <form onSubmit={event => {
      event.preventDefault();
      if (!validActivity) return;
      setActivity(draftId);
      setPage(1);
      setDetailId("");
    }}>
      <FilterBar>
        <label className="space-y-1">{m.semester}
          <Select value={semester} disabled={!terms.data} options={[
            { value: "", label: m.all }, ...(terms.data ?? []).map(term => ({ value: term.semesterId, label: term.name })),
          ]} onChange={event => { setSemester(event.target.value); setPage(1); setDetailId(""); }} />
        </label>
        <label className="space-y-1">{m.activityId}
          <TextInput value={activityInput} maxLength={64} aria-invalid={!validActivity}
            onChange={event => setActivityInput(event.target.value)} />
        </label>
        <Button type="submit" disabled={!validActivity}>{m.apply}</Button>
      </FilterBar>
      {!validActivity && <p role="alert">{m.invalidActivity}</p>}
    </form>
    <ResourceNotice resource={terms} m={m} />
    <ResourceNotice resource={history} m={m} />
    {history.data && <>
      <DataTable caption={m.title} rows={history.data.items} rowKey={row => row.registrationId}
        empty={<EmptyState title={semester || activity ? m.noMatches : m.empty} />} columns={[
          { key: "activity", header: m.activity, cell: row => <>{row.activity.title}<p className="text-text-muted">{row.activity.activityId}</p></> },
          { key: "semester", header: m.semester, cell: row => row.semesterIds.map(termName).join(", ") },
          { key: "state", header: m.status, cell: row => <>{status(row, m)}{row.corrected && <p>{m.corrected}</p>}</> },
          { key: "completed", header: m.completed, cell: row => participationInstant(row.activity.completedAt, locale) },
          { key: "detail", header: m.detail, cell: row => (
            <Button variant="ghost" aria-label={`${m.open}: ${row.activity.title}`} onClick={() => setDetailId(row.registrationId)}>{m.open}</Button>
          ) },
        ]} />
      {history.data.pagination.totalPages > 1 && <Pagination page={page} totalPages={history.data.pagination.totalPages}
        onPageChange={next => { setPage(next); setDetailId(""); }}
        labels={{ navigation: m.pagination, previous: m.previous, next: m.next, position: `${page} / ${history.data.pagination.totalPages}` }} />}
    </>}
    <Dialog title={m.detail} open={Boolean(detailId)} onClose={() => setDetailId("")}>
      <div className="space-y-3">
      <ResourceNotice resource={detail} m={m} />
      {detail.data && <>
        <h3 className="font-semibold">{detail.data.activity.title}</h3>
        <p>{status(detail.data, m)}{detail.data.corrected && <> · {m.corrected}</>}</p>
        {detail.data.integrityIssue && <Alert variant="warning">{m.integrity}</Alert>}
        {detail.data.dependencyCode && <Alert>{detail.data.dependencyCode === "COMPLETION_ANCHOR_UNAVAILABLE" ? m.completion : m.evidence}</Alert>}
        <dl className="grid grid-cols-2 gap-3">
          <div><dt>{m.completed}</dt><dd>{participationInstant(detail.data.activity.completedAt, locale)}</dd></div>
          <div><dt>{m.deadline}</dt><dd>{participationInstant(detail.data.deadlineAt, locale)}</dd></div>
          {detail.data.verifiedAt && <div><dt>{m.verifiedAt}</dt><dd>{participationInstant(detail.data.verifiedAt, locale)}</dd></div>}
          <div><dt>{m.scoring}</dt><dd>{detail.data.activity.scoringSemesterId ? termName(detail.data.activity.scoringSemesterId) : m.unavailable}</dd></div>
          <div><dt>{m.attendance}</dt><dd>{detail.data.attendance.countedSessions ?? m.unavailable}</dd></div>
          <div><dt>{m.threshold}</dt><dd>{detail.data.attendance.minimumAttendedSessions ?? m.unavailable}</dd></div>
        </dl>
      </>}
      <Button variant="ghost" onClick={() => setDetailId("")}>{m.close}</Button>
      </div>
    </Dialog>
  </section>;
}
