import type { ActivityDiscoveryStore } from '../types/ActivityDiscovery.ts';
/** Discovery rules shared by HTTP and future UC-17 event producers. */
export class ActivityDiscoveryService {
 private readonly store:ActivityDiscoveryStore;
 constructor(store:ActivityDiscoveryStore) { this.store=store; }
 async follow(userId:string,activityId:string):Promise<'ok'|'not_found'|'closed'> {
  const item=await this.store.get(userId,activityId);
  if (!item) return 'not_found';
  if (item.registrationState==='closed') return 'closed';
  return await this.store.setFollow(userId,activityId,true) ? 'ok' : 'not_found';
 }
 async unfollow(userId:string,activityId:string):Promise<void> { await this.store.setFollow(userId,activityId,false); }
 /** UC-17 uses this at event time, then owns notification creation and delivery. */
 followerIds(activityId:string):Promise<string[]> { return this.store.followerIds(activityId); }
}
