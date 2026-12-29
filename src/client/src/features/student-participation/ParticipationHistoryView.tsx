"use client";
import Link from "next/link";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { parseLocale } from "@/i18n/config";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { FilterBar } from "@/components/ui/FilterBar";
import { LoadingState } from "@/components/ui/LoadingState";
import { Pagination } from "@/components/ui/Pagination";
import { TextInput } from "@/components/ui/TextInput";
import { useAsyncResource, type Resource } from "@/hooks/useAsyncResource";
import { isApiError } from "@/libs/api-client";
import { participationInstant } from "../participation-shared/locale";
import { semesterLabel } from "../participation-shared/semester-label";
import { TermSelect, shortYear, shortTerm } from "../participation-shared/TermSelect";
import { historyApi, type HistoryItem } from "./history-api";

function ResourceNotice<T>({ resource }: { resource: Resource<T> }) {
 const t=useTranslations("participationHistory");
 if (resource.status==="loading") return <LoadingState label={t("loading")}/>;
 if (resource.status==="success") return null;
 const denied=isApiError(resource.error)&&[401,403,404].includes(resource.error.status);
 return <ErrorState title={denied?t("denied"):t("error")} onRetry={denied?undefined:resource.retry} retryLabel={t("retry")}/>;
}
export function ParticipationHistoryView() {
 const locale=parseLocale(useLocale()), t=useTranslations("participationHistory");
 const [year,setYear]=useState(""), [semester,setSemester]=useState(""), [draft,setDraft]=useState(""), [q,setQ]=useState(""), [page,setPage]=useState(1);
 const terms=useAsyncResource(historyApi.semesters,[]);
 const choices=(terms.data??[]).filter(term=>!year||term.academicYear===year);
 const years=[...new Set((terms.data??[]).map(term=>term.academicYear))].sort();
 const selectedIds=year&&!semester?choices.map(term=>term.semesterId).join(","):"";
 const history=useAsyncResource(()=>historyApi.list(page,semester,q,selectedIds),[page,semester,q,selectedIds],!year||!!choices.length);
 const termName=(id:string)=>{const term=terms.data?.find(term=>term.semesterId===id);return term?semesterLabel(term.name,locale,term.academicYear):t("unavailable");};
 const time=(row:HistoryItem)=>row.scheduleTimes?.length ? <div className="space-y-1">{row.scheduleTimes.map((session,index)=><div key={session.sessionId}>
   {row.scheduleTimes!.length>1&&<span className="font-medium">{locale==="vi"?"Buổi":"Session"} {index+1}: </span>}
   {participationInstant(session.startsAt,locale)} – {participationInstant(session.endsAt,locale)}
 </div>)}</div>:t("unavailable");
 const keyword=locale==="vi"?"Tên hoặc mã hoạt động":"Activity name or code";
 return <section lang={locale} aria-labelledby="participation-history-title" className="space-y-6 p-4 sm:p-6">
  <h1 id="participation-history-title" className="text-2xl font-semibold">{t("title")}</h1>
  <form onSubmit={event=>{event.preventDefault();setQ(draft.trim());setPage(1);}}><FilterBar>
   <TermSelect label={t("semester")} value={semester} disabled={!terms.data} options={[{value:"",label:locale==="vi"?"Tất cả":"All"},...choices.map(term=>({value:term.semesterId,label:year?shortTerm(term.name,locale,term.academicYear):termName(term.semesterId)}))]} onChange={value=>{setSemester(value);setPage(1);}}/>
   <TermSelect label={locale==="vi"?"Năm học":"Academic year"} value={year} disabled={!terms.data} options={[{value:"",label:locale==="vi"?"Tất cả":"All"},...years.map(value=>({value,label:shortYear(value)}))]} onChange={value=>{setYear(value);setSemester("");setPage(1);}}/>
   <label className="space-y-1">{keyword}<TextInput value={draft} maxLength={120} onChange={event=>setDraft(event.target.value)}/></label>
   <Button type="submit" className="!rounded-md">{t("apply")}</Button>
  </FilterBar></form>
  <ResourceNotice resource={terms}/><ResourceNotice resource={history}/>
  {history.data&&<><DataTable caption={t("title")} rows={history.data.items} rowKey={row=>row.registrationId}
   empty={<EmptyState title={semester||year||q?t("noMatches"):t("empty")}/>} columns={[
    {key:"activity",header:t("activity"),cell:row=><Link className="font-medium text-primary underline underline-offset-4" href={`/student/activities/${encodeURIComponent(row.activity.activityId)}`}>{row.activity.title}</Link>},
    {key:"semester",header:t("semester"),cell:row=>row.semesterIds.map(termName).join(", ")},
    {key:"state",header:t("status"),cell:row=><span title={row.integrityIssue||row.dependencyCode?t("unavailable"):undefined}>{row.outcome===null||row.integrityIssue||row.dependencyCode?"—":row.outcome==="verified"?t("verified"):(locale==="vi"?"Chưa xác minh":"Not verified")}</span>},
    {key:"time",header:locale==="vi"?"Thời gian":"Time",cell:time},
   ]}/>{history.data.pagination.totalPages>1&&<Pagination page={page} totalPages={history.data.pagination.totalPages} onPageChange={setPage}
    labels={{navigation:t("pagination"),previous:t("previous"),next:t("next"),position:`${page} / ${history.data.pagination.totalPages}`}}/>}</>}
 </section>;
}
