import { api, unwrapServiceResponse } from '@/libs/api-client';
import type { DiscoveryEnvelope,DiscoveryCatalog,DiscoveryFilters,DiscoveryPage } from './types';
/** Activities fetched per request; the server returns one page at a time so the catalog is never loaded whole. */
export const DISCOVERY_PAGE_SIZE=12;
export async function listActivities(filters:DiscoveryFilters & { category?: string; semester?: string },signal?:AbortSignal,page=1):Promise<DiscoveryPage> {
 const query=new URLSearchParams();
 for(const [key,value] of Object.entries(filters)) {
  if(Array.isArray(value)) { if(value.length>0) query.set(key,value.join(',')); }
  else if(value) query.set(key,value);
 }
 query.set('page',String(page));query.set('limit',String(DISCOVERY_PAGE_SIZE));
 const data=unwrapServiceResponse(await api.get<DiscoveryEnvelope<DiscoveryCatalog>>(`/activities?${query}`,{signal}));
 return {items:data.items,hasMore:Boolean(data.pagination?.hasMore),...(data.scoreCriteria!==undefined?{scoreCriteria:data.scoreCriteria}:{})};
}
export async function setActivityFollow(activityId:string,followed:boolean):Promise<void> {
 const path=`/activities/${encodeURIComponent(activityId)}/follow`;
 if(followed) unwrapServiceResponse(await api.post<DiscoveryEnvelope<unknown>>(path));
 else unwrapServiceResponse(await api.delete<DiscoveryEnvelope<unknown>>(path));
}
