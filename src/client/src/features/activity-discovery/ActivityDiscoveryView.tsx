'use client';
import { referenceDataService } from '@/features/reference-data/services/reference-data.service';
import { INTL_TAG, type Locale } from "@/i18n/config";
import { usePathname,useRouter,useSearchParams } from 'next/navigation';
import { useEffect,useId,useMemo,useState } from 'react';
import { Button } from '@/components/ui/Button';
import { ActionToast } from '@/components/ui/ActionToast';
import { Alert } from '@/components/ui/Alert';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { Select } from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/Skeleton';
import { ProgressSignal } from '@/components/ui/progress/ProgressSignal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { registrationService } from '@/features/registrations/services/registration.service';
import { toRegistrationProblem } from '@/features/registrations/mappers/registration.mapper';
import { useLocale, useTranslations } from 'next-intl';
import { msg } from '@/i18n/message';
import { useMessage } from '@/i18n/useMessage';
import type { ActivityRegistrationDetail, RegistrationProblem } from '@/features/registrations/types/registration';
import { useAuth } from '@/hooks/useAuth';
import { isApiError } from '@/libs/api-client';
import { useMediaQuery } from '@/features/calendar/hooks';
import { listActivities,setActivityFollow } from './service';
import { ActivityCard } from './components/ActivityCard';
import { ActivityRow } from './components/ActivityRow';
import { ActiveFiltersSummary } from './components/ActiveFiltersSummary';
import { ActivityToolbar } from './components/ActivityToolbar';
import { CategoryChips } from './components/CategoryChips';
import { ScopeTabs,scopeTabId } from './components/ScopeTabs';
import { FeaturedActivityCard } from './components/FeaturedActivityCard';
import type { CardProps } from './components/parts';
import { compareActivities,isPast,selectFeaturedActivity,toActivityCardModel,type ActivityCardModel } from './lib/card-model';
import { useCategoryLabel } from './lib/category-label';
import { categoriesOf,hasActiveFilters,hasValue,matchesView,scopeCounts,scopesFor,type Scope } from './lib/filters';
import type { DiscoveryFilters,DiscoverySummary } from './types';
const format=(value:string|null,locale:Locale)=>value ? new Intl.DateTimeFormat(INTL_TAG[locale],{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(value)) : msg("discovery.toBeAnnounced");
const input='h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm text-text';
const filtersEmpty:DiscoveryFilters={};
const QUICK=['open','week','following','registered'] as const;
const GRID='grid gap-5 grid-cols-[repeat(auto-fill,minmax(min(18.75rem,100%),1fr))]';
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
 const categoryLabel=useCategoryLabel();
 const locale=useLocale();
 const tm=useMessage();
 const {user}=useAuth(); const isStudent=user?.role==='student'; const root=isStudent?'/student/activities':'/manager/activity-discovery';
 const router=useRouter(); const pathname=usePathname(); const params=useSearchParams();
 // The address carries view, quick filter, category and search, so a view can be shared and survives a reload.
 const [initial]=useState(()=>{const status=params.get('status')??'';const quick:Scope=known(QUICK,status)?status:'';const filters:DiscoveryFilters={...(params.get('q')?{q:params.get('q')!}:{}),...(quick==='open'?{registrationStatus:['open' as const]}:{})};return{quick,filters,category:params.get('category')??'',view:params.get('view')==='list'?'list' as const:'grid' as const};});
 const [draft,setDraft]=useState<DiscoveryFilters>(initial.filters); const [active,setActive]=useState<DiscoveryFilters>(initial.filters);
 const [items,setItems]=useState<DiscoverySummary[]>([]); const [status,setStatus]=useState<'loading'|'ready'|'error'>('loading');
 const [fieldErrors,setFieldErrors]=useState<Record<string,string>>({}); const [message,setMessage]=useState(''); const [revision,setRevision]=useState(0);
 const [pending,setPending]=useState<{item:DiscoverySummary;detail:ActivityRegistrationDetail}|null>(null); const [busyId,setBusyId]=useState<string|null>(null);
 const [sessionIds,setSessionIds]=useState<string[]>([]);
 const [conflict,setConflict]=useState<{item:DiscoverySummary;detail:ActivityRegistrationDetail;sessionIds:string[];problem:RegistrationProblem}|null>(null);
 const [criteria,setCriteria]=useState<{value:string;label:string}[]>([]);
 const [campuses,setCampuses]=useState<{value:string;label:string}[]>([]); const [terms,setTerms]=useState<{value:string;label:string}[]>([]);
 useEffect(()=>{void referenceDataService.lookupLocations().then(rows=>setCampuses(rows.map(c=>({value:c.campusId,label:c.name})))).catch(()=>undefined);if(isStudent)void referenceDataService.myTerms().then(r=>setTerms(r.terms.filter(x=>x.type==='regular').map(x=>({value:x.termId,label:`${x.name} · ${x.academicYearCode}`})))).catch(()=>undefined);},[isStudent]);
 const [view,setView]=useState<'grid'|'list'>(initial.view);
 const [quick,setQuick]=useState<Scope>(initial.quick); const [category,setCategory]=useState(initial.category);
 const [categories,setCategories]=useState<string[]>([]); const [featuredId,setFeaturedId]=useState<string|null>(null); const [filtersOpen,setFiltersOpen]=useState(false);
 const wide=useMediaQuery('(min-width: 640px)',true); const [now]=useState(()=>new Date());
 const [hideClosed,setHideClosed]=useState(false);
 const [page,setPage]=useState(1); const [hasMore,setHasMore]=useState(false); const [loadingMore,setLoadingMore]=useState(false);
 const remember=(rows:DiscoverySummary[])=>setCategories(current=>categoriesOf(current,rows));
 const idBase=useId(); const panelId=`${idBase}-results`;
 useEffect(()=>{const next=new URLSearchParams();if(view==='list')next.set('view','list');if(quick)next.set('status',quick);if(category)next.set('category',category);if(active.q)next.set('q',active.q);const text=next.toString();if(text!==params.toString())router.replace(text?`${pathname}?${text}`:pathname,{scroll:false});},[view,quick,category,active.q,params,pathname,router]);
 useEffect(()=>{const controller=new AbortController();
   void listActivities({...active,category:category||undefined},controller.signal).then(data=>{if(controller.signal.aborted)return;setItems(data.items);setFeaturedId(selectFeaturedActivity(data.items.map(toActivityCardModel),now)?.id??null);setPage(1);setHasMore(data.hasMore);remember(data.items);setCriteria(current=>data.scoreCriteria??Array.from(new Map([...current,...data.items.filter(item=>item.score).map(item=>({value:item.score!.criterionId,label:item.score!.criterion}))].map(option=>[option.value,option])).values()));setFieldErrors({});setStatus('ready');}).catch(error=>{if(controller.signal.aborted)return;if(isApiError(error)&&error.status===400){setFieldErrors(error.fieldErrors);setStatus('ready');}else{setStatus('error');setMessage(isApiError(error)&&error.status===401?msg("discovery.sessionExpired"):msg("discovery.loadFailed"));}});
   return()=>controller.abort();
 },[active,revision,now,category]);
 async function loadMore(){setLoadingMore(true);try{const data=await listActivities({...active,category:category||undefined},undefined,page+1);setItems(current=>[...current,...data.items.filter(row=>!current.some(known=>known.id===row.id))]);setPage(page+1);setHasMore(data.hasMore);remember(data.items);setCriteria(current=>data.scoreCriteria??Array.from(new Map([...current,...data.items.filter(item=>item.score).map(item=>({value:item.score!.criterionId,label:item.score!.criterion}))].map(option=>[option.value,option])).values()));}catch(error){setMessage(isApiError(error)&&error.status===401?msg("discovery.sessionExpired"):msg("discovery.loadMoreFailed"));}finally{setLoadingMore(false);}}
 const change=(key:keyof DiscoveryFilters,value:string)=>setDraft(current=>({...current,[key]:value||undefined}));
 const toggle=(key:'topic'|'scoreCriterionId'|'registrationStatus',value:string)=>setDraft(current=>{
  const list=(current[key] as string[]|undefined)??[];
  const next=list.includes(value)?list.filter(item=>item!==value):[...list,value];
  return {...current,[key]:next.length>0?next:undefined};
 });
 const apply=(next:DiscoveryFilters)=>{setStatus('loading');setActive(next);setRevision(n=>n+1);};
 const submit=()=>{if(quick==='open'&&draft.registrationStatus?.join()!=='open')setQuick('');if(!wide)setFiltersOpen(false);apply({...draft});};
 const reset=()=>{setDraft({});setQuick('');setCategory('');setFieldErrors({});apply({...filtersEmpty});};
 /** "Clear filters": back to All activities, every category, closed ones shown, no search or advanced filter. */
 const clearAll=()=>{setHideClosed(false);reset();};
 // "Open now" is a server filter; the other chips narrow the pages already loaded.
 function chooseQuick(next:Scope){setQuick(next);if(next==='open'||quick==='open'){const registrationStatus=next==='open'?['open' as const]:undefined;setDraft(current=>({...current,registrationStatus}));apply({...active,registrationStatus});}}
 async function follow(item:DiscoverySummary){try{await setActivityFollow(item.id,!item.isFollowed);setItems(current=>current.map(row=>row.id===item.id?{...row,isFollowed:!row.isFollowed}:row));setMessage(item.isFollowed?msg("discovery.unfollowed"):msg("discovery.followed"));}catch(error){setMessage(isApiError(error)&&error.status===401?msg("discovery.sessionExpired"):isApiError(error)&&error.status===409?msg("discovery.cannotFollow"):msg("discovery.followFailed"));}}
 async function openRegister(item:DiscoverySummary){setConflict(null);setBusyId(item.id);try{const detail=await registrationService.getActivity(item.id);setSessionIds([]);setPending({item,detail});}catch(error){setMessage(isApiError(error)?error.message:msg("discovery.optionsFailed"));}finally{setBusyId(null);}}
 async function submitRegistration(target:{item:DiscoverySummary;detail:ActivityRegistrationDetail;sessionIds:string[]},acknowledgeConflicts=false){
  const {item,detail,sessionIds:selectedSessionIds}=target;
  setPending(null);setConflict(null);setBusyId(item.id);setMessage('');
  try{const result=await registrationService.register(item.id,{sessionIds:detail.hasSelectableSessions?selectedSessionIds:undefined,joinWaitlist:item.registrationState==='full',acknowledgeConflicts});setItems(current=>current.map(row=>row.id===item.id?{...row,confirmedCount:row.confirmedCount+(result.registration.status==='confirmed'?1:0),myRegistration:{id:result.registration.id,status:result.registration.status,queuePosition:result.registration.queuePosition}}:row));const outcome=result.registration.status;setMessage(msg('discovery.result',{status:known(OUTCOMES,outcome)?msg(`discovery.outcome.${outcome}`):String(outcome).replaceAll('_',' '),title:item.title}));}
  catch(error){const problem=toRegistrationProblem(error);if(problem.code==='SCHEDULE_CONFLICT'&&!acknowledgeConflicts)setConflict({...target,problem});else setMessage(problem.message||msg("discovery.registerFailed"));}
  finally{setBusyId(null);}
 }
 function register(){if(pending)void submitRegistration({...pending,sessionIds:[...sessionIds]});}
 const {visible,required,featured,rest}=useMemo(()=>{
  // Scope AND category AND "hide closed" (lib/filters); the server filters are already applied to the rows.
  const visible=items.filter(item=>matchesView(item,{scope:quick,category,hideClosed},now)).map(toActivityCardModel).sort(compareActivities(now));
  const required=visible.filter(model=>model.hasMandatorySessions&&!isPast(model,now));
  const regular=visible.filter(model=>!(model.hasMandatorySessions&&!isPast(model,now)));
  const browsing=!quick&&!category&&!hideClosed&&!Object.values(active).some(hasValue);
  // Chosen once from the first page, so "Load more" or registering never swaps the card at the top.
  const featured=wide&&browsing?regular.find(model=>model.id===featuredId)??null:null;
  return{visible,required,featured,rest:featured?regular.filter(model=>model.id!==featured.id):regular};
 },[items,hideClosed,quick,category,active,wide,now,featuredId]);
 const cardProps=(model:ActivityCardModel):CardProps=>{const item=items.find(row=>row.id===model.id)!;return{model,now,href:`${root}/${encodeURIComponent(model.id)}`,isStudent,busy:busyId===model.id,onRegister:()=>void openRegister(item),onFollow:()=>void follow(item)};};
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

  if (key === "campusId") return campuses.find(option => option.value === value)?.label ?? value;

  if (key === "termId") return terms.find(option => option.value === value)?.label ?? value;

  if (key === "scoreCriterionId") {
    return criteria.find(
      option => option.value === value,
    )?.label ?? value;
  }

  return value;
}
 const fields=<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
 <FormField label={t('facultyId')} hideRequirementBadge error={fieldErrors.facultyId}><input className={input} value={draft.facultyId??''} onChange={e=>change('facultyId',e.target.value)} /></FormField>
 <FormField label={t('sessionDate')} hideRequirementBadge error={fieldErrors.date}><input type="date" className={input} value={draft.date??''} onChange={e=>change('date',e.target.value)} /></FormField>
 <FormField label={t('location')} hideRequirementBadge><input className={input} value={draft.location??''} onChange={e=>change('location',e.target.value)} /></FormField>
 {campuses.length>0&&<FormField label={t('campusFilter')} hideRequirementBadge error={fieldErrors.campusId}><Select value={draft.campusId??''} onChange={e=>change('campusId',e.target.value)} placeholder={t('allCampuses')} options={campuses} /></FormField>}
 {terms.length>0&&<FormField label={t('termFilter')} hideRequirementBadge error={fieldErrors.termId}><Select value={draft.termId??''} onChange={e=>change('termId',e.target.value)} placeholder={t('allTerms')} options={terms} /></FormField>}
 <CheckboxFilterGroup label={t('topic')} options={[{value:'a',label:'A'},{value:'b',label:'B'},{value:'neither',label:t('neither')}]} selected={draft.topic??[]} onToggle={value=>toggle('topic',value)} />
 <CheckboxFilterGroup label={t('criterion')} options={criteria} selected={draft.scoreCriterionId??[]} onToggle={value=>toggle('scoreCriterionId',value)} emptyText={t('allCriteria')} error={fieldErrors.scoreCriterionId} />
 {categories.length>0&&<FormField label={t('card.categoryLabel')} hideRequirementBadge><Select value={category} onChange={e=>setCategory(e.target.value)} placeholder={t('card.allCategories')} options={categories.map(value=>({value,label:categoryLabel(value)}))} /></FormField>}
 <CheckboxFilterGroup label={t('registrationStatus')} options={['upcoming','open','full','closed'].map(value=>({value,label:tm(badgeText(value))}))} selected={draft.registrationStatus??[]} onToggle={value=>toggle('registrationStatus',value)} />
 </div>;
 return <div className="space-y-5">
 <ActivityToolbar query={draft.q??''} onQueryChange={value=>change('q',value)} onSubmit={submit} onClear={reset} fields={fields} filtersOpen={filtersOpen} onFiltersOpenChange={setFiltersOpen} phone={!wide} view={view} onViewChange={setView} hideClosed={hideClosed} onHideClosedChange={setHideClosed} />
 <div className="space-y-3">
  <ScopeTabs idBase={idBase} scopes={scopesFor(isStudent)} value={quick} onChange={chooseQuick} counts={status==='ready'?scopeCounts(items,{scope:quick,category,hideClosed},now,!hasMore):null} panelId={panelId} />
  <CategoryChips categories={categories} value={category} onChange={setCategory} phone={!wide} onMore={()=>setFiltersOpen(true)} />
 </div>
 {Object.values(active).some(hasValue)&&<p className="text-sm text-text-muted">{t('active',{list:Object.entries(active).filter(([,value])=>hasValue(value)).map(([key,value])=>`${t(`filterKey.${key as keyof DiscoveryFilters}`)}: ${(Array.isArray(value)?value:[value]).map(item=>filterValueLabel(key as keyof DiscoveryFilters,String(item))).join(', ')}`).join(" · ")})}</p>}
 <ActiveFiltersSummary count={visible.length} hasMore={hasMore} scope={quick} category={category} canClear={hasActiveFilters({scope:quick,category,hideClosed},active)} onClear={clearAll} />
 <ActionToast message={status==='error'?'':tm(message)} onDismiss={()=>setMessage('')} />
 <div id={panelId} role="tabpanel" aria-labelledby={scopeTabId(idBase,quick)} className="space-y-5">
 {conflict&&<Alert variant="warning" title={t('conflict')}><p>{tm(conflict.problem.message)}</p>{conflict.problem.details.length>0&&<ul className="mt-2 list-disc pl-5">{conflict.problem.details.map((detail,index)=><li key={`${index}-${detail}`}>{detail}</li>)}</ul>}<div className="mt-3 flex flex-wrap gap-2"><Button size="sm" variant="activity" isLoading={busyId===conflict.item.id} onClick={()=>void submitRegistration(conflict,true)}>{t('anyway')}</Button><Button size="sm" variant="activity" onClick={()=>setConflict(null)}>{t('dont')}</Button></div></Alert>}
 {status==='loading'&&<div aria-busy="true" className={GRID}><ProgressSignal />{[0,1,2].map(n=><Skeleton key={n} className="h-96 rounded-[20px] max-sm:h-36" />)}</div>}
 {status==='error'&&<ErrorState title={t('loadFailed').replace(/\.$/,'')} description={message} onRetry={()=>{setStatus('loading');setRevision(n=>n+1);}} />}
 {status==='ready'&&visible.length===0&&<EmptyState title={t('noMatch')} description={hideClosed&&items.length>0?t('allClosed'):t('tryOther')} action={<Button variant="activity" onClick={clearAll}>{t('clearFilters')}</Button>} />}
 {status==='ready'&&required.length>0&&<section aria-label={t('card.requiredActivities')} className="space-y-3"><ul className="flex flex-col gap-4">{required.map(model=><li key={model.id} className="min-w-0"><ActivityRow variant={wide?'list':'compact'} {...cardProps(model)} /></li>)}</ul></section>}
 {status==='ready'&&featured&&<FeaturedActivityCard key={featured.id} {...cardProps(featured)} />}
 {status==='ready'&&rest.length>0&&<ul aria-label={t('activities')} data-view={wide?view:'compact'} className={wide&&view==='grid'?`stagger ${GRID}`:"stagger flex flex-col gap-4"}>{rest.map(model=><li key={model.id} className="min-w-0">{!wide?<ActivityRow variant="compact" {...cardProps(model)} />:view==='list'?<ActivityRow variant="list" {...cardProps(model)} />:<ActivityCard {...cardProps(model)} />}</li>)}</ul>}
 {status==='ready'&&hasMore&&<div className="flex justify-center"><Button variant="activity" onClick={()=>void loadMore()} isLoading={loadingMore} disabled={loadingMore}>{t('loadMore')}</Button></div>}
 </div>
 <ConfirmDialog open={pending!==null} title={pending?.item.registrationState==='full'?t('joinQuestion'):t('confirmTitle')} confirmLabel={pending?.item.registrationState==='full'?t('join'):t('register')} confirmDisabled={Boolean(pending?.detail.hasSelectableSessions&&sessionIds.length===0)} cancelLabel={t('keep')} confirmVariant="primary" cancelVariant="outline" onConfirm={()=>void register()} onCancel={()=>setPending(null)}><div className="space-y-3"><p className="font-medium text-text">{pending?.item.title}</p>{pending?.detail.hasSelectableSessions&&<fieldset className="space-y-2"><legend className="font-semibold text-heading">{t('chooseSessions')}</legend>{pending.detail.sessions.map(session=><label key={session.id} className="flex gap-2 text-sm text-text"><input type="checkbox" checked={sessionIds.includes(session.id)} disabled={session.isFull} onChange={()=>setSessionIds(current=>current.includes(session.id)?current.filter(id=>id!==session.id):[...current,session.id])} />{tm(format(session.startsAt.toISOString(),locale))} · {session.location}</label>)}</fieldset>}</div></ConfirmDialog>
 </div>;
}
