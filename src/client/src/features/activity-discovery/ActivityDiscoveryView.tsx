'use client';
import Link from 'next/link';
import { useEffect,useState,type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { Select } from '@/components/ui/Select';
import { SurfaceCard } from '@/components/ui/SurfaceCard';
import { Tag } from '@/components/ui/Tag';
import { useAuth } from '@/hooks/useAuth';
import { isApiError } from '@/libs/api-client';
import { listActivities,setActivityFollow } from './service';
import type { DiscoveryFilters,DiscoverySummary } from './types';
const format=(value:string|null)=>value ? new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(value)) : 'To be announced';
const input='h-11 w-full rounded-lg border border-border bg-white px-3 text-sm text-text';
const filtersEmpty:DiscoveryFilters={};
export function ActivityDiscoveryView(){
 const {user}=useAuth(); const isStudent=user?.role==='student'; const root=isStudent?'/student':'/manager';
 const [draft,setDraft]=useState<DiscoveryFilters>({}); const [active,setActive]=useState<DiscoveryFilters>({});
 const [items,setItems]=useState<DiscoverySummary[]>([]); const [status,setStatus]=useState<'loading'|'ready'|'error'>('loading');
 const [fieldErrors,setFieldErrors]=useState<Record<string,string>>({}); const [message,setMessage]=useState(''); const [revision,setRevision]=useState(0);
 useEffect(()=>{const controller=new AbortController();
   void listActivities(active,controller.signal).then(data=>{if(controller.signal.aborted)return;setItems(data);setFieldErrors({});setStatus('ready');}).catch(error=>{if(controller.signal.aborted)return;if(isApiError(error)&&error.status===400){setFieldErrors(error.fieldErrors);setStatus('ready');}else{setStatus('error');setMessage(isApiError(error)&&error.status===401?'Your session has expired. Please sign in again.':'Activities could not be loaded.');}});
   return()=>controller.abort();
 },[active,revision]);
 const change=(key:keyof DiscoveryFilters,value:string)=>setDraft(current=>({...current,[key]:value||undefined}));
 const submit=(event:FormEvent)=>{event.preventDefault();setStatus('loading');setActive({...draft});};
 const reset=()=>{setDraft({});setActive({...filtersEmpty});setFieldErrors({});setStatus('loading');setRevision(n=>n+1);};
 async function follow(item:DiscoverySummary){try{await setActivityFollow(item.id,!item.isFollowed);setItems(current=>current.map(row=>row.id===item.id?{...row,isFollowed:!row.isFollowed}:row));setMessage(item.isFollowed?'Removed from followed activities.':'Activity followed.');}catch(error){setMessage(isApiError(error)&&error.status===401?'Your session has expired. Please sign in again.':isApiError(error)&&error.status===409?'This activity can no longer be followed.':'Could not update your followed activities.');}}
 return <div className="space-y-6">
 <form onSubmit={submit} className="grid gap-4 rounded-card border border-border bg-surface p-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Activity filters">
 <FormField label="Search title or organizer" hideRequirementBadge><input className={input} value={draft.q??''} onChange={e=>change('q',e.target.value)} /></FormField>
 <FormField label="Faculty ID" hideRequirementBadge error={fieldErrors.facultyId}><input className={input} value={draft.facultyId??''} onChange={e=>change('facultyId',e.target.value)} /></FormField>
 <FormField label="Session date" hideRequirementBadge error={fieldErrors.date}><input type="date" className={input} value={draft.date??''} onChange={e=>change('date',e.target.value)} /></FormField>
 <FormField label="Location" hideRequirementBadge><input className={input} value={draft.location??''} onChange={e=>change('location',e.target.value)} /></FormField>
 <FormField label="Topic" hideRequirementBadge><Select value={draft.topic??''} onChange={e=>change('topic',e.target.value)} placeholder="All topics" options={[{value:'a',label:'A'},{value:'b',label:'B'},{value:'neither',label:'Neither'}]} /></FormField>
 <FormField label="Score criterion ID" hideRequirementBadge error={fieldErrors.scoreCriterionId}><input className={input} value={draft.scoreCriterionId??''} onChange={e=>change('scoreCriterionId',e.target.value)} /></FormField>
 <FormField label="Registration status" hideRequirementBadge><Select value={draft.registrationStatus??''} onChange={e=>change('registrationStatus',e.target.value)} placeholder="All statuses" options={['upcoming','open','full','closed'].map(value=>({value,label:value[0]!.toUpperCase()+value.slice(1)}))} /></FormField>
 <div className="flex items-end gap-2"><Button type="submit" size="sm">Apply filters</Button><Button type="button" size="sm" variant="white" onClick={reset}>Clear</Button></div>
 </form>
 {Object.entries(active).filter(([,value])=>Boolean(value)).length>0&&<p className="text-sm text-text-muted">Active filters: {Object.entries(active).filter(([,value])=>Boolean(value)).map(([key,value])=>`${key}: ${value}`).join(" · ")}</p>}
 <p aria-live="polite" role="status" className="text-sm text-text-muted">{message||`${items.length} activities`}</p>
 {status==='loading'&&<div aria-busy="true" className="h-48 animate-pulse rounded-card bg-surface-muted" />}
 {status==='error'&&<ErrorState title="Activities could not be loaded" description={message} onRetry={()=>{setStatus('loading');setRevision(n=>n+1);}} />}
 {status==='ready'&&items.length===0&&<EmptyState title="No activities match" description="Try other filters or clear them." action={<Button variant="secondary" onClick={reset}>Clear filters</Button>} />}
 {status==='ready'&&items.length>0&&<ul aria-label="Activities" className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{items.map(item=><li key={item.id}><SurfaceCard className="flex h-full flex-col gap-4 p-5">
 <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex flex-wrap gap-2"><Tag>{item.category}</Tag><Tag><span className="sr-only">Activity status: </span><span className="capitalize">{item.activityStatus}</span></Tag></div><span className="text-xs font-semibold capitalize text-primary">Registration: {item.registrationState}</span></div>
 <div><h2 className="text-lg font-bold text-text"><Link href={`${root}/activities/${encodeURIComponent(item.id)}`} className="hover:text-primary focus-visible:outline-2">{item.title}</Link></h2><p className="mt-1 text-sm text-text-muted">{item.organization} · {item.semester.name}</p></div>
 <dl className="space-y-1 text-sm text-text-muted"><div><dt>Schedule</dt><dd>{format(item.startsAt)}</dd></div><div><dt>Location</dt><dd>{item.location??'To be announced'}</dd></div><div><dt>Places</dt><dd>{item.capacity===null?'Unlimited':`${item.confirmedCount}/${item.capacity} · ${item.availableSeats} available`}</dd></div><div><dt>Registration closes</dt><dd>{format(item.registrationClosesAt)}</dd></div>{item.score&&<div><dt>Score</dt><dd>{item.score.basePoints} · {item.score.criterion}</dd></div>}</dl>
 <div className="mt-auto flex flex-wrap gap-2 border-t border-border pt-3"><Button href={`${root}/activities/${encodeURIComponent(item.id)}`} size="sm" variant="secondary">View activity<span className="sr-only">: {item.title}</span></Button>{isStudent&&<Button size="sm" variant={item.isFollowed?'secondary':'white'} aria-pressed={Boolean(item.isFollowed)} onClick={()=>void follow(item)} disabled={item.registrationState==='closed'&&!item.isFollowed}>{item.isFollowed?'Following':item.registrationState==='closed'?'Closed':'Follow'}</Button>}</div>
 </SurfaceCard></li>)}</ul>}
 </div>;
}
