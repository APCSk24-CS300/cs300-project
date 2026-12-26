import { http } from 'msw';
import { readRegistrationDb } from '@/mocks/db/registration-store';
import { apiUrl } from '@/mocks/utils/shape';
import { hubFail,hubOk } from '@/mocks/utils/service-response';
import { withAuth } from '@/mocks/handlers/guards';
import { activityShowcase } from '@/mocks/data/activity-card-showcase';
const follows=new Set<string>();
const showcaseOn=()=>{try{return globalThis.localStorage?.getItem('myhcmus.activityShowcase')==='1';}catch{return false;}};
const capacityOverrides=new Map<string,number|null>();
const previouslyPublished=new Set<string>();
export function resetActivityDiscoveryFollows(){follows.clear();capacityOverrides.clear();previouslyPublished.clear();}
export function setMockDiscoveryCapacity(activityId:string,capacity:number|null){capacityOverrides.set(activityId,capacity);}
export function markMockActivityPreviouslyPublished(activityId:string){previouslyPublished.add(activityId);}
export function wasMockActivityPreviouslyPublished(activityId:string){return previouslyPublished.has(activityId);}
export const isMockFollowed=(userId:string,activityId:string)=>follows.has(`${userId}:${activityId}`);
const plain=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/Đ/g,'D').toLowerCase();
export const activityDiscoveryHandlers=[
 http.get(apiUrl('/activities'),withAuth(async({request},{user,db})=>{
  if(!['student','manager'].includes(user.role??''))return hubFail(403,'Forbidden');
  const query=new URL(request.url).searchParams;
  const parseList=(field:string)=>query.getAll(field).flatMap(v=>v.split(',').map(s=>s.trim()).filter(Boolean));
  const topics=parseList('topic');
  const registrationStatuses=parseList('registrationStatus');
  const scoreCriterionIds=parseList('scoreCriterionId');
  for(const [field,values,allowed] of [['topic',topics,['a','b','neither']],['registrationStatus',registrationStatuses,['upcoming','open','full','closed']]] as const){if(values.some(v=>!(allowed as readonly string[]).includes(v)))return hubFail(400,'Invalid activity search',[{field,code:'INVALID_FILTER',message:`Invalid ${field}`}]);}
  for(const [field,max] of [['page',100000],['limit',50]] as const){const value=query.get(field);if(value!==null&&(!/^\d{1,6}$/.test(value)||Number(value)<1||Number(value)>max))return hubFail(400,'Invalid activity search',[{field,code:'INVALID_PAGING',message:`Use a whole number from 1 to ${max}`}]);}
  const facultyId=query.get('facultyId');if(facultyId&&(!/^[A-Za-z0-9_-]{1,80}$/.test(facultyId)||!db.faculties.some(f=>f.id===facultyId)))return hubFail(400,'Invalid activity search',[{field:'facultyId',code:'INVALID_ID',message:'Choose a valid identifier'}]);
  if(scoreCriterionIds.some(id=>!/^\d{1,18}$/.test(id)||id!=='99'))return hubFail(400,'Invalid activity search',[{field:'scoreCriterionId',code:'INVALID_ID',message:'Choose a valid identifier'}]);
  const date=query.get('date');if(date&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(Date.parse(date))))return hubFail(400,'Invalid activity search',[{field:'date',code:'INVALID_DATE',message:'Use YYYY-MM-DD'}]);
  if(showcaseOn())return hubOk({items:activityShowcase(new Date()).map(row=>user.role==='student'?row:{...row,myRegistration:null,isFollowed:null}),filters:{},pagination:{page:1,limit:12,hasMore:false}});
  const now=Date.now();const rdb=readRegistrationDb();
  const items=rdb.activities.filter(a=>['published','ongoing','completed'].includes(a.status)).map(a=>{
   const confirmed=rdb.registrations.filter(r=>r.activityId===a.id&&r.status==='confirmed').length;
   const capacity=capacityOverrides.has(a.id)?capacityOverrides.get(a.id)!:a.capacity;
   const mine=rdb.registrations.find(r=>r.activityId===a.id&&r.userId===user.id&&['confirmed','waitlisted','pending_approval'].includes(r.status));
   const first=a.sessions[0];const state=Date.parse(a.registrationOpensAt)>now?'upcoming':Date.parse(a.registrationClosesAt)<=now?'closed':capacity!==null&&confirmed>=capacity?'full':'open';
   return {id:a.id,title:a.title,category:a.category,organization:a.organization,startsAt:first?.startsAt??null,endsAt:a.sessions.at(-1)?.endsAt??null,location:first?.location??null,activityStatus:a.status,sessionCount:a.sessions.length,capacity,confirmedCount:confirmed,availableSeats:capacity===null?null:Math.max(0,capacity-confirmed),waitlistEnabled:a.waitlistEnabled,waitlistCount:rdb.registrations.filter(r=>r.activityId===a.id&&r.status==='waitlisted').length,registrationOpensAt:a.registrationOpensAt,registrationClosesAt:a.registrationClosesAt,registrationState:state,myRegistration:mine?{id:mine.id,status:mine.status,queuePosition:null}:null,isFollowed:user.role==='student'?isMockFollowed(user.id,a.id):null,semester:{id:1,name:'Current semester'},semesters:[{id:1,name:'Current semester'}],topic:a.id==='ACT-M01'?'a' as const:'neither' as const,score:a.id==='ACT-M01'?{basePoints:5,criterionId:'99',criterion:'Community Service'}:null};
  }).filter(a=>(!query.get('category')||a.category===query.get('category'))&&(!query.get('q')||plain(`${a.title} ${a.organization}`).includes(plain(query.get('q')!)))&&(!query.get('location')||plain(a.location??'').includes(plain(query.get('location')!)))&&(topics.length===0||topics.includes(a.topic))&&(!date||a.startsAt?.slice(0,10)===date)&&(registrationStatuses.length===0||registrationStatuses.includes(a.registrationState))&&(!query.get('facultyId')||rdb.activities.find(x=>x.id===a.id)?.eligibleFacultyIds.length===0||rdb.activities.find(x=>x.id===a.id)?.eligibleFacultyIds.includes(query.get('facultyId')!))&&(scoreCriterionIds.length===0||(a.score!==null&&scoreCriterionIds.includes(a.score.criterionId))));
  const page=Number(query.get('page')??1),limit=Number(query.get('limit')??12);
  return hubOk({...(page===1?{scoreCriteria:[{value:'99',label:'Community Service'}]}:{}),items:items.slice((page-1)*limit,page*limit),filters:Object.fromEntries([...query.entries()].filter(([key])=>key!=='page'&&key!=='limit')),pagination:{page,limit,hasMore:items.length>page*limit}});
 })),
 http.get(apiUrl('/activities/me/followed'),withAuth(async(_,{user})=>{
  const db=readRegistrationDb();
  return hubOk(db.activities.filter(a=>isMockFollowed(user.id,a.id)).map(a=>({
   id:a.id,title:a.title,category:a.category,organization:a.organization,
   startsAt:a.sessions[0]?.startsAt??null,endsAt:a.sessions.at(-1)?.endsAt??null,location:a.sessions[0]?.location??null,sessionCount:a.sessions.length,
   capacity:a.capacity,confirmedCount:db.registrations.filter(r=>r.activityId===a.id&&r.status==='confirmed').length,
   availableSeats:a.capacity===null?null:Math.max(0,a.capacity-db.registrations.filter(r=>r.activityId===a.id&&r.status==='confirmed').length),waitlistEnabled:a.waitlistEnabled,
   waitlistCount:db.registrations.filter(r=>r.activityId===a.id&&r.status==='waitlisted').length,
   registrationOpensAt:a.registrationOpensAt,registrationClosesAt:a.registrationClosesAt,registrationState:Date.parse(a.registrationClosesAt)<=Date.now()?'closed':'open',
   myRegistration:null,isFollowed:true,semester:{id:1,name:'Current semester'},semesters:[{id:1,name:'Current semester'}],topic:'neither',score:null
  })));
 },{requireRole:'student'})),
 http.post(apiUrl('/activities/:activityId/follow'),withAuth(async({params},{user})=>{const a=readRegistrationDb().activities.find(x=>x.id===params.activityId);if(!a||a.status!=='published')return hubFail(404,'Activity not found');if(Date.parse(a.registrationClosesAt)<=Date.now())return hubFail(409,'Activity closed');follows.add(`${user.id}:${a.id}`);return hubOk({activityId:a.id,isFollowed:true});},{requireRole:'student'})),
 http.delete(apiUrl('/activities/:activityId/follow'),withAuth(async({params},{user})=>{follows.delete(`${user.id}:${params.activityId}`);return hubOk({activityId:params.activityId,isFollowed:false});},{requireRole:'student'})),
];
