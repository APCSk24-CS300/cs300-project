export type DiscoveryState = 'upcoming'|'open'|'closed'|'full';
export interface DiscoveryFilters { q?:string; facultyId?:string; date?:string; location?:string; topic?:('a'|'b'|'neither')[]; scoreCriterionId?:string[]; registrationStatus?:DiscoveryState[]; /** specs/011: sessions in a room of this campus / on a date inside this term. */ campusId?:string; termId?:string }
export interface DiscoverySummary {
 id:string;title:string;category:string;organization:string;startsAt:string|null;endsAt:string|null;location:string|null;
 sessionCount:number;hasMandatorySessions?:boolean;capacity:number|null;confirmedCount:number;availableSeats:number|null;waitlistEnabled:boolean;waitlistCount:number;
 registrationOpensAt:string;registrationClosesAt:string;registrationState:DiscoveryState;
 myRegistration:{id:string;status:string;queuePosition:number|null}|null;isFollowed:boolean|null;
 activityStatus:'published'|'ongoing'|'completed'|'cancelled';semester:{id:number;name:string};topic:'a'|'b'|'neither';score:{basePoints:number;criterionId:string;criterion:string}|null;
}
export interface DiscoveryPage {items:DiscoverySummary[];hasMore:boolean;scoreCriteria?:PublishedCriterion[]}
export interface DiscoveryCatalog {items:DiscoverySummary[];filters:DiscoveryFilters;scoreCriteria?:PublishedCriterion[];pagination?:{page:number;limit:number;hasMore:boolean}}
export type DiscoveryEnvelope<T>={success:boolean;statusCode:number;payload:{message:string;data:T}};

export interface PublishedCriterion {
 value:string; label:string;
 sectionCode?:string|null;
 categoryCode?:string|null;
 sectionVi?:string|null;
 sectionEn?:string|null;
 categoryVi?:string|null;
 categoryEn?:string|null;
}
