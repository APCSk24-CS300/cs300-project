"use client";

import { useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { FormField } from "@/components/ui/FormField";
import { Select } from "@/components/ui/Select";
import { TextInput } from "@/components/ui/TextInput";
import { useAsyncResource } from "@/hooks/useAsyncResource";
import { RequestLayout, RequestResourceNotice } from "./RequestLayout";
import { requestMessages, type RequestsLocale } from "./messages";
import { workflowCopy } from "./workflow-copy";
import { requestsApi, type RequestSchemas } from "./requests-api";
import { useRequestCommand } from "./useRequestCommand";

const locales = (language?:string): RequestsLocale => language==="en" ? "en" : "vi";
const toVietnamInput = (value:string|null) => value ? new Date(Date.parse(value)+7*3600000).toISOString().slice(0,16) : "";

export function FacultyAppealWindows({language}:{language?:string}) {
  const [locale,setLocale] = useState<RequestsLocale>(locales(language));
  const [faculty,setFaculty] = useState("");
  const [term,setTerm] = useState("");
  const d=workflowCopy[locale];
  const choices=useAsyncResource(requestsApi.windowOptions,[]);
  const record=useAsyncResource(()=>requestsApi.window(faculty,term),[faculty,term],!!faculty&&!!term);
  return <RequestLayout title={d.windows} locale={locale} onLanguage={setLocale}>
    <RequestResourceNotice resource={choices} locale={locale} />
    {choices.data && <div className="grid gap-3 sm:grid-cols-2">
      <FormField label={d.faculty} hideRequirementBadge><Select value={faculty} onChange={e=>setFaculty(e.target.value)}
        options={[{value:"",label:d.select},...choices.data.faculties.map(v=>({value:v.id,label:v.label}))]} /></FormField>
      <FormField label={d.chooseTerm} hideRequirementBadge><Select value={term} onChange={e=>setTerm(e.target.value)}
        options={[{value:"",label:d.select},...choices.data.semesters.map(v=>({value:v.id,label:v.label}))]} /></FormField>
    </div>}
    {faculty&&term&&<RequestResourceNotice resource={record} locale={locale} />}
    {record.data&&<WindowForm key={`${faculty}-${term}-${record.data.version}`} window={record.data} locale={locale} reload={record.retry} />}
  </RequestLayout>;
}

function WindowForm({window,locale,reload}:{window:RequestSchemas["Window"];locale:RequestsLocale;reload:()=>void}) {
  const d=workflowCopy[locale],m=requestMessages[locale];
  const [open,setOpen]=useState(toVietnamInput(window.opensAt));
  const [close,setClose]=useState(toVietnamInput(window.closesAt));
  const command=useRequestCommand<RequestSchemas["WindowResult"]>();
  const disabled=command.busy||command.retryable||!!command.result;
  return <form className="space-y-3 rounded-card border border-divider p-4" onSubmit={event=>{
    event.preventDefault();
    void command.run(key=>requestsApi.saveWindow(window.facultyId,window.semesterId,{
      expectedVersion:window.version,opensAt:open+":00+07:00",closesAt:close+":00+07:00"},key));
  }}>
    {!window.version&&!command.result&&<Alert>{d.unconfigured}</Alert>}
    <fieldset disabled={disabled} className="space-y-3">
      <FormField label={d.opens} required hideRequirementBadge><TextInput type="datetime-local" value={open} onChange={e=>setOpen(e.target.value)} /></FormField>
      <FormField label={d.closes} required hideRequirementBadge><TextInput type="datetime-local" value={close} onChange={e=>setClose(e.target.value)} /></FormField>
      <Button type="submit" disabled={!open||!close||close<=open}>{d.saveWindow}</Button>
    </fieldset>
    {command.result&&<Alert variant="success">{d.saved}</Alert>}
    {!!command.error&&<Alert variant="error">{command.retryable ? m.uncertain : m.contextChanged}</Alert>}
    {command.retryable&&<Button disabled={command.busy} type="button" onClick={()=>void command.retry()}>{m.retry}</Button>}
    {(!command.retryable&&(command.result||!!command.error))&&<Button type="button" variant="outline" onClick={reload}>{m.retry}</Button>}
  </form>;
}
