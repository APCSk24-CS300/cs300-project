"use client";

import { CriterionSelect } from "../participation-shared/CriterionSelect";
import { criterionOption } from "../participation-shared/criterion-options";
import { useLocale } from "next-intl";
import { parseLocale } from "@/i18n/config";

import Link from "next/link";
import { useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormField } from "@/components/ui/FormField";
import { Select } from "@/components/ui/Select";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { isApiError } from "@/libs/api-client";
import { RequestLayout, RequestResourceNotice } from "./RequestLayout";
import { requestsApi, type RequestReceipt, type RequestSchemas, type ReviewAction } from "./requests-api";
import { requestMessages, requestStatus, type RequestsLocale } from "./messages";
import { appealSubjectLabel, proofFactLabels, workflowCopy } from "./workflow-copy";
import { useRequestCommand } from "./useRequestCommand";
import { TextInput } from "@/components/ui/TextInput";
import { AssessmentContextFields, completeAssessment, type AssessmentFacts } from "@/features/non-activity-scores/AssessmentContextFields";

const queuePath = "/manager/appeals";

export function ManagerRequestQueue() {
  const locale = parseLocale(useLocale());
  const [pages,setPages] = useState<(string|undefined)[]>([undefined]);
  const cursor = pages[pages.length-1];
  const queue = useAsyncResource(() => requestsApi.queue(cursor),[cursor]);
  const m = requestMessages[locale],d = workflowCopy[locale];
  return <RequestLayout title={d.queue} locale={locale}>
    <Button href={queuePath+"/windows"} variant="outline">{d.windows}</Button>
    <RequestResourceNotice resource={queue} locale={locale} />
    {queue.data?.items.length===0 && <EmptyState title={m.empty} />}
    {!!queue.data?.items.length && <ul className="divide-y divide-divider rounded-card border border-divider bg-surface">
      {queue.data.items.map(item=><li key={item.requestId} className="flex flex-wrap justify-between gap-3 p-4">
        <div><Link className="font-semibold text-primary underline" href={`${queuePath}/${item.requestId}`}>
          {item.subjectLabel}</Link><p className="text-sm text-text-muted">{item.student.label} · {item.requestId}</p></div>
        <p className="text-sm">{requestStatus[locale][item.status]}</p>
      </li>)}
    </ul>}
    {pages.length>1 && <Button type="button" variant="outline" onClick={()=>setPages(pages.slice(0,-1))}>{m.previous}</Button>}
    {queue.data?.nextCursor && <Button type="button" variant="outline" onClick={()=>setPages([...pages,queue.data!.nextCursor!])}>{m.more}</Button>}
  </RequestLayout>;
}

export function ManagerRequestReview({requestId}:{requestId:string}) {
  const locale = parseLocale(useLocale());
  const read=useAsyncResource(()=>requestsApi.reviewVersion(requestId),[requestId]);
  const command=useRequestCommand<RequestSchemas["OpenResult"]>();
  const [opened,setOpened]=useState<RequestSchemas["OpenedDetail"]>();
  const [refresh,setRefresh]=useState(false);
  const [closed,setClosed]=useState<RequestSchemas["RequestStatus"]>();
  const m=requestMessages[locale],d=workflowCopy[locale];

  async function show(retry:boolean) {
    if (!read.data) return;
    const result=await (retry ? command.retry() : command.run(key=>requestsApi.open(requestId,key,read.data!.requestVersion)));
    if (result?.kind==="detail") {
      setOpened(result);
      setRefresh(false);
    } else if (result?.kind === "closed") {
      setClosed(result.receipt.current.status);
    } else if (result) {
      setOpened(undefined);
      setRefresh(true);
      read.retry();
    }
  }

  return <RequestLayout title={d.open} locale={locale}>
    <Button href={queuePath} variant="outline">{d.queue}</Button>
    {!opened && <>
      <RequestResourceNotice resource={read} locale={locale} />
      {refresh && <Alert variant="warning">{m.contextChanged}</Alert>}
      {!!command.error && <Alert variant="error">{command.retryable ? m.uncertain : m.contextChanged}</Alert>}
      {closed && <Alert>{requestStatus[locale][closed]}</Alert>}
      {read.data && !closed && <Button type="button" disabled={command.busy} onClick={()=>void show(command.retryable)}>
        {command.busy ? m.editing : command.retryable ? m.retry : d.open}</Button>}
      {isApiError(command.error) && command.error.status===412 && <Button type="button" variant="outline" onClick={read.retry}>{m.retry}</Button>}
    </>}
    {opened && <ReviewPanel detail={opened.detail} locale={locale} refresh={()=>{setOpened(undefined);read.retry();}} />}
  </RequestLayout>;
}

type Decision = "ask" | "reject" | "duplicate" | "approve" | "reflected";

function ReviewPanel({detail,locale,refresh}:{detail:RequestSchemas["ManagerDetail"];locale:RequestsLocale;refresh:()=>void}) {
  const [mode,setMode]=useState<Decision>("reject");
  const [text,setText]=useState("");
  const [basis,setBasis]=useState("");
  const [ruleKey,setRuleKey]=useState("");
  const [points,setPoints]=useState("");
  const [statusValueRef,setStatusValue]=useState("");
  const [occurredAt,setOccurredAt]=useState("");
  const [occurrenceBasis,setOccurrenceBasis]=useState("");
  const [occurrenceReference,setOccurrenceReference]=useState("");
  const [requiredSessionsMet,setRequiredSessionsMet]=useState(false);
  const [firstRoundCompleted,setFirstRoundCompleted]=useState(false);
  const [assessmentDraft,setAssessmentDraft]=useState<Partial<AssessmentFacts>>();
  const [proofEvidence,setProofEvidence]=useState("");
  const [externalVerified,setExternalVerified]=useState(false);
  const [achievementReference,setAchievementReference]=useState("");
  const [facts,setFacts]=useState<Record<string,string>>({});
  const [proofCheck,setProofCheck]=useState<{ key:string; result:RequestSchemas["RecognitionProofResult"] }>();
  const [checkingProof,setCheckingProof]=useState(false);
  const [proofError,setProofError]=useState(false);
  const [ruleBasis,setRuleBasis]=useState("");
  const [entitlementBasis,setEntitlementBasis]=useState("");
  const [checked,setChecked]=useState<string[]>([]);
  const [downloadError,setDownloadError]=useState(false);
  const [downloading,setDownloading]=useState(false);
  const m=requestMessages[locale],d=workflowCopy[locale];
  const command=useRequestCommand<RequestReceipt>();
  const context=useAsyncResource(()=>requestsApi.reviewContext(detail.request.requestId),[detail.request.requestId]);
  const evidence=detail.revisions[0]?.evidence ?? [];
  const blocked=command.busy||command.retryable||!!command.result;
  const subject="type" in detail.subjectDetails ? detail.subjectDetails : undefined;
  const review=context.data?.requestVersion===detail.request.version ? context.data : undefined;
  const recognition=subject?.type==="external_recognition";
  const nonActivity=subject?.type==="non_activity_score_appeal";
  const statusSubject=nonActivity && subject.policySubject.kind==="status";
  const occurrenceSubject=nonActivity && subject.policySubject.kind==="occurrence";
  const firstOccurrence=occurrenceSubject && subject.policySubject.subjectRef.startsWith("achievement:");
  const nonActivityProof=review?.nonActivityProofRequired;
  const assessment=review?.assessmentContext;
  const assessmentFacts=assessmentDraft ?? assessment;
  const revoking=nonActivity && subject.claim==="revoke";
  const needsProof=review?.recognitionProofRequired || nonActivityProof;
  const ruleChoice=review?.policyChoices?.find(option=>option.rule.ruleKey===ruleKey);
  const rule=ruleChoice?.rule;
  const occurrenceVerification={occurredAt,verificationBasis:occurrenceBasis,sourceReference:occurrenceReference,
    ...(needsProof ? {} : { requiredSessionsMet,firstRoundCompleted })};
  const validOccurrence=occurrenceBasis.trim() && occurrenceReference.trim() &&
    Number.isFinite(Date.parse(occurredAt)) && /(?:Z|[+-]\d\d:\d\d)$/i.test(occurredAt);
  const proofFields = needsProof && (ruleChoice || assessment || revoking) && externalVerified && checked.includes(proofEvidence) ? {
        evidenceId:proofEvidence,eligible:true as const,
        achievementReference:achievementReference.trim() || undefined,
        facts:Object.fromEntries((ruleChoice?.proofFacts ?? []).filter(fact=>facts[fact.id]?.trim()).map(fact=>{
          const value=facts[fact.id].trim();
          return [fact.id,{ status:"verified",value:fact.type==="boolean" ? value==="true" : fact.type==="integer" ? Number(value) : value }];
        })) as RequestSchemas["NonActivityProof"]["facts"],
    } : undefined;
  const proofInput:RequestSchemas["RecognitionProofReview"]|undefined = recognition && proofFields && rule && validOccurrence
    ? { rule,evidenceIds:checked,occurrenceVerification,recognitionProof:{ ...proofFields,externalSubjectVerified:true } } : undefined;
  let structuredChange:RequestSchemas["UC22RecordChange"]|undefined;
  if (nonActivity && nonActivityProof && proofFields && basis.trim()) {
    if (revoking) structuredChange={operation:"revoke",policyProof:proofFields};
    else if (assessment && assessmentFacts && completeAssessment(assessmentFacts)) {
      structuredChange={operation:"correct",value:{kind:"assessment_context",facts:assessmentFacts},policyProof:proofFields};
    } else if (rule && (!occurrenceSubject || occurrenceBasis.trim() && Number.isFinite(Date.parse(occurredAt)) &&
        /(?:Z|[+-]\d\d:\d\d)$/i.test(occurredAt) && (!firstOccurrence || occurrenceReference.trim()))) {
      structuredChange={operation:subject.claim==="missing" ? "record_missing" : "correct",value:{kind:"rule",rule},
        occurrenceBasis:occurrenceSubject ? occurrenceBasis : undefined,occurrenceReference:firstOccurrence ? occurrenceReference : undefined,
        policyProof:{...proofFields,occurredAt:occurrenceSubject ? occurredAt : undefined}};
    }
  }
  const nonActivityInput:RequestSchemas["NonActivityProofReview"]|undefined = structuredChange ?
    {verificationBasis:basis,evidenceIds:checked,recordChange:structuredChange} : undefined;
  const proofKey=JSON.stringify(proofInput ?? nonActivityInput);
  const currentProof=proofCheck?.key===proofKey ? proofCheck?.result : undefined;
  const token=needsProof ? currentProof?.decisionToken : review?.decisionToken;
  const canApprove=(needsProof ? !!review.policyChoices?.length || !!assessment : !!token) && detail.actions.includes("approve");
  const canReflect=nonActivityProof ? !assessment && !revoking && !!review?.policyChoices?.length && (firstOccurrence || review.relatedSourceState==="recorded") :
    !!token && !!review?.relatedResultRef && subject && subject.type!=="external_recognition" &&
    (review.relatedSourceState==="recorded" || review.relatedSourceState==="revoked");
  const scored=mode==="approve" || mode==="reflected";
  const requestedPoints=points==="" ? undefined : Number(points);
  const validPoints=requestedPoints===undefined || Number.isSafeInteger(requestedPoints);
  const decisionOptions:{value:Decision;label:string}[]=[
    {value:"reject",label:d.reject},{value:"duplicate",label:d.duplicate},
    ...(detail.actions.includes("ask") ? [{value:"ask" as const,label:d.ask}] : []),
    ...(canApprove ? [{value:"approve" as const,label:d.approve}] : []),
    ...(canReflect ? [{value:"reflected" as const,label:d.alreadyReflected}] : []),
  ];

  function scoringAction(): ReviewAction | undefined {
    if (!subject || !token || !basis.trim() || !checked.length) return;
    const common={decisionToken:token,verificationBasis:basis,evidenceIds:checked};
    const approval={action:"approve" as const,note:text.trim() || undefined,...common};
    const relatedResultRef = nonActivityProof ? currentProof?.relatedResultRef : review?.relatedResultRef;
    const reflected=relatedResultRef && text.trim() ? {
      action:"reject" as const,disposition:"already_reflected" as const,reason:text,relatedResultRef,...common,
    } : undefined;
    if (subject.type==="activity_score_appeal") {
      if (mode==="approve" && canApprove) return {...approval,type:subject.type};
      if (mode==="reflected" && canReflect && reflected) return {...reflected,type:subject.type};
    }
    if (recognition && mode==="approve" && canApprove && rule && validPoints && validOccurrence && ruleBasis.trim() && entitlementBasis.trim()) {
      return {...approval,type:subject.type,rule,requestedPoints:needsProof ? undefined : requestedPoints,
        ruleSelectionBasis:ruleBasis,entitlementBasis,occurrenceVerification,recognitionProof:proofInput?.recognitionProof};
    }
    if (!nonActivity) return;
    if (nonActivityProof) {
      if (!nonActivityInput) return;
      if (mode==="approve" && canApprove && !relatedResultRef) return {...approval,type:subject.type,recordChange:nonActivityInput.recordChange};
      if (mode==="reflected" && canReflect && reflected) return {...reflected,type:subject.type,recordChange:nonActivityInput.recordChange};
      return;
    }
    const value:RequestSchemas["UC22RuleValue"]|RequestSchemas["UC22StatusValue"]|undefined =
      statusSubject && statusValueRef ? {kind:"status",statusValueRef} : rule && validPoints ? {kind:"rule",rule,requestedPoints} : undefined;
    const recordChange:RequestSchemas["UC22RecordChange"]|undefined = subject.claim==="revoke" ? {operation:"revoke"}
      : value && (!occurrenceSubject || occurrenceBasis.trim()) && (!firstOccurrence || occurrenceReference.trim())
        ? {operation:subject.claim==="missing"?"record_missing":"correct",value,occurrenceBasis:occurrenceSubject ? occurrenceBasis : undefined,
          occurrenceReference:firstOccurrence ? occurrenceReference : undefined,
          requiredSessionsMet:occurrenceSubject ? requiredSessionsMet : undefined} : undefined;
    if (!recordChange) return;
    if (mode==="approve" && canApprove) return {...approval,type:subject.type,recordChange};
    if (mode==="reflected" && canReflect && reflected) return {...reflected,type:subject.type,recordChange};
  }

  async function verifyProof() {
    if ((!proofInput && !nonActivityInput) || !proofKey) return;
    setProofError(false);
    setProofCheck(undefined);
    setCheckingProof(true);
    try { setProofCheck({ key:proofKey,result:proofInput ? await requestsApi.previewRecognition(detail.request.requestId,proofInput,detail.request.version) :
      await requestsApi.previewScoringProof(detail.request.requestId,nonActivityInput!,detail.request.version) }); }
    catch { setProofError(true); }
    finally { setCheckingProof(false); }
  }

  async function download(file:RequestSchemas["Evidence"]) {
    setDownloadError(false);
    setDownloading(true);
    try {
      const blob=await requestsApi.evidence(detail.request.requestId,file.evidenceId,"attachment");
      const url=URL.createObjectURL(blob);
      const anchor=document.createElement("a");
      anchor.href=url;anchor.download=file.file.fileName;anchor.click();
      setTimeout(()=>URL.revokeObjectURL(url),0);
    } catch {setDownloadError(true);} finally {setDownloading(false);}
  }

  const action:ReviewAction|undefined = scored ? scoringAction() : !text.trim() ? undefined : mode==="ask" && detail.actions.includes("ask") ?
    {action:"request_information",note:text} : mode==="duplicate" && detail.actions.includes("reject") && basis.trim() && checked.length ?
      {action:"reject",disposition:"duplicate",reason:text,verificationBasis:basis,evidenceIds:checked} :
      mode==="reject" && detail.actions.includes("reject") ? {action:"reject",disposition:"ordinary_rejection",reason:text} : undefined;

  function submit() {
    if (action) return command.run(key=>requestsApi.reviewAction(detail.request.requestId,action,key,detail.request.version));
  }

  return <div className="space-y-4">
    <article className="space-y-2 rounded-card border border-divider bg-surface p-4">
      <h2 className="text-xl font-semibold">{appealSubjectLabel(locale,nonActivity ? subject.policySubject : undefined,detail.request.subjectLabel)}</h2>
      <p className="text-sm">{detail.request.student.label} · {detail.request.requestId}</p>
      <p className="whitespace-pre-wrap">{detail.description}</p>
    </article>
    {(context.data ? context.data.blockerCodes.includes("SCORING_CONFIGURATION_REQUIRED") : detail.blockerCodes.length>0) &&
      <Alert variant="warning">{d.scoringBlocked}</Alert>}
    <RequestResourceNotice resource={context} locale={locale} />
    {!!context.data?.potentialMatches.length && <section aria-label={m.matches} className="space-y-2">
      <h2 className="font-semibold">{m.matches}</h2>
      {context.data.potentialMatches.map(item=><Link className="block text-primary underline" key={item.requestId}
        href={`${queuePath}/${item.requestId}`}>{item.subjectLabel ?? item.requestId}</Link>)}
    </section>}
    <section className="space-y-2 rounded-card border border-divider p-4">
      <h2 className="font-semibold">{d.reviewNotes}</h2>
      {detail.assignmentHistory.map((entry,i)=><p key={`${entry.manager.id}-${i}`} className="text-sm">
        {entry.manager.label} · <time dateTime={entry.assignedAt}>{new Date(entry.assignedAt).toLocaleString(locale==="vi"?"vi-VN":"en-GB",{timeZone:"Asia/Ho_Chi_Minh"})}</time>
        {entry.endedReason && ` · ${entry.endedReason}`}
      </p>)}
      {detail.prompts.map(prompt=><article key={prompt.promptId} className="border-t border-divider pt-2">
        <p className="whitespace-pre-wrap">{prompt.askedBy.label} · {prompt.note}</p>
        {prompt.reply && <p className="whitespace-pre-wrap">{prompt.repliedBy?.label} · {prompt.reply}</p>}
      </article>)}
      {evidence.map(file=><div key={file.evidenceId} className="flex flex-wrap items-center gap-2">
        <span>{file.file.fileName}</span>
        {file.availability==="available" ? <Button type="button" size="sm" variant="outline" disabled={downloading}
          onClick={()=>void download(file)}>{m.download}</Button> : <span>{m.unavailableFile}</span>}
      </div>)}
      {downloadError && <Alert variant="error">{m.unavailableFile}</Alert>}
    </section>
    <form className="space-y-3 rounded-card border border-divider p-4" onSubmit={event=>{event.preventDefault();void submit();}}>
      <fieldset disabled={blocked} className="space-y-3">
        <FormField label={d.decision} hideRequirementBadge><Select value={mode}
          onChange={event=>setMode(decisionOptions.find(option=>option.value===event.target.value)?.value ?? "reject")}
          options={decisionOptions} /></FormField>
        <FormField label={mode==="ask"?d.prompt:mode==="approve"?d.note:d.reason} required={mode!=="approve"} hideRequirementBadge><textarea className="w-full rounded-lg border border-border p-2"
          value={text} onChange={event=>setText(event.target.value)} /></FormField>
        {(mode==="duplicate" || scored) && <>
          <FormField label={d.basis} required hideRequirementBadge><textarea className="w-full rounded-lg border border-border p-2"
            value={basis} onChange={event=>setBasis(event.target.value)} /></FormField>
          {evidence.filter(file=>file.availability==="available").map(file=><label key={file.evidenceId} className="flex gap-2">
            <input type="checkbox" checked={checked.includes(file.evidenceId)} onChange={event=>setChecked(previous=>event.target.checked ?
              [...previous,file.evidenceId] : previous.filter(id=>id!==file.evidenceId))} />{file.file.fileName}
          </label>)}
        </>}
        {scored && assessment && assessmentFacts && <AssessmentContextFields facts={assessmentFacts} change={setAssessmentDraft} locale={locale} />}
        {scored && statusSubject && !assessment && subject.claim!=="revoke" && <FormField label={d.statusValue} required hideRequirementBadge>
          <Select value={statusValueRef} onChange={event=>setStatusValue(event.target.value)} options={[
            {value:"",label:d.select},{value:"completed",label:d.completed},{value:"mandatory_not_completed",label:d.notCompleted}]} />
        </FormField>}
        {scored && (recognition || nonActivity && !statusSubject && subject.claim!=="revoke") && <>
          <FormField label={d.policyRule} required hideRequirementBadge><CriterionSelect value={ruleKey} onValueChange={setRuleKey}
            options={[{value:"",label:d.select},...(review?.policyChoices ?? []).map(choice=>criterionOption(locale,choice.rule.ruleKey,choice,choice.label,choice.rule.ruleKey))]} /></FormField>
          {!needsProof && <FormField label={d.reviewedPoints} hideRequirementBadge>
            <TextInput type="number" step={1} value={points} onChange={event=>setPoints(event.target.value)} />
          </FormField>}
        </>}
        {scored && (recognition || occurrenceSubject && subject.claim!=="revoke") && <FormField label={d.occurrenceBasis} required hideRequirementBadge>
          <TextInput value={occurrenceBasis} onChange={event=>setOccurrenceBasis(event.target.value)} />
        </FormField>}
        {scored && (recognition || firstOccurrence) && <FormField label={d.occurrenceReference} hint={d.occurrenceReferenceHint} required hideRequirementBadge>
          <TextInput value={occurrenceReference} maxLength={200} onChange={event=>setOccurrenceReference(event.target.value)} />
        </FormField>}
        {scored && (recognition || nonActivityProof && occurrenceSubject && !revoking) &&
          <FormField label={d.occurrenceTime} required hideRequirementBadge>
            <TextInput value={occurredAt} onChange={event=>setOccurredAt(event.target.value)} placeholder="2026-09-14T09:00:00+07:00" />
          </FormField>}
        {scored && recognition && <>
          <FormField label={d.ruleBasis} required hideRequirementBadge><TextInput value={ruleBasis} onChange={event=>setRuleBasis(event.target.value)} /></FormField>
          <FormField label={d.entitlementBasis} required hideRequirementBadge>
            <TextInput value={entitlementBasis} onChange={event=>setEntitlementBasis(event.target.value)} />
          </FormField>
          {!needsProof && <label className="flex gap-2"><input type="checkbox" checked={firstRoundCompleted}
            onChange={event=>setFirstRoundCompleted(event.target.checked)} />{d.firstRoundCompleted}</label>}
        </>}
        {scored && needsProof && <>
            <label className="flex gap-2"><input type="checkbox" checked={externalVerified}
              onChange={event=>setExternalVerified(event.target.checked)} />{recognition ? d.verifiedExternalSubject :
                revoking || assessment ? d.verifiedCorrectionEvidence : d.verifiedAppealEligibility}</label>
            <FormField label={d.proofEvidence} required hideRequirementBadge><Select value={proofEvidence}
              onChange={event=>setProofEvidence(event.target.value)} options={[{ value:"",label:d.select },...evidence
                .filter(file=>checked.includes(file.evidenceId)).map(file=>({ value:file.evidenceId,label:file.file.fileName }))]} /></FormField>
            {(recognition || occurrenceSubject && !revoking) && <FormField label={d.achievementReference} hideRequirementBadge><TextInput value={achievementReference} maxLength={200}
              onChange={event=>setAchievementReference(event.target.value)} /></FormField>}
            {ruleChoice?.proofFacts?.map(fact=>{
              const change=(value:string)=>setFacts(previous=>({...previous,[fact.id]:value}));
              const label=proofFactLabels[locale][fact.id.replaceAll(".","_")] ?? fact.id;
              const options=fact.type==="enum" ? (fact.values ?? []).map(value=>({ value,label:value.replaceAll("_"," ") })) :
                [{ value:"true",label:d.verifiedYes },{ value:"false",label:d.verifiedNo }];
              return <FormField label={label} key={fact.id} required hideRequirementBadge>
                {fact.type==="boolean" || fact.type==="enum" ? <Select value={facts[fact.id] ?? ""}
                  onChange={event=>change(event.target.value)} options={[{ value:"",label:d.select },...options]} /> :
                  <TextInput value={facts[fact.id] ?? ""} inputMode={fact.type==="integer" ? "numeric" : "decimal"}
                    onChange={event=>change(event.target.value)} />}
              </FormField>;
            })}
            <Button type="button" variant="outline" disabled={(!proofInput && !nonActivityInput) || checkingProof} onClick={()=>void verifyProof()}>{d.verifyProof}</Button>
            {currentProof && currentProof.points !== null && <p>{d.policyAward} {currentProof.points}</p>}
            {nonActivityProof && currentProof?.relatedResultRef && <Alert>{d.alreadyReflected}</Alert>}
            {proofError && <Alert variant="warning">{d.proofBlocked}</Alert>}
        </>}
        {scored && !needsProof && (recognition || occurrenceSubject && subject.claim!=="revoke") && <label className="flex gap-2">
          <input type="checkbox" checked={requiredSessionsMet} onChange={event=>setRequiredSessionsMet(event.target.checked)} />
          {d.requiredSessionsMet}
        </label>}
        <Button type="submit" disabled={!action}>{m.confirm}</Button>
      </fieldset>
      {command.result && <Alert variant="success">{d.saved} · {requestStatus[locale][command.result.current.status]}</Alert>}
      {!!command.error && <Alert variant="error">{command.retryable ? m.uncertain : m.error}</Alert>}
      {command.retryable && <Button disabled={command.busy} type="button" onClick={()=>void command.retry()}>{m.retry}</Button>}
      {(command.result || (isApiError(command.error) && command.error.status===412)) &&
        <Button type="button" variant="outline" onClick={refresh}>{m.retry}</Button>}
    </form>
  </div>;
}
