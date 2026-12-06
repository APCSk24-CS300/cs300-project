"use client";

import { useId, useRef, useState } from "react";
import { ChevronDownIcon } from "@/components/icons/NavIcons";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import { Pagination } from "@/components/ui/Pagination";
import { Select } from "@/components/ui/Select";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { participationInstant, participationLocale, type ParticipationLocale } from "@/features/participation-shared/locale";
import { useAsyncResource, type Resource } from "@/hooks/useAsyncResource";
import { useAuth } from "@/hooks/useAuth";
import { isApiError } from "@/libs/api-client";
import type { components } from "@/types/openapi.gen";
import { scoreMessages } from "./messages";
import { trainingScoresApi } from "./training-scores-api";

type Messages = (typeof scoreMessages)[ParticipationLocale];
type Criterion = components["schemas"]["CriterionSummary"];
type ScoreState = Pick<components["schemas"]["SemesterScoreView"], "state" | "blockers" | "integrityIssues">;

function points(value: string, locale: ParticipationLocale, signed = false) {
  const display = (locale === "vi" ? value.replace(".", ",") : value).replace(/^-/, "−");
  return signed && /[1-9]/.test(value) && !value.startsWith("-") ? `+${display}` : display;
}

function ResourceNotice({ resource, loading, m }: { resource: Resource<unknown>; loading: string; m: Messages }) {
  if (resource.status === "loading") return <LoadingState label={loading} />;
  if (resource.status === "success") return null;
  const denied = isApiError(resource.error) && [401, 403, 404].includes(resource.error.status);
  return <div role="alert">
    <ErrorState title={denied ? m.denied : m.error} onRetry={denied ? undefined : resource.retry} retryLabel={m.retry} />
  </div>;
}

function ScoreNotices({ score, m }: { score: ScoreState; m: Messages }) {
  return <>
    {(score.state === "configuration_unavailable" || score.blockers.length > 0) &&
      <Alert variant="warning" title={m.configurationTitle}>{m.configuration}</Alert>}
    {(score.state === "integrity_exception" || score.integrityIssues.length > 0) &&
      <Alert variant="warning" title={m.integrityTitle}>
        <p>{m.integrity}</p>
        {score.integrityIssues.length > 0 && <ul className="mt-1 list-disc pl-5">
          {score.integrityIssues.map(issue => (
            <li key={issue.issueRef}>
              <span className="mr-1.5">
                {issue.code === "DUPLICATE_ACTIVITY_AWARD" ? m.duplicate :
                  issue.code === "INVALID_AWARD_SOURCE" ? m.invalid : null}
              </span>
              <span className="font-mono text-xs">{issue.issueRef}</span>
            </li>
          ))}
        </ul>}
      </Alert>}
  </>;
}

function ScorePagination({ pagination, onChange, label, m }: {
  pagination: components["schemas"]["Pagination"];
  onChange: (page: number) => void;
  label: string;
  m: Messages;
}) {
  const { page, totalPages } = pagination;
  if (totalPages <= 1) return null;
  return <Pagination page={page} totalPages={totalPages} onPageChange={onChange}
    labels={{ navigation: label, previous: m.previous, next: m.next, position: `${page} / ${totalPages}` }} />;
}

function Contributions({ semesterId, criterionId, locale }: {
  semesterId: string;
  criterionId: string;
  locale: ParticipationLocale;
}) {
  const [page, setPage] = useState(1);
  const resource = useAsyncResource(() => trainingScoresApi.detail(semesterId, criterionId, page), [semesterId, criterionId, page]);
  const m = scoreMessages[locale];
  if (!resource.data) return <ResourceNotice resource={resource} loading={m.loadingDetail} m={m} />;
  const detail = resource.data;
  return <div className="space-y-4">
    <ScoreNotices score={detail} m={m} />
    {detail.state === "no_records" && <EmptyState title={m.detailsEmpty} className="!min-h-0" />}
    {detail.contributions.items.length > 0 && <ul className="space-y-3">
      {detail.contributions.items.map(item => (
        <li key={item.contributionId} className="space-y-2 rounded-xl border border-divider p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h3 className="font-semibold text-heading">{m.sources[item.sourceType]}</h3>
            <span className="font-semibold tabular-nums">{points(item.amount, locale, true)}</span>
          </div>
          <p className="break-words text-sm text-text-muted">{item.sourceRef} · {participationInstant(item.occurredAt, locale)}</p>
          <dl className="space-y-1 text-sm">
            <div className="flex flex-wrap gap-x-2"><dt className="text-text-muted">{m.policy}</dt><dd>{item.policyVersionId}</dd></div>
            {item.occurrenceChange && <div className="flex flex-wrap gap-x-2">
              <dt className="text-text-muted">{m.occurrence}</dt>
              <dd>{item.occurrenceChange.beforeCount} → {item.occurrenceChange.afterCount}</dd>
            </div>}
          </dl>
          {item.appliedAdjustments.length > 0 && <div className="rounded-lg bg-surface-muted p-3 text-sm">
            <p>{m.adjustment}</p>
            <ul className="mt-1 space-y-1">
              {item.appliedAdjustments.map(adjustment => (
                <li key={adjustment.adjustmentId} className="flex flex-wrap gap-x-2">
                  <span className="font-semibold tabular-nums">{points(adjustment.signedChange, locale, true)}</span>
                  <span className="text-text-muted">{participationInstant(adjustment.appliedAt, locale)}</span>
                </li>
              ))}
            </ul>
          </div>}
        </li>
      ))}
    </ul>}
    <ScorePagination pagination={detail.contributions.pagination} onChange={setPage} label={m.open} m={m} />
  </div>;
}

export function TrainingScoresView({ language }: { language?: string }) {
  const { user } = useAuth();
  const locale = participationLocale(language);
  const m = scoreMessages[locale];
  const [semesterId, setSemesterId] = useState("");
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const detailId = useId();
  const expandedButton = useRef<HTMLElement>(null);
  const semesters = useAsyncResource(trainingScoresApi.semesters, []);
  const summary = useAsyncResource(() => trainingScoresApi.summary(semesterId, page), [semesterId, page], Boolean(semesterId));
  const score = summary.data;
  const total = score?.state === "authoritative" || score?.state === "no_records" ? score.total : null;
  const semester = semesters.data?.find(term => term.semesterId === semesterId);
  const criterionName = (row: Criterion) => m.criterionLabels[row.code] ?? row.label;

  return <section lang={locale} aria-labelledby="training-scores-title" className="space-y-6 p-4 sm:p-6">
    <header className="flex flex-col gap-4 border-b border-divider pb-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 id="training-scores-title" className="text-2xl font-semibold text-heading">{m.title}</h1>
        {semester && <p className="mt-1 text-lg font-semibold text-heading">{semester.name}</p>}
      </div>
      <label className="block w-full space-y-1 text-sm font-medium text-heading sm:w-56">
        {m.semester}
        <Select value={semesterId} disabled={!semesters.data?.length} placeholder={m.select}
          options={(semesters.data ?? []).map(term => ({ value: term.semesterId, label: term.name }))}
          onChange={event => { setSemesterId(event.target.value); setPage(1); setExpandedId(null); }} />
      </label>
    </header>
    <ResourceNotice resource={semesters} loading={m.loadingTerms} m={m} />
    {semesters.data?.length === 0 && <EmptyState title={m.noTerms} />}
    {semesterId && <ResourceNotice resource={summary} loading={m.loadingScores} m={m} />}
    {semesterId && score && <div className="grid items-start gap-4 lg:grid-cols-[13rem_minmax(0,1fr)] xl:grid-cols-[15rem_minmax(0,1fr)]">
      <SurfaceCard className="min-w-0 border border-divider p-4">
        {user && <div className="mb-3 space-y-0.5 border-b border-divider pb-3">
          <p className="break-words font-semibold text-heading">{user.fullName}</p>
          <p className="break-words text-sm text-text-muted">{m.studentNumber} {user.studentNumber ?? m.unknown}</p>
        </div>}
        <div role="status">
          <h2 className="text-sm font-semibold text-text-muted">{m.total}</h2>
          <p className="mt-1 text-xl font-semibold text-heading tabular-nums">
            {total === null ? m.totalUnavailable : `${points(total, locale)} / 100`}
          </p>
        </div>
      </SurfaceCard>
      <section aria-labelledby="training-score-criteria" className="min-w-0 space-y-3" onKeyDown={event => {
        if (event.key === "Escape" && expandedId) {
          event.preventDefault();
          expandedButton.current?.focus();
          setExpandedId(null);
        }
      }}>
        <h2 id="training-score-criteria" className="text-lg font-semibold text-heading">{m.criteria}</h2>
        <ScoreNotices score={score} m={m} />
        {score.state === "no_records" && <EmptyState title={m.empty} className="!min-h-0" />}
        {score.criteria.items.length > 0 && <DataTable caption={m.criteria} density="compact"
          rows={score.criteria.items}
          rowKey={row => row.criterionId} columns={[
            { key: "expand", header: m.details, className: "w-px", cell: row => {
              const expanded = row.criterionId === expandedId;
              return <Button variant="ghost" size="sm" className="!px-1"
                aria-label={`${expanded ? m.collapse : m.expand} — ${criterionName(row)}`}
                aria-expanded={expanded} aria-controls={expanded ? detailId : undefined}
                onClick={event => {
                  expandedButton.current = event.currentTarget;
                  setExpandedId(expanded ? null : row.criterionId);
                }}>
                <ChevronDownIcon aria-hidden="true" className={expanded ? "size-4 rotate-180" : "size-4"} />
              </Button>;
            } },
            { key: "criterion", header: m.criterion, className: "break-words font-semibold", cell: criterionName },
            { key: "subtotal", header: m.subtotal, className: "w-px text-right font-semibold tabular-nums",
              cell: row => row.subtotal === null ? m.unknown : points(row.subtotal, locale) },
            { key: "cap", header: m.cap, className: "w-px text-right tabular-nums",
              cell: row => row.cap === null ? m.unknown : points(row.cap, locale) },
          ]}
          expandedContent={row => row.criterionId === expandedId ? (
            <section id={detailId} aria-label={criterionName(row)}>
              <Contributions key={row.criterionId} semesterId={semesterId} criterionId={row.criterionId} locale={locale} />
            </section>
          ) : null} />}
        <ScorePagination pagination={score.criteria.pagination}
          onChange={next => { setExpandedId(null); setPage(next); }} label={m.criteria} m={m} />
      </section>
    </div>}
  </section>;
}
