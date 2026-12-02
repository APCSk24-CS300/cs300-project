import type { ActivityDiscoveryStore } from '../types/ActivityDiscovery.ts';

export type FollowUpdateKind = 'activity.changed'|'activity.announcement'|'activity.deadline';
export interface FollowUpdateEvent { kind:FollowUpdateKind; activityId:string; eventId:string; type:string; message:string }
export interface FollowNotificationIntent { recipientUserId:string; activityId:string; eventId:string; type:string; message:string }
/** UC-17 owns persistence/delivery. Consumers inject its publisher; Discovery supplies current recipients. */
export interface FollowNotificationPublisher { publish(intents:FollowNotificationIntent[]):Promise<void> }

/** Discovery rules and UC-17 handoff shared by HTTP and activity event producers. */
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
 /** Called by UC-17 producers at event time. Empty followers emit no notification batch. */
 async publishFollowerUpdate(event:FollowUpdateEvent,publisher:FollowNotificationPublisher):Promise<void> {
  const recipients=[...new Set(await this.followerIds(event.activityId))];
  if (!recipients.length) return;
  await publisher.publish(recipients.map(recipientUserId=>({recipientUserId,activityId:event.activityId,eventId:event.eventId,type:event.type,message:event.message})));
 }
 /** Current ActivityFollow membership; callers decide the event and own delivery. */
 followerIds(activityId:string):Promise<string[]> { return this.store.followerIds(activityId); }
}
