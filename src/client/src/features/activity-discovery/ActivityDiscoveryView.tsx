'use client';
import Link from 'next/link';
import { useEffect,useState,type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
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
import type { ActivityRegistrationDetail } from '@/features/registrations/types/registration';
import { useAuth } from '@/hooks/useAuth';
import { isApiError } from '@/libs/api-client';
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
 const [criteria,setCriteria]=useState<{value:string;label:string}[]>([]);
 useEffect(()=>{const controller=new AbortController();
   void listActivities(active,controller.signal).then(data=>{if(controller.signal.aborted)return;setItems(data);setCriteria(current=>Array.from(new Map([...current,...data.filter(item=>item.score).map(item=>({value:item.score!.criterionId,label:item.score!.criterion}))].map(option=>[option.value,option])).values()));setFieldErrors({});setStatus('ready');}).catch(error=>{if(controller.signal.aborted)return;if(isApiError(error)&&error.status===400){setFieldErrors(error.fieldErrors);setStatus('ready');}else{setStatus('error');setMessage(isApiError(error)&&error.status===401?'Your session has expired. Please sign in again.':'Activities could not be loaded.');}});
   return()=>controller.abort();
 },[active,revision]);
 const change=(key:keyof DiscoveryFilters,value:string)=>setDraft(current=>({...current,[key]:value||undefined}));
 const submit=(event:FormEvent)=>{event.preventDefault();setStatus('loading');setActive({...draft});};
 const reset=()=>{setDraft({});setActive({...filtersEmpty});setFieldErrors({});setStatus('loading');setRevision(n=>n+1);};
 async function follow(item:DiscoverySummary){try{await setActivityFollow(item.id,!item.isFollowed);setItems(current=>current.map(row=>row.id===item.id?{...row,isFollowed:!row.isFollowed}:row));setMessage(item.isFollowed?'Removed from followed activities.':'Activity followed.');}catch(error){setMessage(isApiError(error)&&error.status===401?'Your session has expired. Please sign in again.':isApiError(error)&&error.status===409?'This activity can no longer be followed.':'Could not update your followed activities.');}}
 async function openRegister(item:DiscoverySummary){setBusyId(item.id);try{const detail=await registrationService.getActivity(item.id);setSessionIds([]);setPending({item,detail});}catch(error){setMessage(isApiError(error)?error.message:'Could not load registration options.');}finally{setBusyId(null);}}
 async function register(){if(!pending)return;const {item,detail}=pending;setPending(null);setBusyId(item.id);try{const result=await registrationService.register(item.id,{sessionIds:detail.hasSelectableSessions?sessionIds:undefined,joinWaitlist:item.registrationState==='full'});setItems(current=>current.map(row=>row.id===item.id?{...row,myRegistration:{id:result.registration.id,status:result.registration.status,queuePosition:result.registration.queuePosition}}:row));setMessage(`Registration ${result.registration.status.replaceAll('_',' ')} for ${item.title}.`);}catch(error){setMessage(isApiError(error)?error.message:'Could not register for this activity. Please try again.');}finally{setBusyId(null);}}
 return <div className="space-y-6">
 <form onSubmit={submit} className="flex flex-col gap-3 rounded-card border border-divider bg-surface p-4 shadow-xs" aria-label="Activity filters">
 <div className="flex flex-col gap-3 sm:flex-row sm:items-end"><div className="min-w-0 flex-1"><FormField label="Search title or organizer" hideRequirementBadge><input className={input} value={draft.q??''} onChange={e=>change('q',e.target.value)} /></FormField></div><div className="flex gap-2"><Button type="submit" size="sm">Apply filters</Button><Button type="button" size="sm" variant="white" onClick={reset}>Clear</Button></div></div>
 <details className="border-t border-divider pt-2"><summary className="cursor-pointer text-sm font-semibold text-primary">More filters</summary><div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
 <FormField label="Faculty ID" hideRequirementBadge error={fieldErrors.facultyId}><input className={input} value={draft.facultyId??''} onChange={e=>change('facultyId',e.target.value)} /></FormField>
 <FormField label="Session date" hideRequirementBadge error={fieldErrors.date}><input type="date" className={input} value={draft.date??''} onChange={e=>change('date',e.target.value)} /></FormField>
 <FormField label="Location" hideRequirementBadge><input className={input} value={draft.location??''} onChange={e=>change('location',e.target.value)} /></FormField>
 <FormField label="Topic" hideRequirementBadge><Select value={draft.topic??''} onChange={e=>change('topic',e.target.value)} placeholder="All topics" options={[{value:'a',label:'A'},{value:'b',label:'B'},{value:'neither',label:'Neither'}]} /></FormField>
 <FormField label="Score criterion" hideRequirementBadge error={fieldErrors.scoreCriterionId}><Select value={draft.scoreCriterionId??''} onChange={e=>change('scoreCriterionId',e.target.value)} placeholder="All criteria" options={criteria} /></FormField>
 <FormField label="Registration status" hideRequirementBadge><Select value={draft.registrationStatus??''} onChange={e=>change('registrationStatus',e.target.value)} placeholder="All statuses" options={['upcoming','open','full','closed'].map(value=>({value,label:value[0]!.toUpperCase()+value.slice(1)}))} /></FormField>
 </div></details>
 </form>
 {Object.entries(active).filter(([,value])=>Boolean(value)).length>0&&<p className="text-sm text-text-muted">Active filters: {Object.entries(active).filter(([,value])=>Boolean(value)).map(([key,value])=>`${key}: ${value}`).join(" · ")}</p>}
 <p aria-live="polite" role="status" className="text-sm text-text-muted">{message||`${items.length} activities`}</p>
 {status==='loading'&&<div aria-busy="true" className="grid gap-4 md:grid-cols-2 xl:grid-cols-3"><ProgressSignal />{[0,1,2].map(n=><Skeleton key={n} className="h-64 rounded-card" />)}</div>}
 {status==='error'&&<ErrorState title="Activities could not be loaded" description={message} onRetry={()=>{setStatus('loading');setRevision(n=>n+1);}} />}
 {status==='ready'&&items.length===0&&<EmptyState title="No activities match" description="Try other filters or clear them." action={<Button variant="secondary" onClick={reset}>Clear filters</Button>} />}
 {status==='ready'&&items.length>0&&<ul aria-label="Activities" className="stagger grid gap-4 md:grid-cols-2 xl:grid-cols-3">{items.map(item=><li key={item.id}><SurfaceCard className="lift flex h-full min-w-0 flex-col gap-4 p-5">
 <div className="flex items-start justify-between gap-3"><h2 className="min-w-0 break-words text-lg font-bold leading-snug text-heading"><Link href={`${root}/activities/${encodeURIComponent(item.id)}`} className="hover:text-primary focus-visible:outline-2">{item.title}</Link></h2><Badge withDot tone={item.myRegistration ? item.myRegistration.status==='confirmed'?'success':item.myRegistration.status==='waitlisted'?'warning':'info' : item.registrationState==='open'?'success':item.registrationState==='full'?'warning':item.registrationState==='upcoming'?'info':'neutral'}>{properCase(item.myRegistration?.status.replaceAll('_',' ')??item.registrationState)}</Badge></div>
 <p className="text-sm text-text-muted">{item.organization} · {item.semester.name.replace(/^12026$/, '12/2026')}</p>
 <dl className="space-y-2 text-sm"><div><dt className="text-xs text-text-muted">Schedule</dt><dd className="font-semibold text-heading">{format(item.startsAt)}</dd></div><div><dt className="text-xs text-text-muted">Location</dt><dd className="font-semibold text-heading">{item.location??'To be announced'}</dd></div><div><dt className="text-xs text-text-muted">Places</dt><dd className="font-semibold text-heading">{item.capacity===null?'Unlimited':`${item.confirmedCount}/${item.capacity} · ${item.availableSeats} available`}</dd></div></dl>
 <div className="mt-auto space-y-3"><div className="grid grid-cols-2 gap-2">{isStudent&&<><Button size="sm" className="w-full" onClick={()=>void openRegister(item)} isLoading={busyId===item.id} disabled={Boolean(item.myRegistration)||!['open','full'].includes(item.registrationState)}>{item.myRegistration?'Registered':item.registrationState==='full'?'Join Waitlist':'Register'}</Button><Button size="sm" className="w-full" variant={item.isFollowed?'secondary':'white'} aria-pressed={Boolean(item.isFollowed)} onClick={()=>void follow(item)} disabled={item.registrationState==='closed'&&!item.isFollowed}>{item.isFollowed?'Following':'Follow activity'}</Button></>}</div><Link href={`${root}/activities/${encodeURIComponent(item.id)}`} className="inline-block text-sm font-semibold text-primary underline underline-offset-2">View more<span className="sr-only"> about {item.title}</span></Link><div className="flex flex-wrap gap-2 border-t border-border pt-3"><Tag>{properCase(item.category)}</Tag><Tag>{properCase(item.activityStatus)}</Tag>{item.score&&<Tag>{properCase(item.score.criterion)}</Tag>}</div></div>
 </SurfaceCard></li>)}</ul>}
 <ConfirmDialog open={pending!==null} title={pending?.item.registrationState==='full'?'Join waiting list?':'Confirm registration'} confirmLabel={pending?.item.registrationState==='full'?'Join waiting list':'Register'} confirmDisabled={Boolean(pending?.detail.hasSelectableSessions&&sessionIds.length===0)} cancelLabel="Keep browsing" onConfirm={()=>void register()} onCancel={()=>setPending(null)}><div className="space-y-3"><p>{pending?.item.title}</p>{pending?.detail.hasSelectableSessions&&<fieldset className="space-y-2"><legend className="font-semibold">Choose sessions</legend>{pending.detail.sessions.map(session=><label key={session.id} className="flex gap-2 text-sm"><input type="checkbox" checked={sessionIds.includes(session.id)} disabled={session.isFull} onChange={()=>setSessionIds(current=>current.includes(session.id)?current.filter(id=>id!==session.id):[...current,session.id])} />{format(session.startsAt.toISOString())} · {session.location}</label>)}</fieldset>}</div></ConfirmDialog>
 </div>;
}
