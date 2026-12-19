import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ActivityDiscoveryService} from '../../src/services/ActivityDiscoveryService.ts';
import type {ActivityDiscoveryStore} from '../../src/types/ActivityDiscovery.ts';

test('UC-17 change, announcement and deadline producers publish one intent per current follower',async()=>{
 const active=['student-a','student-a','student-b'];
 const store={followerIds:async()=>active} as unknown as ActivityDiscoveryStore;
 const discovery=new ActivityDiscoveryService(store);
 const received:{recipientUserId:string;eventId:string;activityId:string;type:string;message:string}[][]=[];
 const publisher={publish:async(intents:typeof received[number])=>{received.push(intents)}};
 for(const [kind,eventId] of [['activity.changed','change-1'],['activity.announcement','announcement-1'],['activity.deadline','deadline-1']] as const){
  await discovery.publishFollowerUpdate({kind,eventId,activityId:'ACT-1',type:kind,message:`Update: ${kind}`},publisher);
 }
 assert.equal(received.length,3);
 for(const batch of received){assert.deepEqual(batch.map(i=>i.recipientUserId),['student-a','student-b']);assert.equal(new Set(batch.map(i=>i.recipientUserId)).size,2);}
 assert.deepEqual(received.map(batch=>batch[0]?.eventId),['change-1','announcement-1','deadline-1']);
});

test('UC-17 handoff sends no batch after every student unfollows',async()=>{
 const store={followerIds:async()=>[]} as unknown as ActivityDiscoveryStore;
 const discovery=new ActivityDiscoveryService(store);let calls=0;
 await discovery.publishFollowerUpdate({kind:'activity.changed',eventId:'empty-1',activityId:'ACT-1',type:'activity.changed',message:'Changed'}, {publish:async()=>{calls++;}});
 assert.equal(calls,0);
});
