"use client";

import { policyDisplay } from "@/features/participation-shared/policy-display";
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
import { participationLocale, type ParticipationLocale } from "@/features/participation-shared/locale";
import { useAsyncResource, type Resource } from "@/hooks/useAsyncResource";
import { useAuth } from "@/hooks/useAuth";
import { isApiError } from "@/libs/api-client";
import { policyScoreMessages, scoreMessages } from "./messages";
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

function Contributions({ semesterId, category, locale }: { semesterId:string;category:Category;locale:ParticipationLocale }) {
  const [page,setPage]=useState(1), [section,setSection]=useState(""), [rule,setRule]=useState("");
  const m=scoreMessages[locale], copy=policyScoreMessages[locale];
  const detail=useAsyncResource(()=>trainingScoresApi.policyDetail(semesterId,category.category,section,rule,page),
    [semesterId,category.category,section,rule,page]);
  const rules=category.sections.filter(item=>!section||item.sectionKey===section).flatMap(item=>item.rules);
  return <div className="space-y-4">
    {category.sections.length>0 && <div className="grid gap-3 sm:grid-cols-2">
      <label className="space-y-1 text-sm">{copy.section}<Select value={section} options={[
        { value:"",label:copy.allSections },...category.sections.map(item=>({value:item.sectionKey,label:policyDisplay(locale,item.display,"label",item.sectionKey)})),
      ]} onChange={event=>{ setSection(event.target.value);setRule("");setPage(1); }}/></label>
      <label className="space-y-1 text-sm">{copy.rule}<Select value={rule} disabled={!rules.length} options={[
        { value:"",label:copy.allRules },...rules.map(item=>({value:item.ruleKey,label:policyDisplay(locale,item.display,"label",item.ruleKey)})),
      ]} onChange={event=>{ setRule(event.target.value);setPage(1); }}/></label>
    </div>}
    {rules.length>0 && <DataTable caption={copy.rules} density="compact" rows={rules.filter(item=>!rule||item.ruleKey===rule)}
      rowKey={item=>item.ruleKey} columns={[
        { key:"rule",header:copy.rule,cell:item=>policyDisplay(locale,item.display,"label",item.ruleKey) },
        { key:"raw",header:copy.raw,cell:item=>points(item.rawPoints,locale) },
        { key:"effective",header:copy.effective,cell:item=>points(item.effectivePoints,locale) },
        { key:"reason",header:copy.explanation,cell:item=><Reasons codes={item.reasonCodes} locale={locale}/> },
      ]}/>}
    <ResourceNotice resource={detail} loading={m.loadingDetail} m={m}/>
    {detail.data && <div className="space-y-3">
      {["unavailable","incomplete","integrity_exception"].includes(detail.data.status) &&
        <Alert variant="warning">{copy.states[detail.data.status]}</Alert>}
      <DataTable caption={copy.contributions} density="compact" rows={detail.data.items} rowKey={item=>item.contributionId}
        empty={<EmptyState title={copy.noContributions} className="!min-h-0"/>} columns={[
          { key:"source",header:copy.source,cell:item=><div>{copy.sources[item.source]}<p className="break-all text-sm text-text-muted">{item.sourceLabel}</p>{item.display && <p className="text-sm">{policyDisplay(locale,item.display,"label",item.ruleKey ?? item.sectionKey)}</p>}</div> },
          { key:"state",header:copy.assessment,cell:item=>copy.effects[item.state] },
          { key:"raw",header:copy.raw,cell:item=>points(item.rawPoints,locale) },
          { key:"effective",header:copy.effective,cell:item=>points(item.effectivePoints,locale) },
          { key:"reasons",header:copy.explanation,cell:item=><>
            {item.adjustmentPoints!==null && <p className="text-sm">{copy.adjustment} {points(item.adjustmentPoints,locale)}</p>}
            <Reasons codes={item.reasonCodes} locale={locale}/>
          </> },
        ]}/>
      {detail.data.pagination.totalPages>1 && <Pagination page={page} totalPages={detail.data.pagination.totalPages} onPageChange={setPage}
        labels={{ navigation:copy.contributions,previous:m.previous,next:m.next,position:page+" / "+detail.data.pagination.totalPages }}/>}
    </div>}
  </div>;
}

export function TrainingScoresView({ language }: { language?: string }) {
  const { user }=useAuth();
  const locale=participationLocale(language);
  const m=scoreMessages[locale], copy=policyScoreMessages[locale];
  const [semesterId,setSemesterId]=useState(""), [expanded,setExpanded]=useState<number|null>(null);
  const detailId=useId(), trigger=useRef<HTMLElement|null>(null);
  const semesters=useAsyncResource(trainingScoresApi.semesters,[]);
  const summary=useAsyncResource(()=>trainingScoresApi.policySummary(semesterId),[semesterId],!!semesterId);
  const score=summary.data;
  return <section lang={locale} aria-labelledby="training-scores-title" className="space-y-6 p-4 sm:p-6">
    <header className="flex flex-col gap-4 border-b border-divider pb-4 sm:flex-row sm:items-end sm:justify-between">
      <h1 id="training-scores-title" className="text-2xl font-semibold text-heading">{m.title}</h1>
      <label className="block w-full space-y-1 text-sm font-medium sm:w-56">{m.semester}
        <Select value={semesterId} disabled={!semesters.data?.length} placeholder={m.select}
          options={(semesters.data??[]).map(term=>({value:term.semesterId,label:term.name}))}
          onChange={event=>{setSemesterId(event.target.value);setExpanded(null);}}/>
      </label>
    </header>
    <ResourceNotice resource={semesters} loading={m.loadingTerms} m={m}/>
    {semesters.data?.length===0&&<EmptyState title={m.noTerms}/>}
    {semesterId&&<ResourceNotice resource={summary} loading={m.loadingScores} m={m}/>}
    {score&&<div className="grid items-start gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <SurfaceCard className="space-y-3 border border-divider p-4">
        {user&&<div className="space-y-0.5 border-b border-divider pb-3">
          <p className="break-words font-semibold text-heading">{user.fullName}</p>
          <p className="text-sm text-text-muted">{m.studentNumber} {user.studentNumber??m.unknown}</p>
        </div>}
        <div role="status">
          <h2 className="text-sm font-semibold text-text-muted">{m.total}</h2>
          <p className="text-xl font-semibold tabular-nums">{score.total===null ? m.totalUnavailable : points(score.total,locale)+" / 100"}</p>
          {!!score.semesterCapExcess&&<p className="text-sm">{copy.excess}: {points(score.semesterCapExcess,locale)}</p>}
        </div>
        <div><h2 className="text-sm font-semibold">{copy.classification}</h2>
          <p>{score.classification?copy.grades[score.classification]:copy.classificationStates[score.classificationStatus]}</p></div>
        {score.policyKey&&<div className="break-all text-sm text-text-muted">
          <p className="font-semibold">{m.policy}</p><p>{score.policyKey}</p><p>{score.interpretationRevision}</p>
        </div>}
      </SurfaceCard>
      <div className="min-w-0 space-y-3" onKeyDown={event=>{
        if (event.key==="Escape"&&expanded!==null) {event.preventDefault();trigger.current?.focus();setExpanded(null);}
      }}>
        <h2 className="text-lg font-semibold">{copy.categories}</h2>
        {score.status==="no_records" ? <EmptyState title={copy.states.no_records} className="!min-h-0"/> :
          score.status!=="available"&&<Alert variant="warning">{copy.states[score.status]}</Alert>}
        <Reasons codes={score.reasonCodes} locale={locale}/>
        {!!score.categories.length&&<DataTable caption={copy.categories} density="compact" rows={score.categories} rowKey={item=>String(item.category)}
          columns={[
            { key:"category",header:copy.category,cell:item=><Button variant="ghost" size="sm" aria-expanded={expanded===item.category}
              aria-controls={expanded===item.category?detailId:undefined}
              onClick={event=>{trigger.current=event.currentTarget;setExpanded(expanded===item.category?null:item.category);}}>
              <ChevronDownIcon aria-hidden="true" className={expanded===item.category?"size-4 rotate-180":"size-4"}/>
              {policyDisplay(locale,item.display,"label",item.label??copy.categoryNames[item.category-1])}
            </Button> },
            { key:"raw",header:copy.raw,cell:item=>points(item.rawPoints,locale) },
            { key:"effective",header:copy.effective,cell:item=>points(item.effectivePoints,locale) },
            { key:"maximum",header:m.cap,cell:item=>points(item.maximum,locale) },
            { key:"reasons",header:copy.explanation,cell:item=><Reasons codes={item.reasonCodes} locale={locale}/> },
          ]}
          expandedContent={category=>expanded===category.category?<section id={detailId} aria-label={policyDisplay(locale,category.display,"label",category.label??copy.categoryNames[category.category-1])}>
            <Contributions key={semesterId+":"+category.category} semesterId={semesterId} category={category} locale={locale}/>
          </section>:null}/>}
      </div>
    </div>}
  </section>;
}
