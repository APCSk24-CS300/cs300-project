export interface DiscoveryFilters {
 q?: string; facultyId?: string; date?: string; location?: string; topic?: ('a'|'b'|'neither')[];
 scoreCriterionId?: string[]; registrationStatus?: ('upcoming'|'open'|'full'|'closed')[];
 category?: string; semester?: string;
 /** specs/011: sessions in a room of this campus; sessions on a date inside this term. */
 campusId?: string; termId?: string;
}
export class InvalidDiscoveryFilter extends Error { readonly field:string; constructor(field:string,message:string){super(message);this.name='InvalidDiscoveryFilter';this.field=field;} }
export const DISCOVERY_DEFAULT_LIMIT = 12;
export const DISCOVERY_MAX_LIMIT = 50;
export interface DiscoveryPaging { page: number; limit: number }
export interface DiscoveryFieldError { field: string; code: string; message: string }
const textKeys = ['q','facultyId','date','location','category','semester','campusId','termId'] as const;
const multiKeys = ['topic','scoreCriterionId','registrationStatus'] as const;

function parseMultiValue(raw: unknown, field: string, errors: DiscoveryFieldError[]): string[] | undefined {
 if (raw === undefined || raw === '') return undefined;
 const parts = Array.isArray(raw) ? raw : [raw];
 const result: string[] = [];
 for (const part of parts) {
  if (typeof part !== 'string' || part.length > (field === 'scoreCriterionId' ? 4096 : 200)) {
   errors.push({field,code:'INVALID_FILTER',message:'Use valid filter values'});
   return undefined;
  }
  for (const item of part.split(',')) {
   const trimmed = item.trim();
   if (trimmed) result.push(trimmed);
  }
 }
 return result.length > 0 ? Array.from(new Set(result)) : undefined;
}

export function validateActivityDiscoveryQuery(query: Record<string, unknown>):
 { ok: true; value: DiscoveryFilters; paging: DiscoveryPaging } | { ok: false; errors: DiscoveryFieldError[] } {
 const value: Record<string, unknown> = {}; const errors: DiscoveryFieldError[] = [];
 for (const key of textKeys) {
  const raw = query[key]; if (raw === undefined || raw === '') continue;
  const max = key === 'q' ? 100 : 80;
  if (typeof raw !== 'string' || raw.length > max || !raw.trim()) { errors.push({field:key,code:'INVALID_FILTER',message:`Use a text value of at most ${max} characters`}); continue; }
  value[key] = raw.trim();
 }
 for (const key of multiKeys) {
  const parsed = parseMultiValue(query[key], key, errors);
  if (parsed) value[key] = parsed;
 }
 const date = value.date as string | undefined;
 if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0,10) !== date)) errors.push({field:'date',code:'INVALID_DATE',message:'Use a valid date in YYYY-MM-DD format'});
 const topics = value.topic as string[] | undefined;
 if (topics && topics.some(t => !['a','b','neither'].includes(t))) errors.push({field:'topic',code:'INVALID_TOPIC',message:'Choose a, b or neither'});
 const statuses = value.registrationStatus as string[] | undefined;
 if (statuses && statuses.some(s => !['upcoming','open','full','closed'].includes(s))) errors.push({field:'registrationStatus',code:'INVALID_STATUS',message:'Choose upcoming, open, full or closed'});
 const facultyId = value.facultyId as string | undefined;
 if (facultyId && !/^[A-Za-z0-9_-]{1,80}$/.test(facultyId)) errors.push({field:'facultyId',code:'INVALID_ID',message:'Choose a valid identifier'});
 for (const key of ['campusId','termId'] as const) {
  const id = value[key] as string | undefined;
  if (id && !/^[1-9]\d{0,17}$/.test(id)) errors.push({field:key,code:'INVALID_ID',message:'Choose a valid identifier'});
 }
 const criterionIds = value.scoreCriterionId as string[] | undefined;
 if (criterionIds && criterionIds.some(id => !/^\d{1,18}$/.test(id))) errors.push({field:'scoreCriterionId',code:'INVALID_ID',message:'Choose a valid identifier'});
 const paging = { page: 1, limit: DISCOVERY_DEFAULT_LIMIT };
 for (const key of ['page','limit'] as const) {
  const raw = query[key]; if (raw === undefined || raw === '') continue;
  const max = key === 'limit' ? DISCOVERY_MAX_LIMIT : 100000;
  if (typeof raw !== 'string' || !/^\d{1,6}$/.test(raw) || Number(raw) < 1 || Number(raw) > max) { errors.push({field:key,code:'INVALID_PAGING',message:`Use a whole number from 1 to ${max}`}); continue; }
  paging[key] = Number(raw);
 }
 return errors.length ? {ok:false,errors} : {ok:true,value:value as DiscoveryFilters,paging};
}
