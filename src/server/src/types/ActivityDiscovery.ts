import type { DiscoveryFilters } from '../helper/validateActivityDiscoveryQuery.ts';
export type DiscoveryState = 'upcoming'|'open'|'closed'|'full';
export interface DiscoveryScore { basePoints: number; criterionId: string; criterion: string }
export interface ActivityDiscoverySummary {
 id:string; title:string; category:string; organization:string; startsAt:string|null; endsAt:string|null; location:string|null;
 sessionCount:number; capacity:number; confirmedCount:number; availableSeats:number; waitlistEnabled:boolean; waitlistCount:number;
 registrationOpensAt:string; registrationClosesAt:string; registrationState:DiscoveryState;
 myRegistration:{id:string;status:string;queuePosition:number|null}|null; isFollowed:boolean|null;
 semester:{id:number;name:string}; topic:'A'|'B'|'neither'; score:DiscoveryScore|null;
}
export interface ActivityDiscoveryDetail extends ActivityDiscoverySummary {
 description:string|null; eligibilityNotes:string|null; eligibleFaculties:{id:string;name:string}[]; eligible:boolean;
 eligibilityYears:{from:number|null;through:number|null};
 sessions:{id:string;startsAt:string;endsAt:string;location:string;capacity:number|null;confirmedCount:number;
 format:'online'|'offline'|'hybrid';campus:string|null;room:string|null;onlineAccessUrl:string|null}[];
 minSessionsRequired:number|null;cancellationDeadline:string|null;waitlistAvailable:boolean;
 semester:{id:number;name:string;startsAt:string;endsAt:string};
 announcements:{id:string;title:string;body:string;publishedAt:string}[];
}
export interface ActivityDiscoveryStore {
 list(userId:string,filters:DiscoveryFilters):Promise<ActivityDiscoverySummary[]>;
 get(userId:string,activityId:string):Promise<ActivityDiscoveryDetail|null>;
 listFollowed(userId:string):Promise<ActivityDiscoverySummary[]>;
 setFollow(userId:string,activityId:string,followed:boolean):Promise<boolean>;
 followerIds(activityId:string):Promise<string[]>;
}
