"use client";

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
import { requestsApi, type RequestReceipt, type RequestSchemas } from "./requests-api";
import { requestMessages, requestStatus, type RequestsLocale } from "./messages";
import { workflowCopy } from "./workflow-copy";
import { useRequestCommand } from "./useRequestCommand";

const queuePath = "/manager/appeals";
const localLink = (path:string,locale:RequestsLocale) => `${path}?lang=${locale}`;

export function ManagerRequestQueue({language}:{language?:string}) {
  const [locale,setLocale] = useState<RequestsLocale>(language==="en"?"en":"vi");
  const [pages,setPages] = useState<(string|undefined)[]>([undefined]);
  const cursor = pages[pages.length-1];
  const queue = useAsyncResource(() => requestsApi.queue(cursor),[cursor]);
  const m = requestMessages[locale],d = workflowCopy[locale];
  return <RequestLayout title={d.queue} locale={locale} onLanguage={setLocale}>
    <Button href={localLink(queuePath+"/windows",locale)} variant="outline">{d.windows}</Button>
    <RequestResourceNotice resource={queue} locale={locale} />
    {queue.data?.items.length===0 && <EmptyState title={m.empty} />}
    {!!queue.data?.items.length && <ul className="divide-y divide-divider rounded-card border border-divider bg-surface">
      {queue.data.items.map(item=><li key={item.requestId} className="flex flex-wrap justify-between gap-3 p-4">
        <div><Link className="font-semibold text-primary underline" href={localLink(`${queuePath}/${item.requestId}`,locale)}>
          {item.subjectLabel}</Link><p className="text-sm text-text-muted">{item.student.label} · {item.requestId}</p></div>
        <p className="text-sm">{requestStatus[locale][item.status]}</p>
      </li>)}
    </ul>}
    {pages.length>1 && <Button type="button" variant="outline" onClick={()=>setPages(pages.slice(0,-1))}>{m.previous}</Button>}
    {queue.data?.nextCursor && <Button type="button" variant="outline" onClick={()=>setPages([...pages,queue.data!.nextCursor!])}>{m.more}</Button>}
  </RequestLayout>;
}

export function ManagerRequestReview({requestId,language}:{requestId:string;language?:string}) {
  const [locale,setLocale]=useState<RequestsLocale>(language==="en"?"en":"vi");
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

  return <RequestLayout title={d.open} locale={locale} onLanguage={setLocale}>
    <Button href={localLink(queuePath,locale)} variant="outline">{d.queue}</Button>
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

function ReviewPanel({detail,locale,refresh}:{detail:RequestSchemas["ManagerDetail"];locale:RequestsLocale;refresh:()=>void}) {
  const [mode,setMode]=useState<"ask"|"reject"|"duplicate">("reject");
  const [text,setText]=useState("");
  const [basis,setBasis]=useState("");
  const [checked,setChecked]=useState<string[]>([]);
  const [downloadError,setDownloadError]=useState(false);
  const [downloading,setDownloading]=useState(false);
  const m=requestMessages[locale],d=workflowCopy[locale];
  const command=useRequestCommand<RequestReceipt>();
  const context=useAsyncResource(()=>requestsApi.reviewContext(detail.request.requestId),[detail.request.requestId]);
  const evidence=detail.revisions[0]?.evidence ?? [];
  const modeAvailable=(mode!=="ask" || detail.actions.includes("ask")) && detail.actions.includes("reject");
  const blocked=command.busy||command.retryable||!!command.result;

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

  function submit() {
    const action = mode==="ask" ? {action:"request_information" as const,note:text} : mode==="duplicate" ?
      { action:"reject" as const,disposition:"duplicate" as const,reason:text,verificationBasis:basis,evidenceIds:checked } :
      { action:"reject" as const,disposition:"ordinary_rejection" as const,reason:text };
    return command.run(key=>requestsApi.reviewAction(detail.request.requestId,action,key,detail.request.version));
  }

  return <div className="space-y-4">
    <article className="space-y-2 rounded-card border border-divider bg-surface p-4">
      <h2 className="text-xl font-semibold">{detail.request.subjectLabel}</h2>
      <p className="text-sm">{detail.request.student.label} · {detail.request.requestId}</p>
      <p className="whitespace-pre-wrap">{detail.description}</p>
    </article>
    <Alert variant="warning">{d.scoringBlocked}</Alert>
    <RequestResourceNotice resource={context} locale={locale} />
    {!!context.data?.potentialMatches.length && <section aria-label={m.matches} className="space-y-2">
      <h2 className="font-semibold">{m.matches}</h2>
      {context.data.potentialMatches.map(item=><Link className="block text-primary underline" key={item.requestId}
        href={localLink(`${queuePath}/${item.requestId}`,locale)}>{item.subjectLabel ?? item.requestId}</Link>)}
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
          onChange={event=>setMode(event.target.value==="ask"?"ask":event.target.value==="duplicate"?"duplicate":"reject")}
          options={[{value:"reject",label:d.reject},{value:"duplicate",label:d.duplicate},
            ...(detail.actions.includes("ask") ? [{value:"ask",label:d.ask}] : [])]} /></FormField>
        <FormField label={mode==="ask"?d.prompt:d.reason} required hideRequirementBadge><textarea className="w-full rounded-lg border border-border p-2"
          value={text} onChange={event=>setText(event.target.value)} /></FormField>
        {mode==="duplicate" && <>
          <FormField label={d.basis} required hideRequirementBadge><textarea className="w-full rounded-lg border border-border p-2"
            value={basis} onChange={event=>setBasis(event.target.value)} /></FormField>
          {evidence.filter(file=>file.availability==="available").map(file=><label key={file.evidenceId} className="flex gap-2">
            <input type="checkbox" checked={checked.includes(file.evidenceId)} onChange={event=>setChecked(previous=>event.target.checked ?
              [...previous,file.evidenceId] : previous.filter(id=>id!==file.evidenceId))} />{file.file.fileName}
          </label>)}
        </>}
        <Button type="submit" disabled={!modeAvailable || !text.trim() || (mode==="duplicate" && (!basis.trim() || !checked.length))}>{m.confirm}</Button>
      </fieldset>
      {command.result && <Alert variant="success">{d.saved} · {requestStatus[locale][command.result.current.status]}</Alert>}
      {!!command.error && <Alert variant="error">{command.retryable ? m.uncertain : m.error}</Alert>}
      {command.retryable && <Button disabled={command.busy} type="button" onClick={()=>void command.retry()}>{m.retry}</Button>}
      {(command.result || (isApiError(command.error) && command.error.status===412)) &&
        <Button type="button" variant="outline" onClick={refresh}>{m.retry}</Button>}
    </form>
  </div>;
}
