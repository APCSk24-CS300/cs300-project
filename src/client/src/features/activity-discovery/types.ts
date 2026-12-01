export type DiscoveryState = 'upcoming'|'open'|'closed'|'full';
export interface DiscoveryFilters { q?:string; facultyId?:string; date?:string; location?:string; topic?:'A'|'B'|'neither'; scoreCriterionId?:string; registrationStatus?:DiscoveryState }
export interface DiscoverySummary {
 id:string;title:string;category:string;organization:string;startsAt:string|null;endsAt:string|null;location:string|null;
 sessionCount:number;capacity:number;confirmedCount:number;availableSeats:number;waitlistEnabled:boolean;waitlistCount:number;
 registrationOpensAt:string;registrationClosesAt:string;registrationState:DiscoveryState;
 myRegistration:{id:string;status:string;queuePosition:number|null}|null;isFollowed:boolean|null;
 semester:{id:number;name:string};topic:'A'|'B'|'neither';score:{basePoints:number;criterionId:string;criterion:string}|null;
}
export interface DiscoveryCatalog {items:DiscoverySummary[];filters:DiscoveryFilters}
export type DiscoveryEnvelope<T>={success:boolean;statusCode:number;payload:{message:string;data:T}};
