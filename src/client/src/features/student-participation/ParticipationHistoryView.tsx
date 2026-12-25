"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { parseLocale } from "@/i18n/config";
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
import { participationInstant } from "../participation-shared/locale";
import { historyApi, type HistoryItem } from "./history-api";

type HistoryTranslator = ReturnType<typeof useTranslations<"participationHistory">>;

function status(item: HistoryItem, t: HistoryTranslator) {
  return item.integrityIssue ? t("missing") : item.outcome ? t(item.outcome) : t("unavailable");
}

function OfficialVersion({ version, locale }: { version: NonNullable<HistoryItem["officialVersion"]>; locale: ReturnType<typeof parseLocale> }) {
  const t = useTranslations("participationHistory");
  return <p>
    {t("officialVersion", { version: version.version, time: participationInstant(version.confirmedAt, locale) })}
    {version.state === "pending_reconfirmation" && <><br />{t("pendingReconfirmation")}</>}
    {version.state === "unavailable" && <><br />{t("revisionUnavailable")}</>}
  </p>;
}

function ResourceNotice<T>({ resource }: { resource: Resource<T> }) {
  const t = useTranslations("participationHistory");
  if (resource.status === "loading") return <LoadingState label={t("loading")} />;
  if (resource.status === "success") return null;
  const denied = isApiError(resource.error) && [401, 403, 404].includes(resource.error.status);
  return <ErrorState title={denied ? t("denied") : t("error")} onRetry={denied ? undefined : resource.retry} retryLabel={t("retry")} />;
}

export function ParticipationHistoryView() {
  const locale = parseLocale(useLocale());
  const t = useTranslations("participationHistory");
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
    <h1 id="participation-history-title" className="text-2xl font-semibold">{t("title")}</h1>
    <form onSubmit={event => {
      event.preventDefault();
      if (!validActivity) return;
      setActivity(draftId);
      setPage(1);
      setDetailId("");
    }}>
      <FilterBar>
        <label className="space-y-1">{t("semester")}
          <Select value={semester} disabled={!terms.data} options={[
            { value: "", label: t("all") }, ...(terms.data ?? []).map(term => ({ value: term.semesterId, label: term.name })),
          ]} onChange={event => { setSemester(event.target.value); setPage(1); setDetailId(""); }} />
        </label>
        <label className="space-y-1">{t("activityId")}
          <TextInput value={activityInput} maxLength={64} aria-invalid={!validActivity}
            onChange={event => setActivityInput(event.target.value)} />
        </label>
        <Button type="submit" disabled={!validActivity}>{t("apply")}</Button>
      </FilterBar>
      {!validActivity && <p role="alert">{t("invalidActivity")}</p>}
    </form>
    <ResourceNotice resource={terms} />
    <ResourceNotice resource={history} />
    {history.data && <>
      <DataTable caption={t("title")} rows={history.data.items} rowKey={row => row.registrationId}
        empty={<EmptyState title={semester || activity ? t("noMatches") : t("empty")} />} columns={[
          { key: "activity", header: t("activity"), cell: row => <>{row.activity.title}<p className="text-text-muted">{row.activity.activityId}</p></> },
          { key: "semester", header: t("semester"), cell: row => row.semesterIds.map(termName).join(", ") },
          { key: "state", header: t("status"), cell: row => <>{status(row, t)}{row.corrected && <p>{t("corrected")}</p>}
            {row.officialVersion && <OfficialVersion version={row.officialVersion} locale={locale} />}</> },
          { key: "completed", header: t("completed"), cell: row => participationInstant(row.activity.completedAt, locale) },
          { key: "detail", header: t("detail"), cell: row => (
            <Button variant="ghost" aria-label={t("openActivity", { title: row.activity.title })} onClick={() => setDetailId(row.registrationId)}>{t("open")}</Button>
          ) },
        ]} />
      {history.data.pagination.totalPages > 1 && <Pagination page={page} totalPages={history.data.pagination.totalPages}
        onPageChange={next => { setPage(next); setDetailId(""); }}
        labels={{ navigation: t("pagination"), previous: t("previous"), next: t("next"), position: `${page} / ${history.data.pagination.totalPages}` }} />}
    </>}
    <Dialog title={t("detail")} open={Boolean(detailId)} onClose={() => setDetailId("")}>
      <div className="space-y-3">
      <ResourceNotice resource={detail} />
      {detail.data && <>
        <h3 className="font-semibold">{detail.data.activity.title}</h3>
        <p>{status(detail.data, t)}{detail.data.corrected && <> · {t("corrected")}</>}</p>
        {detail.data.officialVersion && <OfficialVersion version={detail.data.officialVersion} locale={locale} />}
        {detail.data.integrityIssue && <Alert variant="warning">{t("integrity")}</Alert>}
        {detail.data.dependencyCode && <Alert>{detail.data.dependencyCode === "COMPLETION_ANCHOR_UNAVAILABLE" ? t("completion") : t("evidence")}</Alert>}
        <dl className="grid grid-cols-2 gap-3">
          <div><dt>{t("completed")}</dt><dd>{participationInstant(detail.data.activity.completedAt, locale)}</dd></div>
          <div><dt>{t("deadline")}</dt><dd>{participationInstant(detail.data.deadlineAt, locale)}</dd></div>
          {detail.data.verifiedAt && <div><dt>{t("verifiedAt")}</dt><dd>{participationInstant(detail.data.verifiedAt, locale)}</dd></div>}
          <div><dt>{t("scoring")}</dt><dd>{detail.data.activity.scoringSemesterId ? termName(detail.data.activity.scoringSemesterId) : t("unavailable")}</dd></div>
          <div><dt>{t("attendance")}</dt><dd>{detail.data.attendance.countedSessions ?? t("unavailable")}</dd></div>
          <div><dt>{t("threshold")}</dt><dd>{detail.data.attendance.minimumAttendedSessions ?? t("unavailable")}</dd></div>
        </dl>
      </>}
      <Button variant="ghost" onClick={() => setDetailId("")}>{t("close")}</Button>
      </div>
    </Dialog>
  </section>;
}
