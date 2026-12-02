import { api, unwrapServiceResponse } from '@/libs/api-client';
import type { DiscoveryEnvelope,DiscoveryCatalog,DiscoveryFilters,DiscoverySummary } from './types';
export async function listActivities(filters:DiscoveryFilters,signal?:AbortSignal):Promise<DiscoverySummary[]> {
 const query=new URLSearchParams();
 for(const [key,value] of Object.entries(filters)) if(value) query.set(key,value);
 const path=`/activities${query.size ? `?${query}` : ''}`;
 return unwrapServiceResponse(await api.get<DiscoveryEnvelope<DiscoveryCatalog>>(path,{signal})).items;
}
export async function setActivityFollow(activityId:string,followed:boolean):Promise<void> {
 const path=`/activities/${encodeURIComponent(activityId)}/follow`;
 if(followed) unwrapServiceResponse(await api.post<DiscoveryEnvelope<unknown>>(path));
 else unwrapServiceResponse(await api.delete<DiscoveryEnvelope<unknown>>(path));
}
