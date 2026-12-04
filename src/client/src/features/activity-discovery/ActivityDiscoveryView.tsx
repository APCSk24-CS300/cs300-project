'use client';
import Link from 'next/link';
import { useEffect,useState,type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Alert } from '@/components/ui/Alert';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { Select } from '@/components/ui/Select';
import { SurfaceCard } from '@/components/ui/SurfaceCard';
import { Skeleton } from '@/components/ui/Skeleton';
import { ProgressSignal } from '@/components/ui/progress/ProgressSignal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Tag } from '@/components/ui/Tag';
import { registrationService } from '@/features/registrations/services/registration.service';
import { toRegistrationProblem } from '@/features/registrations/mappers/registration.mapper';
import type { ActivityRegistrationDetail, RegistrationProblem } from '@/features/registrations/types/registration';
import { useAuth } from '@/hooks/useAuth';
import { isApiError } from '@/libs/api-client';
import { formatQuarterName } from '@/libs/semester';
import { listActivities,setActivityFollow } from './service';
import type { DiscoveryFilters,DiscoverySummary } from './types';
const format=(value:string|null)=>value ? new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(value)) : 'To be announced';
const input='h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm text-text';
const filtersEmpty:DiscoveryFilters={};
const properCase=(value:string)=>value.toLocaleLowerCase().replace(/(^|\s)\p{L}/gu,letter=>letter.toLocaleUpperCase());
export function ActivityDiscoveryView(){
 const {user}=useAuth(); const isStudent=user?.role==='student'; const root=isStudent?'/student':'/manager';
 const [draft,setDraft]=useState<DiscoveryFilters>({}); const [active,setActive]=useState<DiscoveryFilters>({});
 const [items,setItems]=useState<DiscoverySummary[]>([]); const [status,setStatus]=useState<'loading'|'ready'|'error'>('loading');
 const [fieldErrors,setFieldErrors]=useState<Record<string,string>>({}); const [message,setMessage]=useState(''); const [revision,setRevision]=useState(0);
 const [pending,setPending]=useState<{item:DiscoverySummary;detail:ActivityRegistrationDetail}|null>(null); const [busyId,setBusyId]=useState<string|null>(null);
 const [sessionIds,setSessionIds]=useState<string[]>([]);
 const [conflict,setConflict]=useState<{item:DiscoverySummary;detail:ActivityRegistrationDetail;sessionIds:string[];problem:RegistrationProblem}|null>(null);
 const [criteria,setCriteria]=useState<{value:string;label:string}[]>([]);
 const [view,setView]=useState<'grid'|'list'>('grid');
 const [hideClosed,setHideClosed]=useState(false);
 useEffect(()=>{const controller=new AbortController();
   void listActivities(active,controller.signal).then(data=>{if(controller.signal.aborted)return;setItems(data);setCriteria(current=>Array.from(new Map([...current,...data.filter(item=>item.score).map(item=>({value:item.score!.criterionId,label:item.score!.criterion}))].map(option=>[option.value,option])).values()));setFieldErrors({});setStatus('ready');}).catch(error=>{if(controller.signal.aborted)return;if(isApiError(error)&&error.status===400){setFieldErrors(error.fieldErrors);setStatus('ready');}else{setStatus('error');setMessage(isApiError(error)&&error.status===401?'Your session has expired. Please sign in again.':'Activities could not be loaded.');}});
   return()=>controller.abort();
 },[active,revision]);
 const change=(key:keyof DiscoveryFilters,value:string)=>setDraft(current=>({...current,[key]:value||undefined}));
 const submit=(event:FormEvent)=>{event.preventDefault();setStatus('loading');setActive({...draft});};
 const reset=()=>{setDraft({});setActive({...filtersEmpty});setFieldErrors({});setStatus('loading');setRevision(n=>n+1);};
 async function follow(item:DiscoverySummary){try{await setActivityFollow(item.id,!item.isFollowed);setItems(current=>current.map(row=>row.id===item.id?{...row,isFollowed:!row.isFollowed}:row));setMessage(item.isFollowed?'Removed from followed activities.':'Activity followed.');}catch(error){setMessage(isApiError(error)&&error.status===401?'Your session has expired. Please sign in again.':isApiError(error)&&error.status===409?'This activity can no longer be followed.':'Could not update your followed activities.');}}
 async function openRegister(item:DiscoverySummary){setConflict(null);setBusyId(item.id);try{const detail=await registrationService.getActivity(item.id);setSessionIds([]);setPending({item,detail});}catch(error){setMessage(isApiError(error)?error.message:'Could not load registration options.');}finally{setBusyId(null);}}
 async function submitRegistration(target:{item:DiscoverySummary;detail:ActivityRegistrationDetail;sessionIds:string[]},acknowledgeConflicts=false){
  const {item,detail,sessionIds:selectedSessionIds}=target;
  setPending(null);setConflict(null);setBusyId(item.id);setMessage('');
  try{const result=await registrationService.register(item.id,{sessionIds:detail.hasSelectableSessions?selectedSessionIds:undefined,joinWaitlist:item.registrationState==='full',acknowledgeConflicts});setItems(current=>current.map(row=>row.id===item.id?{...row,myRegistration:{id:result.registration.id,status:result.registration.status,queuePosition:result.registration.queuePosition}}:row));setMessage(`Registration ${result.registration.status.replaceAll('_',' ')} for ${item.title}.`);}
  catch(error){const problem=toRegistrationProblem(error);if(problem.code==='SCHEDULE_CONFLICT'&&!acknowledgeConflicts)setConflict({...target,problem});else setMessage(problem.message||'Could not register for this activity. Please try again.');}
  finally{setBusyId(null);}
 }
 function register(){if(pending)void submitRegistration({...pending,sessionIds:[...sessionIds]});}
 const visibleItems=hideClosed?items.filter(item=>item.registrationState!=='closed'):items;
 return <div className="space-y-7">
 <form onSubmit={submit} className="flex flex-col gap-4 rounded-card border border-divider bg-surface p-5 shadow-xs sm:p-6" aria-label="Activity filters">
 <div className="flex flex-col gap-3 sm:flex-row sm:items-end"><div className="min-w-0 flex-1"><FormField label="Search title or organizer" hideRequirementBadge><input className={input} value={draft.q??''} onChange={e=>change('q',e.target.value)} /></FormField></div><div className="flex flex-wrap gap-2"><Button type="submit" size="sm" variant="activity">Apply filters</Button><Button type="button" size="sm" variant="activity" onClick={reset}>Clear</Button></div></div>
 <details className="border-t border-divider pt-2"><summary className="cursor-pointer text-sm font-semibold text-primary">More filters</summary><div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
 <FormField label="Faculty ID" hideRequirementBadge error={fieldErrors.facultyId}><input className={input} value={draft.facultyId??''} onChange={e=>change('facultyId',e.target.value)} /></FormField>
 <FormField label="Session date" hideRequirementBadge error={fieldErrors.date}><input type="date" className={input} value={draft.date??''} onChange={e=>change('date',e.target.value)} /></FormField>
 <FormField label="Location" hideRequirementBadge><input className={input} value={draft.location??''} onChange={e=>change('location',e.target.value)} /></FormField>
 <FormField label="Topic" hideRequirementBadge><Select value={draft.topic??''} onChange={e=>change('topic',e.target.value)} placeholder="All topics" options={[{value:'a',label:'A'},{value:'b',label:'B'},{value:'neither',label:'Neither'}]} /></FormField>
 <FormField label="Score criterion" hideRequirementBadge error={fieldErrors.scoreCriterionId}><Select value={draft.scoreCriterionId??''} onChange={e=>change('scoreCriterionId',e.target.value)} placeholder="All criteria" options={criteria} /></FormField>
 <FormField label="Registration status" hideRequirementBadge><Select value={draft.registrationStatus??''} onChange={e=>change('registrationStatus',e.target.value)} placeholder="All statuses" options={['upcoming','open','full','closed'].map(value=>({value,label:value[0]!.toUpperCase()+value.slice(1)}))} /></FormField>
 </div></details>
 </form>
 <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
  <label className="inline-flex cursor-pointer items-center gap-3 text-sm font-medium leading-6 text-heading"><input type="checkbox" className="size-4 accent-primary" checked={hideClosed} onChange={event=>setHideClosed(event.target.checked)} />Hide closed registrations</label>
  <div role="group" aria-label="Activity view" className="flex items-center gap-2"><Button size="sm" variant={view==='grid'?'activitySelected':'activity'} aria-pressed={view==='grid'} onClick={()=>setView('grid')}>Grid view</Button><Button size="sm" variant={view==='list'?'activitySelected':'activity'} aria-pressed={view==='list'} onClick={()=>setView('list')}>List view</Button></div>
 </div>
 {Object.entries(active).filter(([,value])=>Boolean(value)).length>0&&<p className="text-sm text-text-muted">Active filters: {Object.entries(active).filter(([,value])=>Boolean(value)).map(([key,value])=>`${key}: ${value}`).join(" · ")}</p>}
 <p aria-live="polite" role="status" className="text-sm text-text-muted">{message||`${visibleItems.length} activities`}</p>
 {conflict&&<Alert variant="warning" title="Schedule conflict"><p>{conflict.problem.message}</p>{conflict.problem.details.length>0&&<ul className="mt-2 list-disc pl-5">{conflict.problem.details.map((detail,index)=><li key={`${index}-${detail}`}>{detail}</li>)}</ul>}<div className="mt-3 flex flex-wrap gap-2"><Button size="sm" variant="activity" isLoading={busyId===conflict.item.id} onClick={()=>void submitRegistration(conflict,true)}>Register anyway</Button><Button size="sm" variant="activity" onClick={()=>setConflict(null)}>Don&apos;t register</Button></div></Alert>}
 {status==='loading'&&<div aria-busy="true" className="grid gap-5 md:grid-cols-2 xl:grid-cols-3"><ProgressSignal />{[0,1,2].map(n=><Skeleton key={n} className="h-64 rounded-card" />)}</div>}
 {status==='error'&&<ErrorState title="Activities could not be loaded" description={message} onRetry={()=>{setStatus('loading');setRevision(n=>n+1);}} />}
 {status==='ready'&&visibleItems.length===0&&<EmptyState title="No activities match" description={hideClosed&&items.length>0?'All matching activities have closed registration. Uncheck Hide closed registrations to see them.':'Try other filters or clear them.'} action={<Button variant="activity" onClick={()=>{setHideClosed(false);reset();}}>Clear filters</Button>} />}
 {status==='ready'&&visibleItems.length>0&&<ul aria-label="Activities" data-view={view} className={view==='grid'?"stagger grid gap-5 md:grid-cols-2 xl:grid-cols-3":"stagger flex flex-col gap-5"}>{visibleItems.map(item=><li key={item.id}><SurfaceCard className={`lift flex h-full min-w-0 flex-col gap-5 p-5 sm:p-6 ${view==='list'?'lg:flex-row lg:items-start lg:justify-between lg:gap-10':''}`}>
 <div className="min-w-0 flex-1 space-y-4">
 <div className="flex flex-wrap items-start justify-between gap-3"><h2 className="min-w-0 break-words text-lg font-bold leading-snug tracking-tight text-heading"><Link href={`${root}/activities/${encodeURIComponent(item.id)}`} className="hover:text-primary focus-visible:outline-2">{item.title}</Link></h2><Badge withDot tone={item.myRegistration ? item.myRegistration.status==='confirmed'?'success':item.myRegistration.status==='waitlisted'?'warning':'info' : item.registrationState==='open'?'success':item.registrationState==='full'?'warning':item.registrationState==='upcoming'?'info':'neutral'}>{properCase(item.myRegistration?.status.replaceAll('_',' ')??item.registrationState)}</Badge></div>
 <p className="text-sm leading-6 text-text-muted">{item.organization} · {formatQuarterName(item.semester.name)}</p>
 <dl className={`grid gap-x-5 gap-y-3 text-sm ${view==='list'?'sm:grid-cols-3':''}`}><div><dt className="text-xs font-medium text-text-muted">Schedule</dt><dd className="mt-1 font-semibold leading-6 text-heading">{format(item.startsAt)}</dd></div><div><dt className="text-xs font-medium text-text-muted">Location</dt><dd className="mt-1 font-semibold leading-6 text-heading">{item.location??'To be announced'}</dd></div><div><dt className="text-xs font-medium text-text-muted">Places</dt><dd className="mt-1 font-semibold leading-6 text-heading">{item.capacity===null?'Unlimited':`${item.confirmedCount}/${item.capacity} · ${item.availableSeats} available`}</dd></div></dl>
 </div>
 <div className={`mt-auto min-w-0 space-y-4 ${view==='list'?'lg:mt-0 lg:w-64 lg:shrink-0':''}`}><div className={view==='list'?"grid gap-2":"grid gap-2 sm:grid-cols-2"}>{isStudent&&<><Button size="sm" variant={item.myRegistration?'activitySelected':'activity'} className="w-full" onClick={()=>void openRegister(item)} isLoading={busyId===item.id} disabled={Boolean(item.myRegistration)||!['open','full'].includes(item.registrationState)}>{item.myRegistration?item.myRegistration.status==='waitlisted'?'Waitlisted':item.myRegistration.status==='pending_approval'?'Pending approval':'Registered':item.registrationState==='full'?'Join Waitlist':'Register'}</Button><Button size="sm" className="w-full" variant={item.isFollowed?'activitySelected':'activity'} aria-pressed={Boolean(item.isFollowed)} onClick={()=>void follow(item)} disabled={item.registrationState==='closed'&&!item.isFollowed}>{item.isFollowed?'Following':'Follow activity'}</Button></>}</div><Link href={`${root}/activities/${encodeURIComponent(item.id)}`} className="inline-block text-sm font-semibold leading-6 text-primary underline underline-offset-2">View more<span className="sr-only"> about {item.title}</span></Link><div className="flex flex-wrap gap-2 border-t border-divider pt-3"><Tag>{properCase(item.category)}</Tag>{item.activityStatus!=='published'&&<Tag>{properCase(item.activityStatus)}</Tag>}{item.score&&<Tag>{properCase(item.score.criterion)}</Tag>}</div></div>
 </SurfaceCard></li>)}</ul>}
 <ConfirmDialog open={pending!==null} title={pending?.item.registrationState==='full'?'Join waiting list?':'Confirm registration'} confirmLabel={pending?.item.registrationState==='full'?'Join waiting list':'Register'} confirmDisabled={Boolean(pending?.detail.hasSelectableSessions&&sessionIds.length===0)} cancelLabel="Keep browsing" confirmVariant="activity" cancelVariant="activity" onConfirm={()=>void register()} onCancel={()=>setPending(null)}><div className="space-y-3"><p>{pending?.item.title}</p>{pending?.detail.hasSelectableSessions&&<fieldset className="space-y-2"><legend className="font-semibold">Choose sessions</legend>{pending.detail.sessions.map(session=><label key={session.id} className="flex gap-2 text-sm"><input type="checkbox" checked={sessionIds.includes(session.id)} disabled={session.isFull} onChange={()=>setSessionIds(current=>current.includes(session.id)?current.filter(id=>id!==session.id):[...current,session.id])} />{format(session.startsAt.toISOString())} · {session.location}</label>)}</fieldset>}</div></ConfirmDialog>
 </div>;
}
