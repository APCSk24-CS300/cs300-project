export interface DiscoveryFilters {
 q?: string; facultyId?: string; date?: string; location?: string; topic?: 'a'|'b'|'neither';
 scoreCriterionId?: string; registrationStatus?: 'upcoming'|'open'|'full'|'closed';
 category?: string; semester?: string;
}
export class InvalidDiscoveryFilter extends Error { readonly field:string; constructor(field:string,message:string){super(message);this.name='InvalidDiscoveryFilter';this.field=field;} }
export interface DiscoveryFieldError { field: string; code: string; message: string }
const keys = ['q','facultyId','date','location','topic','scoreCriterionId','registrationStatus','category','semester'] as const;
export function validateActivityDiscoveryQuery(query: Record<string, unknown>):
 { ok: true; value: DiscoveryFilters } | { ok: false; errors: DiscoveryFieldError[] } {
 const value: Record<string,string> = {}; const errors: DiscoveryFieldError[] = [];
 for (const key of keys) {
  const raw = query[key]; if (raw === undefined || raw === '') continue;
  const max = key === 'q' ? 100 : 80;
  if (typeof raw !== 'string' || raw.length > max || !raw.trim()) { errors.push({field:key,code:'INVALID_FILTER',message:`Use a text value of at most ${max} characters`}); continue; }
  value[key] = raw.trim();
 }
 if (value.date && (!/^\d{4}-\d{2}-\d{2}$/.test(value.date) || Number.isNaN(Date.parse(`${value.date}T00:00:00Z`)) || new Date(`${value.date}T00:00:00Z`).toISOString().slice(0,10) !== value.date)) errors.push({field:'date',code:'INVALID_DATE',message:'Use a valid date in YYYY-MM-DD format'});
 if (value.topic && !['a','b','neither'].includes(value.topic)) errors.push({field:'topic',code:'INVALID_TOPIC',message:'Choose a, b or neither'});
 if (value.registrationStatus && !['upcoming','open','full','closed'].includes(value.registrationStatus)) errors.push({field:'registrationStatus',code:'INVALID_STATUS',message:'Choose upcoming, open, full or closed'});
 for (const key of ['facultyId','scoreCriterionId'] as const) if (value[key] && !(key==='scoreCriterionId'?/^\d{1,18}$/:/^[A-Za-z0-9_-]{1,80}$/).test(value[key])) errors.push({field:key,code:'INVALID_ID',message:'Choose a valid identifier'});
 return errors.length ? {ok:false,errors} : {ok:true,value:value as DiscoveryFilters};
}
