import type { DiscoveryFilters } from '../helper/validateActivityDiscoveryQuery.ts';
import type { RichDocument } from '../helper/richDocument.ts';
import type { NameLocale } from '../helper/localizedName.ts';
import type { ResolvedTerm, ScoringTermReason, SessionRoom } from './ReferenceData.ts';
export type DiscoveryState = 'upcoming'|'open'|'closed'|'full';
export interface DiscoveryScore { basePoints: number; criterionId: string; criterion: string }
export interface ActivityDiscoverySummary {
 trainingSection?:{policyKey:string;sectionKey:string;status:'proposed'|'confirmed';reason:string}|null;
 hasMandatorySessions?:boolean;
 id:string; title:string; category:string; organization:string; startsAt:string|null; endsAt:string|null; location:string|null;
 activityStatus:'published'|'ongoing'|'completed'|'cancelled'; sessionCount:number; capacity:number|null; confirmedCount:number; availableSeats:number|null; waitlistEnabled:boolean; waitlistCount:number;
 registrationOpensAt:string; registrationClosesAt:string; registrationState:DiscoveryState;
 myRegistration:{id:string;status:string;queuePosition:number|null}|null; isFollowed:boolean|null;
 semester:{id:number;name:string}; semesters:{id:number;name:string;startsAt?:string;endsAt?:string}[]; topic:'a'|'b'|'neither'; score:DiscoveryScore|null;
}
export interface ActivityDiscoveryDetail extends ActivityDiscoverySummary {
 description:string|null; descriptionDoc:RichDocument|null; eligibilityNotes:string|null; eligibleFaculties:{id:string;name:string}[]; eligible:boolean|null;
 eligibleEnrollmentYears:number[]; scoringSemester:{id:number;name:string}|null;
 /** specs/011: programs that may register (empty = all); the scoring term of the signed-in student and why it is missing. */
 eligiblePrograms:{id:string;name:string}[]; scoringTerm:ResolvedTerm|null; scoringTermReason:ScoringTermReason|null;
 sessions:{id:string;startsAt:string;endsAt:string;location:string|null;capacity:number|null;confirmedCount:number;
 accessMode:'online'|'offline'|'hybrid';accessLink:string|null;mandatory?:boolean;roomId:string|null;room:SessionRoom|null}[];
 minAttendedSessions:number|null;cancellationDeadline:string|null;waitlistAvailable:boolean;
 semester:{id:number;name:string;startsAt:string;endsAt:string};
 announcements:{id:string;title:string;body:string;publishedAt:string}[];
}
export interface ActivityDiscoveryStore {
 publishedScoreCriteria?():Promise<PublishedCriterion[]>;
 list(userId:string,filters:DiscoveryFilters,activityId?:string,paging?:{offset:number;limit:number}):Promise<ActivityDiscoverySummary[]>;
 get(userId:string,activityId:string,locale?:NameLocale):Promise<ActivityDiscoveryDetail|null>;
 listFollowed(userId:string):Promise<ActivityDiscoverySummary[]>;
 setFollow(userId:string,activityId:string,followed:boolean):Promise<boolean>;
 followerIds(activityId:string):Promise<string[]>;
}

export interface PublishedCriterion {
 value:string; label:string;
 sectionCode?:string|null;
 categoryCode?:string|null;
 sectionVi?:string|null;
 sectionEn?:string|null;
 categoryVi?:string|null;
 categoryEn?:string|null;
}
