"use client";

import { policyDisplay } from "@/features/participation-shared/policy-display";
import { Fragment, useId, useState } from "react";
import { ChevronDownIcon } from "@/components/icons/NavIcons";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import { Pagination } from "@/components/ui/Pagination";
import { Select } from "@/components/ui/Select";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { participationLocale, type ParticipationLocale } from "@/features/participation-shared/locale";
import { useAsyncResource, type Resource } from "@/hooks/useAsyncResource";
import { useAuth } from "@/hooks/useAuth";
import { isApiError } from "@/libs/api-client";
import { aggregateScoreMessages, policyScoreMessages, scoreMessages, scoreTableMessages } from "./messages";
import { requestsApi } from "@/features/requests/requests-api";
import { trainingScoresApi, type PolicySummary } from "./training-scores-api";

type Category = PolicySummary["categories"][number];
type Copy = (typeof scoreMessages)[ParticipationLocale];

function points(value: string | number | null | undefined, locale: ParticipationLocale) {
  if (value === null || value === undefined) return "—";
  return (locale==="vi" ? String(value).replace(".",",") : String(value)).replace(/^-/,"−");
}

function ResourceNotice({ resource, loading, m }: { resource:Resource<unknown>;loading:string;m:Copy }) {
  if (resource.status==="loading") return <LoadingState label={loading}/>;
  if (resource.status==="success") return null;
  const denied=isApiError(resource.error) && [401,403,404].includes(resource.error.status);
  return <div role="alert"><ErrorState title={denied?m.denied:m.error}
    onRetry={denied?undefined:resource.retry} retryLabel={m.retry}/></div>;
}

function Reasons({ codes, locale }: { codes:readonly string[];locale:ParticipationLocale }) {
  const reasons:Record<string,string>=policyScoreMessages[locale].reasons;
  const copy=policyScoreMessages[locale];
  const messages=[...new Set(codes.flatMap(code=>{
    if (reasons[code]) return [reasons[code]];
    if (code.startsWith("missing_assessment")) return [copy.states.incomplete];
    const match=/^rule_(occurrence|points)_limit:(\d+)$/.exec(code);
    return match ? [(match[1]==="occurrence" ? copy.occurrenceMaximum : copy.ruleMaximum)+": "+match[2]] : [];
  }))];
  if (!messages.length) return null;
  return <ul className="space-y-1 text-sm text-text-muted">{messages.map(text=><li key={text}>{text}</li>)}</ul>;
}

type Term = Awaited<ReturnType<typeof trainingScoresApi.semesters>>[number];

// The existing API supplies academicYear and the stable semesterId. Only decode
// the documented YYYY1/YYYY2 IDs when the ID agrees with the supplied year.
function termLabel(term: Term, locale: ParticipationLocale) {
  const match = /^(\d{4})([12])$/.exec(term.semesterId);
  const c = scoreTableMessages[locale];
  return match && term.academicYear.startsWith(match[1] + "-")
    ? match[2] === "1" ? c.semesterOne : c.semesterTwo
    : term.name;
}

function AppealButton({ semesterId, locale }: { semesterId: string; locale: ParticipationLocale }) {
  const c = scoreTableMessages[locale];
  const [open, setOpen] = useState(false);
  const id = useId();
  const assessment = useAsyncResource(() => requestsApi.appealOptions("non_activity_score_appeal", { semesterId }), [semesterId], !!semesterId);
  const activity = useAsyncResource(() => requestsApi.appealOptions("activity_score_appeal"), [], !!semesterId);
  const canAssessment = assessment.status === "success" && assessment.data?.availability === "ready" &&
    !!assessment.data.policySubjects?.length;
  // Catalogue choices are only entry points; the form checks the individual
  // activity's window and authoritative eligibility before filing.
  const canActivity = activity.status === "success" && activity.data?.availability === "ready" &&
    !!activity.data.activities?.some(item => item.semesterId === semesterId);
  const available = canAssessment || canActivity;
  const loading = !!semesterId && (assessment.status === "loading" || activity.status === "loading");
  const uncertain = assessment.status !== "success" || activity.status !== "success";
  const hint = !semesterId ? c.appealUnavailable : loading ? c.appealLoading : available ? c.appealCheck :
    uncertain ? c.appealUnknown : c.appealUnavailable;
  const href = (type: string) => "/student/requests/new?" + new URLSearchParams({ type, semesterId });
  return <div className="space-y-1 sm:max-w-64">
    <Button variant="outline" disabled={!available || loading} aria-expanded={open && available}
      aria-controls={open && available ? id : undefined} onClick={() => setOpen(v => !v)}>{c.appeal}</Button>
    {!available && <p className="text-xs text-text-muted" role="status">{hint}</p>}
    {open && available && <div id={id} className="space-y-2 rounded-lg border border-divider bg-surface p-3">
      <p className="text-xs text-text-muted">{c.appealCheck}</p>
      {canActivity && <Button className="w-full" variant="outline" size="sm" href={href("activity_score_appeal")}>{c.appealActivity}</Button>}
      {canAssessment && <Button className="w-full" variant="outline" size="sm" href={href("non_activity_score_appeal")}>{c.appealNonActivity}</Button>}
    </div>}
  </div>;
}

function ContributionRows({ semesterId, category, locale }: { semesterId: string; category: Category; locale: ParticipationLocale }) {
  const [page, setPage] = useState(1);
  const m = scoreMessages[locale], copy = policyScoreMessages[locale], c = scoreTableMessages[locale];
  const detail = useAsyncResource(() => trainingScoresApi.policyDetail(semesterId, category.category, "", "", page),
    [semesterId, category.category, page]);
  return <>
    {detail.status !== "success" && <tr><td colSpan={4} className="p-4"><ResourceNotice resource={detail} loading={m.loadingDetail} m={m}/></td></tr>}
    {detail.status === "success" && detail.data && <>
      {["unavailable", "incomplete", "integrity_exception"].includes(detail.data.status) &&
        <tr><td colSpan={4} className="p-3"><Alert variant="warning">{copy.states[detail.data.status]}</Alert></td></tr>}
      {detail.data.items.length === 0 && <tr><td colSpan={4} className="p-3 text-sm text-text-muted">{c.noDetail}</td></tr>}
      {detail.data.items.map(item => {
        const section = category.sections.find(s => s.sectionKey === item.sectionKey);
        const fallback = policyDisplay(locale, section?.display, "label", item.sectionKey);
        const ruleTitle = policyDisplay(locale, item.display, "label", fallback);
        const label = item.sourceLabel.trim();
        const actualTitle = label && label !== item.ruleKey && label !== item.groupKey && label !== item.sectionKey;
        const activitySource = item.source === "base_award" || item.source === "additional_award";
        // A non-activity row is named by its localized assessment, never its source type.
        // For legacy unmapped titles show the criterion and explicitly flag the missing title.
        const title = item.source !== "non_activity" && actualTitle ? label : ruleTitle;
        return <tr key={item.contributionId} className="border-t border-divider bg-surface align-top">
          <td className="px-2 py-3"/>
          <td className="px-2 py-3 text-center text-sm tabular-nums text-text-muted">{item.sectionKey}</td>
          <td className="min-w-0 break-words px-3 py-3 text-sm text-heading">
            <p>{title}</p>
            {activitySource && !actualTitle && <p className="text-xs text-text-muted">{c.unverifiedTitle}</p>}
            {item.state !== "included" && <p className="text-xs text-text-muted">{copy.effects[item.state]}</p>}
            {item.adjustmentPoints !== null && <p className="text-xs text-text-muted">{copy.adjustment} {points(item.adjustmentPoints, locale)}</p>}
            <Reasons codes={item.reasonCodes} locale={locale}/>
          </td>
          <td className="px-3 py-3 text-right text-sm tabular-nums">
            <span className={item.effectivePoints !== null && Number(item.effectivePoints) < 0 ? "font-medium text-danger" : "font-medium"}>{points(item.effectivePoints, locale)}</span>
            {item.rawPoints !== item.effectivePoints && item.rawPoints !== null && <p className="text-xs text-text-muted">{c.raw}: {points(item.rawPoints, locale)}</p>}
          </td>
        </tr>;
      })}
      {detail.data.pagination.totalPages > 1 && <tr><td colSpan={4} className="p-3"><Pagination page={page} totalPages={detail.data.pagination.totalPages} onPageChange={setPage}
        labels={{ navigation: copy.contributions, previous: m.previous, next: m.next, position: page + " / " + detail.data.pagination.totalPages }}/></td></tr>}
    </>}
  </>;
}

function ScoreTable({ score, locale }: { score: PolicySummary; locale: ParticipationLocale }) {
  const [expanded, setExpanded] = useState<number[]>([]);
  const copy = policyScoreMessages[locale], m = scoreMessages[locale], c = scoreTableMessages[locale];
  return <div className="overflow-x-auto rounded-xl border border-divider bg-surface">
    <table className="w-full border-collapse text-left" aria-label={copy.categories}>
      <thead className="bg-surface-muted text-sm text-text-muted"><tr>
        <th scope="col" className="w-10 px-2 py-3"><span className="sr-only">{m.details}</span></th>
        <th scope="col" className="w-14 px-2 py-3 text-center">{copy.section}</th>
        <th scope="col" className="px-3 py-3">{c.content}</th>
        <th scope="col" className="w-24 px-3 py-3 text-right">{c.points}</th>
      </tr></thead>
      <tbody>{score.categories.map(category => {
        const title = policyDisplay(locale, category.display, "label",
          category.label ?? copy.categoryNames[category.category - 1] ?? `${copy.category} ${category.category}`);
        const hasRows = category.sections.length > 0;
        const isOpen = hasRows && expanded.includes(category.category);
        const toggle = () => setExpanded(old => old.includes(category.category) ? old.filter(id => id !== category.category) : [...old, category.category]);
        const subdued = !hasRows && category.effectivePoints === null && !category.reasonCodes.length;
        return <Fragment key={category.category}>
          <tr className={"border-t border-divider bg-surface-muted/70 " + (subdued ? "text-text-muted" : "text-heading") + (hasRows ? " cursor-pointer" : "")}
            onClick={hasRows ? toggle : undefined}>
            <td className="px-1 py-2 text-center">
              {hasRows && <Button variant="ghost" size="sm" className="!min-w-0 !px-2" aria-label={title} aria-expanded={isOpen} onClick={event => { event.stopPropagation(); toggle(); }}>
                <ChevronDownIcon aria-hidden="true" className={isOpen ? "size-4" : "size-4 -rotate-90"}/>
              </Button>}
            </td>
            <td className="px-2 py-4 text-center font-semibold tabular-nums">{category.category}</td>
            <th scope="row" className="px-3 py-4 text-sm font-semibold">
              {title}
              <Reasons codes={category.reasonCodes} locale={locale}/>
            </th>
            <td className="whitespace-nowrap px-3 py-4 text-right font-semibold tabular-nums">
              <span className={category.effectivePoints !== null && Number(category.effectivePoints) < 0 ? "text-danger" : undefined}>{points(category.effectivePoints, locale)}</span>
              {category.maximum !== null && <span className="text-xs font-normal text-text-muted"> / {points(category.maximum, locale)}</span>}
            </td>
          </tr>
          {isOpen && <ContributionRows semesterId={score.semesterId} category={category} locale={locale}/>}
        </Fragment>;
      })}</tbody>
    </table>
  </div>;
}

type FinalAggregates = NonNullable<PolicySummary["finalAggregates"]>;
type FinalAggregate = FinalAggregates["degree"];
const coverageGaps = ["ongoing", "ended_pending", "missing_term", "unavailable"] as const;

function FinalAggregateCard({ title, value, locale }: {
  title: string; value?: FinalAggregate; locale: ParticipationLocale;
}) {
  const m = aggregateScoreMessages[locale];
  const status = value?.status ?? "unavailable";
  const numerator = Number(value?.mean?.numerator);
  const denominator = Number(value?.mean?.denominator);
  const average = value?.mean && value.scale && (status === "complete" || status === "incomplete") &&
    Number.isSafeInteger(numerator) && Number.isSafeInteger(denominator) && denominator > 0 &&
    denominator === value.assessedSemesters ? numerator / denominator : null;
  const display = average !== null && value?.scale && average >= value.scale.minimum && average <= value.scale.maximum
    ? new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(average) + " / " + points(value.scale.maximum, locale)
    : null;
  return <SurfaceCard className="space-y-2 border border-divider p-4">
    <h3 className="text-sm font-semibold text-heading">{title}</h3>
    <p className="text-sm text-text-muted">{m[status]}</p>
    {display !== null && <p className="text-xl font-semibold tabular-nums text-heading">{display}</p>}
    {value && <p className="text-sm text-text-muted">{m.assessed}: {value.assessedSemesters}</p>}
    {value && coverageGaps.map(gap => {
      const count = value.coverage.filter(term => term.status === gap).length;
      return count > 0 && <p key={gap} className="text-sm text-text-muted">{m.gaps[gap]}: {count}</p>;
    })}
    {value?.reason === "incompatible_scales" && <p className="text-sm text-text-muted">{m.incompatible}</p>}
  </SurfaceCard>;
}

function FinalAggregateResults({ aggregates, locale }: { aggregates?: FinalAggregates; locale: ParticipationLocale }) {
  const m = aggregateScoreMessages[locale];
  const id = useId();
  return <section aria-labelledby={id} className="space-y-2">
    <h2 id={id} className="text-lg font-semibold text-heading">{m.title}</h2>
    <div className="grid gap-3 sm:grid-cols-2">
      <FinalAggregateCard title={m.annual + (aggregates?.academicYear ? " · " + aggregates.academicYear : "")}
        value={aggregates?.annual} locale={locale}/>
      <FinalAggregateCard title={m.degree} value={aggregates?.degree} locale={locale}/>
    </div>
  </section>;
}

export function TrainingScoresView({ language }: { language?: string }) {
  const { user } = useAuth();
  const locale = participationLocale(language);
  const m = scoreMessages[locale], copy = policyScoreMessages[locale], c = scoreTableMessages[locale];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const semesters = useAsyncResource(trainingScoresApi.semesters, []);
  const current = useAsyncResource(trainingScoresApi.currentPolicySummary, []);
  const semesterId = selectedId ?? current.data?.semesterId ?? "";
  // The current endpoint resolves the default term; only the selected-term endpoint accepts aggregate options.
  const selectedSummary = useAsyncResource(() => trainingScoresApi.policySummary(semesterId, true), [semesterId], !!semesterId);
  const summary = semesterId ? selectedSummary : current;
  const score = summary.data?.semesterId === semesterId ? summary.data : null;
  const provisional = score?.provisionalTotal != null;
  const displayedTotal = score?.provisionalTotal ?? (score?.classificationStatus === "requires_review" ? null : score?.total) ?? null;
  const terms = semesters.data ?? [];
  const term = terms.find(item => item.semesterId === semesterId);
  const years = [...new Set(terms.map(item => item.academicYear))].sort().reverse();
  const year = term?.academicYear ?? "";
  const choices = year ? terms.filter(item => item.academicYear === year) : terms;
  function selectYear(next: string) {
    const matching = terms.filter(item => item.academicYear === next);
    if (!matching.length) return;
    const sameTerm = term && matching.find(item => termLabel(item, locale) === termLabel(term, locale));
    setSelectedId((sameTerm || matching[0]).semesterId);
  }
  return <section lang={locale} aria-labelledby="training-scores-title" className="space-y-5 p-4 sm:p-6">
    <header className="flex flex-col gap-4 border-b border-divider pb-4 xl:flex-row xl:items-start xl:justify-between">
      <div><h1 id="training-scores-title" className="text-2xl font-semibold text-heading">{m.title}</h1>
        {term && <p className="mt-1 text-sm text-text-muted">{termLabel(term, locale)} · {term.academicYear}</p>}
      </div>
      <div className="flex flex-wrap items-start gap-3">
        <label className="block space-y-1 text-sm font-medium">{m.semester}
          <Select value={term?.semesterId ?? ""} disabled={!choices.length} placeholder={m.select}
            options={choices.map(item => ({value: item.semesterId, label: termLabel(item, locale)}))}
            onChange={event => { if (event.target.value) setSelectedId(event.target.value); }}/>
        </label>
        <label className="block space-y-1 text-sm font-medium">{c.academicYear}
          <Select value={year} disabled={!years.length} placeholder={m.select}
            options={years.map(value => ({value, label: value}))} onChange={event => selectYear(event.target.value)}/>
        </label>
        {score?.resultStage !== "final" &&
          <div className="pt-6"><AppealButton key={semesterId} semesterId={semesterId} locale={locale}/></div>}
      </div>
    </header>
    <ResourceNotice resource={semesters} loading={m.loadingTerms} m={m}/>
    {semesters.data?.length === 0 && <EmptyState title={m.noTerms}/>}
    {selectedId === null && current.status === "error" && isApiError(current.error) && current.error.status === 404 ?
      <Alert variant="warning">{c.noCurrent}</Alert> : <ResourceNotice resource={summary} loading={m.loadingScores} m={m}/>}
    {score && <FinalAggregateResults aggregates={score.finalAggregates} locale={locale}/>}
    {score && <div className="grid items-start gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <SurfaceCard className="space-y-4 border border-divider p-4">
        {user && <div className="space-y-1 border-b border-divider pb-3"><p className="break-words font-semibold text-heading">{user.fullName}</p>
          <p className="text-sm text-text-muted">{m.studentNumber} {user.studentNumber ?? m.unknown}</p></div>}
        <div role="status"><h2 className="text-sm font-semibold text-text-muted">{
          score.resultStage === "final" ? copy.final
            : provisional ? copy.provisional : displayedTotal !== null ? copy.liveScore : m.total
        }</h2>
          <p className="text-2xl font-semibold tabular-nums text-heading">{displayedTotal === null ? m.totalUnavailable :
            points(displayedTotal, locale) + (score.maximum == null ? "" : " / " + points(score.maximum, locale))}</p>
          {score.confirmedZero && <p className="text-sm text-text-muted">{copy.effects.confirmed_zero}</p>}
          {(score.resultStage === "preliminary" || score.resultStage === "pending_finalization") &&
            <p className="text-sm text-text-muted">{copy[score.resultStage]}</p>}
          {score.resultStage === "preliminary" && score.feedbackUntil && <p className="text-sm text-text-muted">
            {copy.feedbackUntil} <time dateTime={score.feedbackUntil}>{new Intl.DateTimeFormat(locale,{
              dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Ho_Chi_Minh",
            }).format(new Date(score.feedbackUntil))}</time>
          </p>}
          {!!score.semesterCapExcess && <p className="text-sm text-text-muted">{copy.excess}: {points(score.semesterCapExcess, locale)}</p>}
        </div>
        <div className="border-t border-divider pt-3"><h2 className="text-sm font-semibold text-text-muted">{copy.classification}</h2>
          <p className="font-semibold text-heading">{score.classification
            ? policyDisplay(locale, score.classificationDisplay, "label",
              (copy.grades as Record<string, string>)[score.classification] ?? score.classification)
            : copy.classificationStates[score.classificationStatus]}</p></div>
      </SurfaceCard>
      <div className="min-w-0 space-y-3">
        <h2 className="text-lg font-semibold">{copy.categories}</h2>
        {score.reasonCodes.includes("historical_policy") ? <Alert variant="warning">{c.historicalPolicy}</Alert> :
          score.status === "no_records" ? <EmptyState title={copy.states.no_records} className="!min-h-0"/> :
          score.status !== "available" && <Alert variant="warning">{copy.states[score.status]}</Alert>}
        <Reasons codes={score.reasonCodes} locale={locale}/>
        {!!score.categories.length && <ScoreTable key={score.semesterId} score={score} locale={locale}/>}
      </div>
    </div>}
  </section>;
}
