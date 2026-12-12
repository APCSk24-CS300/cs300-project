'use client';
import { INTL_TAG, type Locale } from "@/i18n/config";
import Link from 'next/link';
import { useEffect,useState,type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Alert } from '@/components/ui/Alert';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { SurfaceCard } from '@/components/ui/SurfaceCard';
import { Skeleton } from '@/components/ui/Skeleton';
import { ProgressSignal } from '@/components/ui/progress/ProgressSignal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Tag } from '@/components/ui/Tag';
import { registrationService } from '@/features/registrations/services/registration.service';
import { toRegistrationProblem } from '@/features/registrations/mappers/registration.mapper';
import { useLocale, useTranslations } from 'next-intl';
import { msg } from '@/i18n/message';
import { useMessage } from '@/i18n/useMessage';
import type { ActivityRegistrationDetail, RegistrationProblem } from '@/features/registrations/types/registration';
import { useAuth } from '@/hooks/useAuth';
import { isApiError } from '@/libs/api-client';
import { formatQuarterName } from '@/libs/semester';
import { listActivities,setActivityFollow } from './service';
import type { DiscoveryFilters,DiscoverySummary } from './types';
const format=(value:string|null,locale:Locale)=>value ? new Intl.DateTimeFormat(INTL_TAG[locale],{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(value)) : msg("discovery.toBeAnnounced");
const input='h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm text-text';
const filtersEmpty:DiscoveryFilters={};
const properCase=(value:string)=>value.toLocaleLowerCase().replace(/(^|\s)\p{L}/gu,letter=>letter.toLocaleUpperCase());
const BADGES=['confirmed','waitlisted','pending_approval','cancelled','rejected','open','upcoming','full','closed','ongoing','completed'] as const;
const OUTCOMES=['confirmed','waitlisted','pending_approval','cancelled','rejected'] as const;
const known=<T extends string>(list:readonly T[],value:string):value is T=>(list as readonly string[]).includes(value);
/** The label of a status code; an unknown code is shown as stored. */
const badgeText=(code:string)=>known(BADGES,code)?msg(`discovery.badge.${code}`):properCase(code.replaceAll('_',' '));
function CheckboxFilterGroup({label,options,selected,onToggle,emptyText,error}:{label:string;options:{value:string;label:string}[];selected:string[];onToggle:(value:string)=>void;emptyText?:string;error?:string}) {
 return (
  <fieldset className="flex flex-col gap-2 rounded-xl border border-divider bg-surface-muted/40 p-3">
   <legend className="px-1 text-xs font-semibold text-heading">{label}</legend>
   {options.length===0 ? (
    <p className="text-xs text-text-muted">{emptyText}</p>
   ) : (
    <div className="flex flex-wrap gap-x-4 gap-y-2">
     {options.map(option=>(
      <label key={option.value} className="inline-flex cursor-pointer items-center gap-2 text-sm text-text">
       <input type="checkbox" className="size-4 accent-primary" checked={selected.includes(option.value)} onChange={()=>onToggle(option.value)} />
       <span>{option.label}</span>
      </label>
     ))}
    </div>
   )}
   {error?<p role="alert" className="text-xs text-danger">{error}</p>:null}
  </fieldset>
 );
}
export function ActivityDiscoveryView(){
 const t=useTranslations('discovery');
 const locale=useLocale();
 const tm=useMessage();
 const {user}=useAuth(); const isStudent=user?.role==='student'; const root=isStudent?'/student/activities':'/manager/activity-discovery';
 const [draft,setDraft]=useState<DiscoveryFilters>({}); const [active,setActive]=useState<DiscoveryFilters>({});
 const [items,setItems]=useState<DiscoverySummary[]>([]); const [status,setStatus]=useState<'loading'|'ready'|'error'>('loading');
 const [fieldErrors,setFieldErrors]=useState<Record<string,string>>({}); const [message,setMessage]=useState(''); const [revision,setRevision]=useState(0);
 const [pending,setPending]=useState<{item:DiscoverySummary;detail:ActivityRegistrationDetail}|null>(null); const [busyId,setBusyId]=useState<string|null>(null);
 const [sessionIds,setSessionIds]=useState<string[]>([]);
 const [conflict,setConflict]=useState<{item:DiscoverySummary;detail:ActivityRegistrationDetail;sessionIds:string[];problem:RegistrationProblem}|null>(null);
 const [criteria,setCriteria]=useState<{value:string;label:string}[]>([]);
 const [view,setView]=useState<'grid'|'list'>('grid');
 const [hideClosed,setHideClosed]=useState(false);
 const [page,setPage]=useState(1); const [hasMore,setHasMore]=useState(false); const [loadingMore,setLoadingMore]=useState(false);
 useEffect(()=>{const controller=new AbortController();
   void listActivities(active,controller.signal).then(data=>{if(controller.signal.aborted)return;setItems(data.items);setPage(1);setHasMore(data.hasMore);setCriteria(current=>Array.from(new Map([...current,...data.items.filter(item=>item.score).map(item=>({value:item.score!.criterionId,label:item.score!.criterion}))].map(option=>[option.value,option])).values()));setFieldErrors({});setStatus('ready');}).catch(error=>{if(controller.signal.aborted)return;if(isApiError(error)&&error.status===400){setFieldErrors(error.fieldErrors);setStatus('ready');}else{setStatus('error');setMessage(isApiError(error)&&error.status===401?msg("discovery.sessionExpired"):msg("discovery.loadFailed"));}});
   return()=>controller.abort();
 },[active,revision]);
 async function loadMore(){setLoadingMore(true);try{const data=await listActivities(active,undefined,page+1);setItems(current=>[...current,...data.items.filter(row=>!current.some(known=>known.id===row.id))]);setPage(page+1);setHasMore(data.hasMore);setCriteria(current=>Array.from(new Map([...current,...data.items.filter(item=>item.score).map(item=>({value:item.score!.criterionId,label:item.score!.criterion}))].map(option=>[option.value,option])).values()));}catch(error){setMessage(isApiError(error)&&error.status===401?msg("discovery.sessionExpired"):msg("discovery.loadMoreFailed"));}finally{setLoadingMore(false);}}
 const change=(key:keyof DiscoveryFilters,value:string)=>setDraft(current=>({...current,[key]:value||undefined}));
 const toggle=(key:'topic'|'scoreCriterionId'|'registrationStatus',value:string)=>setDraft(current=>{
  const list=(current[key] as string[]|undefined)??[];
  const next=list.includes(value)?list.filter(item=>item!==value):[...list,value];
  return {...current,[key]:next.length>0?next:undefined};
 });
 const submit=(event:FormEvent)=>{event.preventDefault();setStatus('loading');setActive({...draft});};
 const reset=()=>{setDraft({});setActive({...filtersEmpty});setFieldErrors({});setStatus('loading');setRevision(n=>n+1);};
 async function follow(item:DiscoverySummary){try{await setActivityFollow(item.id,!item.isFollowed);setItems(current=>current.map(row=>row.id===item.id?{...row,isFollowed:!row.isFollowed}:row));setMessage(item.isFollowed?msg("discovery.unfollowed"):msg("discovery.followed"));}catch(error){setMessage(isApiError(error)&&error.status===401?msg("discovery.sessionExpired"):isApiError(error)&&error.status===409?msg("discovery.cannotFollow"):msg("discovery.followFailed"));}}
 async function openRegister(item:DiscoverySummary){setConflict(null);setBusyId(item.id);try{const detail=await registrationService.getActivity(item.id);setSessionIds([]);setPending({item,detail});}catch(error){setMessage(isApiError(error)?error.message:msg("discovery.optionsFailed"));}finally{setBusyId(null);}}
 async function submitRegistration(target:{item:DiscoverySummary;detail:ActivityRegistrationDetail;sessionIds:string[]},acknowledgeConflicts=false){
  const {item,detail,sessionIds:selectedSessionIds}=target;
  setPending(null);setConflict(null);setBusyId(item.id);setMessage('');
  try{const result=await registrationService.register(item.id,{sessionIds:detail.hasSelectableSessions?selectedSessionIds:undefined,joinWaitlist:item.registrationState==='full',acknowledgeConflicts});setItems(current=>current.map(row=>row.id===item.id?{...row,myRegistration:{id:result.registration.id,status:result.registration.status,queuePosition:result.registration.queuePosition}}:row));const outcome=result.registration.status;setMessage(msg('discovery.result',{status:known(OUTCOMES,outcome)?msg(`discovery.outcome.${outcome}`):String(outcome).replaceAll('_',' '),title:item.title}));}
  catch(error){const problem=toRegistrationProblem(error);if(problem.code==='SCHEDULE_CONFLICT'&&!acknowledgeConflicts)setConflict({...target,problem});else setMessage(problem.message||msg("discovery.registerFailed"));}
  finally{setBusyId(null);}
 }
 function register(){if(pending)void submitRegistration({...pending,sessionIds:[...sessionIds]});}
 const visibleItems=hideClosed?items.filter(item=>item.registrationState!=='closed'):items;
 function filterValueLabel(
  key: keyof DiscoveryFilters,
  value: string,
): string {
  if (key === "registrationStatus") {
    return tm(badgeText(value));
  }

  if (key === "topic") {
    if (value === "neither") return t("neither");
    if (value === "a") return "A";
    if (value === "b") return "B";
  }

  if (key === "scoreCriterionId") {
    return criteria.find(
      option => option.value === value,
    )?.label ?? value;
  }

  return value;
}
 return <div className="space-y-7">
 <form onSubmit={submit} className="flex flex-col gap-4 rounded-card border border-divider bg-surface p-5 shadow-xs sm:p-6" aria-label={t('filters')}>
 <div className="flex flex-col gap-3 sm:flex-row sm:items-end"><div className="min-w-0 flex-1"><FormField label={t('search')} hideRequirementBadge><input className={input} value={draft.q??''} onChange={e=>change('q',e.target.value)} /></FormField></div><div className="flex flex-wrap gap-2"><Button type="submit" size="sm" variant="activity">{t('apply')}</Button><Button type="button" size="sm" variant="activity" onClick={reset}>{t('clear')}</Button></div></div>
 <details className="border-t border-divider pt-2"><summary className="cursor-pointer text-sm font-semibold text-primary">{t('more')}</summary><div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
 <FormField label={t('facultyId')} hideRequirementBadge error={fieldErrors.facultyId}><input className={input} value={draft.facultyId??''} onChange={e=>change('facultyId',e.target.value)} /></FormField>
 <FormField label={t('sessionDate')} hideRequirementBadge error={fieldErrors.date}><input type="date" className={input} value={draft.date??''} onChange={e=>change('date',e.target.value)} /></FormField>
 <FormField label={t('location')} hideRequirementBadge><input className={input} value={draft.location??''} onChange={e=>change('location',e.target.value)} /></FormField>
 <CheckboxFilterGroup label={t('topic')} options={[{value:'a',label:'A'},{value:'b',label:'B'},{value:'neither',label:t('neither')}]} selected={draft.topic??[]} onToggle={value=>toggle('topic',value)} />
 <CheckboxFilterGroup label={t('criterion')} options={criteria} selected={draft.scoreCriterionId??[]} onToggle={value=>toggle('scoreCriterionId',value)} emptyText={t('allCriteria')} error={fieldErrors.scoreCriterionId} />
 <CheckboxFilterGroup label={t('registrationStatus')} options={['upcoming','open','full','closed'].map(value=>({value,label:tm(badgeText(value))}))} selected={draft.registrationStatus??[]} onToggle={value=>toggle('registrationStatus',value)} />
 </div></details>
 </form>
 <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
  <label className="inline-flex cursor-pointer items-center gap-3 text-sm font-medium leading-6 text-heading"><input type="checkbox" className="size-4 accent-primary" checked={hideClosed} onChange={event=>setHideClosed(event.target.checked)} />{t('hideClosed')}</label>
  <div role="group" aria-label={t('view')} className="flex items-center gap-2"><Button size="sm" variant={view==='grid'?'activitySelected':'activity'} aria-pressed={view==='grid'} onClick={()=>setView('grid')}>{t('grid')}</Button><Button size="sm" variant={view==='list'?'activitySelected':'activity'} aria-pressed={view==='list'} onClick={()=>setView('list')}>{t('list')}</Button></div>
 </div>
 {Object.entries(active).filter(([,value])=>Array.isArray(value)?value.length>0:Boolean(value)).length>0&&<p className="text-sm text-text-muted">{t('active',{list:Object.entries(active).filter(([,value])=>Array.isArray(value)?value.length>0:Boolean(value)).map(([key,value])=>`${t(`filterKey.${key as keyof DiscoveryFilters}`)}: ${Array.isArray(value)?value.join(', '):value}`).join(" · ")})}</p>}
 <p aria-live="polite" role="status" className="text-sm text-text-muted">{tm(message)||t(hasMore?'countMore':'count',{count:String(visibleItems.length)})}</p>
 {conflict&&<Alert variant="warning" title={t('conflict')}><p>{tm(conflict.problem.message)}</p>{conflict.problem.details.length>0&&<ul className="mt-2 list-disc pl-5">{conflict.problem.details.map((detail,index)=><li key={`${index}-${detail}`}>{detail}</li>)}</ul>}<div className="mt-3 flex flex-wrap gap-2"><Button size="sm" variant="activity" isLoading={busyId===conflict.item.id} onClick={()=>void submitRegistration(conflict,true)}>{t('anyway')}</Button><Button size="sm" variant="activity" onClick={()=>setConflict(null)}>{t('dont')}</Button></div></Alert>}
 {status==='loading'&&<div aria-busy="true" className="grid gap-5 md:grid-cols-2 xl:grid-cols-3"><ProgressSignal />{[0,1,2].map(n=><Skeleton key={n} className="h-64 rounded-card" />)}</div>}
 {status==='error'&&<ErrorState title={t('loadFailed').replace(/\.$/,'')} description={message} onRetry={()=>{setStatus('loading');setRevision(n=>n+1);}} />}
 {status==='ready'&&visibleItems.length===0&&<EmptyState title={t('noMatch')} description={hideClosed&&items.length>0?t('allClosed'):t('tryOther')} action={<Button variant="activity" onClick={()=>{setHideClosed(false);reset();}}>{t('clearFilters')}</Button>} />}
 {status==='ready'&&visibleItems.length>0&&<ul aria-label={t('activities')} data-view={view} className={view==='grid'?"stagger grid gap-5 md:grid-cols-2 xl:grid-cols-3":"stagger flex flex-col gap-5"}>{visibleItems.map(item=><li key={item.id}><SurfaceCard className={`lift flex h-full min-w-0 flex-col gap-5 p-5 sm:p-6 ${view==='list'?'lg:flex-row lg:items-start lg:justify-between lg:gap-10':''}`}>
 <div className="min-w-0 flex-1 space-y-4">
 <div className="flex flex-wrap items-start justify-between gap-3"><h2 className="min-w-0 break-words text-lg font-bold leading-snug tracking-tight text-heading"><Link href={`${root}/${encodeURIComponent(item.id)}`} className="hover:text-primary focus-visible:outline-2">{item.title}</Link></h2><div className="flex shrink-0 items-center gap-1"><Badge withDot tone={item.myRegistration ? item.myRegistration.status==='confirmed'?'success':item.myRegistration.status==='waitlisted'?'warning':'info' : item.registrationState==='open'?'success':item.registrationState==='full'?'warning':item.registrationState==='upcoming'?'info':'neutral'}>{tm(badgeText(item.myRegistration?.status??item.registrationState))}</Badge></div></div>
 <p className="text-sm leading-6 text-text-muted">{item.organization} · {formatQuarterName(item.semester.name)}</p>
 <dl className={`grid gap-x-5 gap-y-3 text-sm ${view==='list'?'sm:grid-cols-3':''}`}><div><dt className="text-xs font-medium text-text-muted">{t('schedule')}</dt><dd className="mt-1 font-semibold leading-6 text-heading">{tm(format(item.startsAt,locale))}</dd></div><div><dt className="text-xs font-medium text-text-muted">{t('location')}</dt><dd className="mt-1 font-semibold leading-6 text-heading">{item.location??t('toBeAnnounced')}</dd></div><div><dt className="text-xs font-medium text-text-muted">{t('places')}</dt><dd className="mt-1 font-semibold leading-6 text-heading">{item.capacity===null?t('unlimited'):t('placesValue',{confirmed:String(item.confirmedCount),capacity:String(item.capacity),available:String(item.availableSeats)})}</dd></div></dl>
 </div>
 <div className={`mt-auto min-w-0 space-y-4 ${view==='list'?'lg:mt-0 lg:w-64 lg:shrink-0':''}`}><div className={view==='list'?"grid gap-2":"grid gap-2 sm:grid-cols-2"}>{isStudent&&<><Button size="sm" variant={item.myRegistration?'activitySelected':'activity'} className="w-full" onClick={()=>void openRegister(item)} isLoading={busyId===item.id} disabled={Boolean(item.myRegistration)||!['open','full'].includes(item.registrationState)}>{item.myRegistration?item.myRegistration.status==='waitlisted'?t('waitlisted'):item.myRegistration.status==='pending_approval'?t('pendingApproval'):t('registered'):item.registrationState==='full'?t('joinWaitlist'):t('register')}</Button><Button size="sm" className="w-full" variant={item.isFollowed?'activitySelected':'activity'} aria-pressed={Boolean(item.isFollowed)} onClick={()=>void follow(item)} disabled={item.registrationState==='closed'&&!item.isFollowed}>{item.isFollowed?t('following'):t('follow')}</Button></>}</div><Link href={`${root}/${encodeURIComponent(item.id)}`} className="inline-block text-sm font-semibold leading-6 text-primary underline underline-offset-2">{t('viewMore')}<span className="sr-only"> {t('about',{title:item.title})}</span></Link><div className="flex flex-wrap gap-2 border-t border-divider pt-3"><Tag>{properCase(item.category)}</Tag>{item.activityStatus!=='published'&&<Tag>{tm(badgeText(item.activityStatus))}</Tag>}{item.score&&<Tag>{properCase(item.score.criterion)}</Tag>}</div></div>
 </SurfaceCard></li>)}</ul>}
 {status==='ready'&&hasMore&&<div className="flex justify-center"><Button variant="activity" onClick={()=>void loadMore()} isLoading={loadingMore} disabled={loadingMore}>{t('loadMore')}</Button></div>}
 <ConfirmDialog open={pending!==null} title={pending?.item.registrationState==='full'?t('joinQuestion'):t('confirmTitle')} confirmLabel={pending?.item.registrationState==='full'?t('join'):t('register')} confirmDisabled={Boolean(pending?.detail.hasSelectableSessions&&sessionIds.length===0)} cancelLabel={t('keep')} confirmVariant="activity" cancelVariant="activity" onConfirm={()=>void register()} onCancel={()=>setPending(null)}><div className="space-y-3"><p>{pending?.item.title}</p>{pending?.detail.hasSelectableSessions&&<fieldset className="space-y-2"><legend className="font-semibold">{t('chooseSessions')}</legend>{pending.detail.sessions.map(session=><label key={session.id} className="flex gap-2 text-sm"><input type="checkbox" checked={sessionIds.includes(session.id)} disabled={session.isFull} onChange={()=>setSessionIds(current=>current.includes(session.id)?current.filter(id=>id!==session.id):[...current,session.id])} />{tm(format(session.startsAt.toISOString(),locale))} · {session.location}</label>)}</fieldset>}</div></ConfirmDialog>
 </div>;
}
