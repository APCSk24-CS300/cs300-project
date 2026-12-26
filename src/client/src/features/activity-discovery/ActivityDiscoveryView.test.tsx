import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {screen,waitFor,within, configure } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {ActivityDiscoveryView} from './ActivityDiscoveryView';
import * as discoveryService from './service';
import {ActivityRegistrationView} from '@/features/registrations/components/ActivityRegistrationView';
import {registrationService} from '@/features/registrations/services/registration.service';
import {ApiError} from '@/libs/api-client';
import {readRegistrationDb,resetRegistrationDb,updateRegistrationDb} from '@/mocks/db/registration-store';
import {markMockActivityPreviouslyPublished,resetActivityDiscoveryFollows,setMockDiscoveryCapacity} from '@/mocks/handlers/activity-discovery';
import {expectNoA11yViolations,renderWithProviders,signInAs} from '../../../tests/test-utils';
import {mockRouter} from '../../../tests/navigation-mock';

// These files render large pages and type through many fields; inside the full parallel suite they need more time.
vi.setConfig({ testTimeout: 60_000 });
configure({ asyncUtilTimeout: 15_000 });

const STUDENT='student1@example.invalid'; const MANAGER='manager1@example.invalid';
const viewport=(wide:boolean)=>vi.stubGlobal('matchMedia',(query:string)=>({matches:wide&&query.includes('min-width'),media:query,addEventListener:vi.fn(),removeEventListener:vi.fn()}));
beforeEach(()=>{resetRegistrationDb();resetActivityDiscoveryFollows();viewport(true);});
afterEach(()=>vi.unstubAllGlobals());
describe('Activity Discovery',()=>{
 it('combines filters, clears them and shows an empty state',async()=>{
  signInAs(STUDENT);const {container}=renderWithProviders(<ActivityDiscoveryView />);
  const form=screen.getByRole('form',{name:'Activity filters'});
  await screen.findByRole('heading',{name:'Green Campus Cleanup'});
  expect(screen.getByText('Potential participation points: 5')).toBeVisible();
  const activity=readRegistrationDb().activities.find(a=>a.id==='ACT-M01')!;
  expect(within(form).queryByRole('textbox',{name:'Faculty ID'})).not.toBeInTheDocument();
  await userEvent.click(within(form).getByRole('button',{name:'Filters'}));
  await userEvent.type(within(form).getByRole('searchbox',{name:'Search title or organizer'}),'Green');
  await userEvent.type(within(form).getByRole('textbox',{name:'Faculty ID'}),'120');
  await userEvent.type(within(form).getByRole('textbox',{name:'Location'}),'Linh Trung');
  await userEvent.click(within(within(form).getByRole('group',{name:'Topic'})).getByRole('checkbox',{name:'A'}));
  const criterion=within(form).getByRole('button',{name:'Score criterion'});
  await userEvent.click(criterion);
  await userEvent.click(within(form).getByRole('button',{name:'Community Service'}));
  expect(criterion).toHaveTextContent('Community Service');
  await userEvent.click(within(within(form).getByRole('group',{name:'Registration status'})).getByRole('checkbox',{name:'Open'}));
  await userEvent.type(within(form).getByLabelText('Session date'),activity.sessions[0]!.startsAt.slice(0,10));
  await userEvent.click(within(form).getByRole('button',{name:'Apply filters'}));
  expect(await screen.findByRole('heading',{name:'Green Campus Cleanup'})).toBeInTheDocument();
  expect(screen.queryByRole('heading',{name:'Hackathon Night'})).not.toBeInTheDocument();
  expect(screen.queryByRole('heading',{name:'Ngày hội Nhiếp ảnh'})).not.toBeInTheDocument();
  expect(screen.queryByText('Published')).not.toBeInTheDocument();
  await userEvent.clear(within(form).getByRole('searchbox',{name:'Search title or organizer'}));
  await userEvent.type(within(form).getByRole('searchbox',{name:'Search title or organizer'}),'No such activity');
  await userEvent.click(within(form).getByRole('button',{name:'Apply filters'}));
  expect(await screen.findByText('No activities match your filters')).toBeInTheDocument();
  expect(criterion).toHaveTextContent('Community Service');
  await userEvent.click(within(form).getByRole('button',{name:'Clear'}));
  expect(criterion).not.toHaveTextContent('Community Service');
  expect(await screen.findByRole('heading',{name:'Green Campus Cleanup'})).toBeInTheDocument();
  await expectNoA11yViolations(container);
 });
 it('renders unlimited capacity and excludes cancelled activities from the catalog',async()=>{
  setMockDiscoveryCapacity('ACT-M01',null);
  updateRegistrationDb(db=>{db.activities.find(a=>a.id==='ACT-M03')!.status='cancelled';});
  signInAs(STUDENT);renderWithProviders(<ActivityDiscoveryView />);
  const heading=await screen.findByRole('heading',{name:'Green Campus Cleanup'});
  const card=heading.closest<HTMLElement>('[data-card]')!;
  expect(within(card).getByText('No seat limit')).toBeInTheDocument();
  expect(within(card).queryByText('Full')).not.toBeInTheDocument();
  expect(screen.queryByRole('heading',{name:'Blood Donation Day'})).not.toBeInTheDocument();
 });
 it('switches layouts and can hide activities with closed registration',async()=>{
  signInAs(STUDENT);renderWithProviders(<ActivityDiscoveryView />);
  await screen.findByRole('heading',{name:'Green Campus Cleanup'});
  const list=screen.getByRole('list',{name:'Activities'});
  expect(list).toHaveAttribute('data-view','grid');
  await userEvent.click(screen.getByRole('button',{name:'List view'}));
  expect(list).toHaveAttribute('data-view','list');
  expect(screen.getByRole('button',{name:'List view'})).toHaveAttribute('aria-pressed','true');
  expect(screen.getByRole('button',{name:'Grid view'})).toHaveAttribute('aria-pressed','false');
  expect(screen.getByRole('heading',{name:'Ngày hội Nhiếp ảnh'})).toBeInTheDocument();
  await userEvent.click(screen.getByRole('switch',{name:'Hide closed registrations'}));
  expect(screen.queryByRole('heading',{name:'Ngày hội Nhiếp ảnh'})).not.toBeInTheDocument();
  expect(screen.getByRole('heading',{name:'Green Campus Cleanup'})).toBeInTheDocument();
 });
 it('matches Vietnamese titles when accents are omitted',async()=>{
  signInAs(STUDENT);renderWithProviders(<ActivityDiscoveryView />);
  const form=screen.getByRole('form',{name:'Activity filters'});
  await screen.findByRole('heading',{name:'Ngày hội Nhiếp ảnh'});
  await userEvent.type(within(form).getByRole('searchbox',{name:'Search title or organizer'}),'Ngay hoi Nhiep anh{Enter}');
  expect(await screen.findByRole('heading',{name:'Ngày hội Nhiếp ảnh'})).toBeInTheDocument();
  expect(screen.queryByRole('heading',{name:'Green Campus Cleanup'})).not.toBeInTheDocument();
 });
 it('shows field feedback and retains valid selections after an invalid filter',async()=>{
  signInAs(STUDENT);renderWithProviders(<ActivityDiscoveryView />);
  const form=screen.getByRole('form',{name:'Activity filters'});
  await screen.findByRole('heading',{name:'Green Campus Cleanup'});
  await userEvent.click(within(form).getByRole('button',{name:'Filters'}));
  await userEvent.type(within(form).getByRole('searchbox',{name:'Search title or organizer'}),'Green');
  await userEvent.type(within(form).getByRole('textbox',{name:'Faculty ID'}),'bad!');
  await userEvent.click(within(form).getByRole('button',{name:'Apply filters'}));
  expect(await screen.findByText('Choose a valid identifier')).toBeInTheDocument();
  expect(within(form).getByRole('searchbox',{name:'Search title or organizer'})).toHaveValue('Green');
 });
 it('lets a student follow without registering and gives a manager a read-only catalog',async()=>{
  signInAs(STUDENT);const student=renderWithProviders(<ActivityDiscoveryView />);
  await screen.findByRole('heading',{name:'Green Campus Cleanup'});
  const card=screen.getByRole('heading',{name:'Green Campus Cleanup'}).closest<HTMLElement>('[data-card]')!;
  const before=readRegistrationDb().registrations.length;
  await userEvent.click(within(card).getByRole('button',{name:'Follow Green Campus Cleanup'}));
  expect(await within(card).findByRole('button',{name:'Following Green Campus Cleanup'})).toHaveAttribute('aria-pressed','true');
  const toast=screen.getByText('Activity followed.');
  expect(toast.closest('[role="status"]')).not.toBeNull();
  await userEvent.click(screen.getByRole('button',{name:'Dismiss notification'}));
  expect(screen.queryByText('Activity followed.')).not.toBeInTheDocument();
  expect(readRegistrationDb().registrations).toHaveLength(before);
  student.unmount();const reloaded=renderWithProviders(<ActivityDiscoveryView />);
  const saved=await screen.findByRole('heading',{name:'Green Campus Cleanup'});
  expect(within(saved.closest<HTMLElement>('[data-card]')!).getByRole('button',{name:'Following Green Campus Cleanup'})).toBeInTheDocument();
  reloaded.unmount();signInAs(MANAGER);renderWithProviders(<ActivityDiscoveryView />);
  expect(await screen.findByRole('heading',{name:'Green Campus Cleanup'})).toBeInTheDocument();
  expect(screen.queryByRole('button',{name:/^Follow /})).not.toBeInTheDocument();
 });
 it('links a manager to the discovery detail without any three-dots menu',async()=>{
  signInAs(MANAGER);renderWithProviders(<ActivityDiscoveryView />);
  const card=(await screen.findByRole('heading',{name:'Green Campus Cleanup'})).closest<HTMLElement>('[data-card]')!;
  expect(within(card).queryByRole('button',{name:/Actions for/})).not.toBeInTheDocument();
  expect(within(card).getByRole('link',{name:'Green Campus Cleanup'}).getAttribute('href')).toMatch(/^\/manager\/activity-discovery\/.+/);
 });
 it('shows one page of activities and loads the next on request',async()=>{
  updateRegistrationDb(db=>{const base=db.activities.find(x=>x.status==='published')!;for(let n=0;n<14;n++)db.activities.push({...base,id:`PAGED-${n}`,title:`Paged activity ${String(n).padStart(2,'0')}`});});
  signInAs(STUDENT);renderWithProviders(<ActivityDiscoveryView />);
  await screen.findByRole('list',{name:'Activities'});
  const list=()=>Array.from(document.querySelectorAll('[data-card]'));
  expect(list()).toHaveLength(12);
  await userEvent.click(screen.getByRole('button',{name:'Load more activities'}));
  await waitFor(()=>expect(list().length).toBeGreaterThan(12));
  for(let guard=0;guard<5&&screen.queryByRole('button',{name:'Load more activities'});guard++){const before=list().length;await userEvent.click(screen.getByRole('button',{name:'Load more activities'}));await waitFor(()=>expect(list().length).toBeGreaterThan(before));}
  await waitFor(()=>expect(screen.queryByRole('button',{name:'Load more activities'})).not.toBeInTheDocument());
 });
 it('registers from the overview card and shows the resulting status',async()=>{
  signInAs(STUDENT);renderWithProviders(<ActivityDiscoveryView />);
  const card=(await screen.findByRole('heading',{name:'Green Campus Cleanup'})).closest<HTMLElement>('[data-card]')!;
  await userEvent.click(within(card).getByRole('button',{name:/^Register/}));
  expect(await screen.findByRole('dialog',{name:'Confirm registration'})).toBeInTheDocument();
  await userEvent.click(screen.getByRole('dialog').querySelector('button:last-child')!);
  expect(await within(card).findByText('Your place is confirmed')).toBeInTheDocument();
  expect(readRegistrationDb().registrations.some(r=>r.activityId==='ACT-M01'&&r.status==='confirmed')).toBe(true);
 });
 it('shows a schedule conflict from the overview and registers only after acknowledgement',async()=>{
  signInAs(STUDENT);renderWithProviders(<ActivityDiscoveryView />);
  const card=(await screen.findByRole('heading',{name:'Hackathon Night'})).closest<HTMLElement>('[data-card]')!;
  await userEvent.click(await within(card).findByRole('button',{name:/^Register/}));
  await userEvent.click(within(await screen.findByRole('dialog',{name:'Confirm registration'})).getByRole('button',{name:'Register'}));
  const warning=await screen.findByText('Schedule conflict');
  expect(warning.closest('[role="status"]')).toHaveTextContent('Overlaps with');
  expect(readRegistrationDb().registrations.some(r=>r.activityId==='ACT-M06'&&r.userId==='user-001')).toBe(false);
  await userEvent.click(screen.getByRole('button',{name:'Register anyway'}));
  expect(await within(card).findByRole('link',{name:'View my registration'})).toBeInTheDocument();
  expect(readRegistrationDb().registrations.some(r=>r.activityId==='ACT-M06'&&r.userId==='user-001')).toBe(true);
 });
 it('shows retryable error and session-expired states on catalog and load-more failures',async()=>{
  signInAs(STUDENT);
  const spy=vi.spyOn(discoveryService,'listActivities')
   .mockRejectedValueOnce(new ApiError({status:503,code:'SERVICE_UNAVAILABLE'}))
   .mockResolvedValueOnce({items:[{
    id:'ACT-P1',title:'Page One Activity',category:'Volunteer',organization:'Youth Union',
    startsAt:'2026-12-10T02:00:00.000Z',endsAt:'2026-12-10T04:00:00.000Z',location:'Campus',sessionCount:1,
    capacity:20,confirmedCount:2,availableSeats:18,waitlistEnabled:false,waitlistCount:0,
    registrationOpensAt:'2026-12-01T00:00:00.000Z',registrationClosesAt:'2026-12-09T00:00:00.000Z',
    registrationState:'open',myRegistration:null,isFollowed:false,activityStatus:'published',
    semester:{id:1,name:'2026-2027/1'},topic:'a',score:null,
   }],hasMore:true})
   .mockRejectedValueOnce(new ApiError({status:401,code:'UNAUTHENTICATED'}));
  renderWithProviders(<ActivityDiscoveryView />);
  expect(await screen.findByText('Activities could not be loaded')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button',{name:'Try again'}));
  expect(await screen.findByRole('heading',{name:'Page One Activity'})).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button',{name:'Load more activities'}));
  expect(await screen.findByRole('status')).toHaveTextContent('Your session has expired. Please sign in again.');
  expect(screen.getByRole('heading',{name:'Page One Activity'})).toBeInTheDocument();
  expect(spy).toHaveBeenCalledTimes(3);
 });
 it('preserves follow state on error and lets closed activities only be unfollowed',async()=>{
  signInAs(STUDENT);
  const first=renderWithProviders(<ActivityDiscoveryView />);
  const openCard=(await screen.findByRole('heading',{name:'Green Campus Cleanup'})).closest<HTMLElement>('[data-card]')!;
  const followSpy=vi.spyOn(discoveryService,'setActivityFollow')
   .mockRejectedValueOnce(new ApiError({status:409,code:'ACTIVITY_CLOSED'}))
   .mockResolvedValue(undefined);
  await userEvent.click(await within(openCard).findByRole('button',{name:'Follow Green Campus Cleanup'}));
  expect(await screen.findByText('This activity can no longer be followed.')).toBeInTheDocument();
  expect(within(openCard).getByRole('button',{name:'Follow Green Campus Cleanup'})).toHaveAttribute('aria-pressed','false');

  const closedCard=screen.getByRole('heading',{name:'Orientation Week Support'}).closest<HTMLElement>('[data-card]')!;
  expect(within(closedCard).getByRole('button',{name:'Follow Orientation Week Support'})).toBeDisabled();
  first.unmount();

  followSpy.mockRestore();
  await discoveryService.setActivityFollow('ACT-M01',true);
  updateRegistrationDb(db=>{db.activities.find(a=>a.id==='ACT-M01')!.registrationClosesAt=new Date(Date.now()-60_000).toISOString();});
  renderWithProviders(<ActivityDiscoveryView />);
  const closedFollowed=(await screen.findByRole('heading',{name:'Green Campus Cleanup'})).closest<HTMLElement>('[data-card]')!;
  const followingBtn=await within(closedFollowed).findByRole('button',{name:'Following Green Campus Cleanup'});
  expect(followingBtn).toBeEnabled();
  await userEvent.click(followingBtn);
  expect(await within(closedFollowed).findByRole('button',{name:'Follow Green Campus Cleanup'})).toBeDisabled();
 });
 it('handles multi-session selection, waitlist confirmation, conflict dismissal and the hideClosed empty state',async()=>{
  signInAs(STUDENT);renderWithProviders(<ActivityDiscoveryView />);
  await screen.findByRole('heading',{name:'Green Campus Cleanup'});

  const multiCard=screen.getByRole('heading',{name:'Intro to Machine Learning Workshop'}).closest<HTMLElement>('[data-card]')!;
  await userEvent.click(await within(multiCard).findByRole('button',{name:/^Register/}));
  const multiDialog=await screen.findByRole('dialog',{name:'Confirm registration'});
  const confirmBtn=within(multiDialog).getByRole('button',{name:'Register'});
  expect(confirmBtn).toBeDisabled();
  const boxes=within(multiDialog).getAllByRole('checkbox');
  expect(boxes[2]).toBeDisabled();
  await userEvent.click(boxes[0]!);
  expect(confirmBtn).toBeEnabled();
  await userEvent.click(within(multiDialog).getByRole('button',{name:'Keep browsing'}));

  const fullCard=screen.getByRole('heading',{name:'Blood Donation Day'}).closest<HTMLElement>('[data-card]')!;
  await userEvent.click(within(fullCard).getByRole('button',{name:/^Join waitlist/}));
  expect(await screen.findByRole('dialog',{name:'Join waiting list?'})).toBeInTheDocument();
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:'Keep browsing'}));

  const conflictCard=screen.getByRole('heading',{name:'Hackathon Night'}).closest<HTMLElement>('[data-card]')!;
  await userEvent.click(within(conflictCard).getByRole('button',{name:/^Register/}));
  await userEvent.click(within(await screen.findByRole('dialog',{name:'Confirm registration'})).getByRole('button',{name:'Register'}));
  await screen.findByText('Schedule conflict');
  await userEvent.click(screen.getByRole('button',{name:"Don't register"}));
  expect(screen.queryByText('Schedule conflict')).not.toBeInTheDocument();

  const form=screen.getByRole('form',{name:'Activity filters'});
  await userEvent.type(within(form).getByRole('searchbox',{name:'Search title or organizer'}),'Orientation Week Support');
  await userEvent.click(within(form).getByRole('button',{name:'Search'}));
  await screen.findByRole('heading',{name:'Orientation Week Support'});
  await userEvent.click(screen.getByRole('switch',{name:'Hide closed registrations'}));
  expect(await screen.findByText('All matching activities have closed registration. Uncheck Hide closed registrations to see them.')).toBeInTheDocument();
  // The empty state's own button (the summary line has one too).
  await userEvent.click(screen.getAllByRole('button',{name:'Clear filters'}).at(-1)!);
  expect(await screen.findByRole('heading',{name:'Green Campus Cleanup'})).toBeInTheDocument();
 });
});

describe('Shared activity detail',()=>{
 it('keeps registration controls beside discovery facts and Follow',async()=>{
  signInAs(STUDENT);renderWithProviders(<ActivityRegistrationView activityId="ACT-M01" />);
  expect(await screen.findAllByText('Current semester')).toHaveLength(2);
  // The registration card loads after the facts, so wait for it instead of reading it right away.
  expect(await screen.findByRole('heading',{name:'Announcements'})).toBeInTheDocument();
  expect(within(await screen.findByRole('region',{name:'Registration'})).getByRole('button',{name:'Register now'})).toBeInTheDocument();
  expect(screen.queryByText('Published')).not.toBeInTheDocument();
  await userEvent.click(await screen.findByRole('button',{name:'Follow activity'}));
  expect(await screen.findByRole('button',{name:'Following'})).toHaveAttribute('aria-pressed','true');
  // The hero toggle reads the same state.
  expect(screen.getByRole('button',{name:'Following Green Campus Cleanup'})).toHaveAttribute('aria-pressed','true');
 });
 it('shows manager detail without student registration controls, with an Edit link when given one',async()=>{
  signInAs(MANAGER);renderWithProviders(<ActivityRegistrationView activityId="ACT-M01" backHref="/manager/activity-discovery" editHref="/manager/activities/ACT-M01" />);
  expect(await screen.findByRole('link',{name:'Edit'})).toHaveAttribute('href','/manager/activities/ACT-M01');
  expect(await screen.findAllByText('Current semester')).toHaveLength(2);
  expect(screen.queryByRole('button',{name:'Register now'})).not.toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Follow activity'})).not.toBeInTheDocument();
  expect(screen.getByRole('link',{name:'All activities'})).toHaveAttribute('href','/manager/activity-discovery');
 });
 it('keeps a previously published cancellation readable and allows only an existing Follow to be removed',async()=>{
  signInAs(STUDENT);
  const first=renderWithProviders(<ActivityRegistrationView activityId="ACT-M01" />);
  await userEvent.click(await screen.findByRole('button',{name:'Follow activity'}));
  expect(await screen.findByRole('button',{name:'Following'})).toBeInTheDocument();
  first.unmount();
  updateRegistrationDb(db=>{db.activities.find(a=>a.id==='ACT-M01')!.status='cancelled';});
  markMockActivityPreviouslyPublished('ACT-M01');
  renderWithProviders(<ActivityRegistrationView activityId="ACT-M01" />);
  expect(await screen.findByText('Cancelled')).toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Register now'})).not.toBeInTheDocument();
  const following=await screen.findByRole('button',{name:'Following Green Campus Cleanup'});
  expect(following).toBeEnabled();
  await userEvent.click(following);
  expect(await screen.findByText('Removed from followed activities.')).toBeInTheDocument();
  expect(screen.getByRole('button',{name:'Follow closed'})).toBeDisabled();
 });
 it('displays FR-004 detail fields, retries detail load errors, and handles detail follow failures',async()=>{
  signInAs(STUDENT);
  const longDescription='A'.repeat(260);
  const getSpy=vi.spyOn(registrationService,'getActivity')
   .mockRejectedValueOnce(new Error('network down'))
   .mockResolvedValueOnce({
    id:'ACT-DETAIL',title:'Policy Seminar',category:'Academic',organization:'FIT',
    startsAt:new Date('2026-12-10T02:00:00.000Z'),endsAt:new Date('2026-12-10T05:00:00.000Z'),
    location:null,sessionCount:2,capacity:null,confirmedCount:5,availableSeats:null,waitlistEnabled:false,waitlistCount:0,
    registrationOpensAt:new Date('2026-12-01T00:00:00.000Z'),registrationClosesAt:new Date('2026-12-09T00:00:00.000Z'),
    registrationState:'open',myRegistration:null,description:longDescription,descriptionDoc:null,eligibilityNotes:'Bring student card.',
    eligibleFaculties:[],eligible:true,hasSelectableSessions:true,minSessionsRequired:2,minAttendedSessions:2,
    cancellationDeadline:new Date('2026-12-07T00:00:00.000Z'),waitlistAvailable:false,activityStatus:'published',
    semester:{id:1,name:'2026-2027/1',startsAt:new Date('2026-09-01'),endsAt:new Date('2027-01-15')},
    semesters:[
     {id:1,name:'2026-2027/1',startsAt:new Date('2026-09-01'),endsAt:new Date('2027-01-15')},
     {id:2,name:'2026-2027/2',startsAt:new Date('2027-02-01'),endsAt:new Date('2027-06-15')},
    ],
    scoringSemester:{id:2,name:'2026-2027/2'},topic:'b',eligibleEnrollmentYears:[2024,2025],
    score:{basePoints:5,criterionId:'99',criterion:'Academic Research'},
    announcements:[{id:'ann-1',title:'Room update',body:'Join online.',publishedAt:new Date('2026-12-05T02:00:00.000Z')}],
    isFollowed:false,
    sessions:[
     {id:'s1',startsAt:new Date('2026-12-10T02:00:00.000Z'),endsAt:new Date('2026-12-10T04:00:00.000Z'),location:null,capacity:null,confirmedCount:2,isFull:false,accessMode:'online',accessLink:'https://meet.example.edu/1'},
     {id:'s2',startsAt:new Date('2026-12-11T02:00:00.000Z'),endsAt:new Date('2026-12-11T04:00:00.000Z'),location:'Room B201',capacity:30,confirmedCount:3,isFull:false,accessMode:'hybrid',accessLink:'https://meet.example.edu/2'},
    ],
   });
  vi.spyOn(discoveryService,'setActivityFollow').mockRejectedValueOnce(new ApiError({status:401,code:'UNAUTHENTICATED'}));

  renderWithProviders(<ActivityRegistrationView activityId="ACT-DETAIL" />);
  expect(await screen.findByText("We couldn't load this activity")).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button',{name:'Try again'}));

  expect(await screen.findByRole('heading',{name:'Policy Seminar'})).toBeInTheDocument();
  expect(getSpy).toHaveBeenCalledTimes(2);
  expect(screen.getByText('2024, 2025')).toBeInTheDocument();
  expect(screen.getByText('5 · Academic Research')).toBeInTheDocument();
  expect(screen.getByText('Attend at least 2 sessions')).toBeInTheDocument();
  expect(screen.getByText('Room update')).toBeInTheDocument();
  const joinLinks=screen.getAllByRole('link',{name:'Join online session'});
  expect(joinLinks[0]).toHaveAttribute('href','https://meet.example.edu/1');
  expect(joinLinks[0]).toHaveAttribute('target','_blank');
  expect(joinLinks[0]).toHaveAttribute('rel','noopener noreferrer');

  await userEvent.click(await screen.findByRole('button',{name:'Follow activity'}));
  expect(await screen.findByText('Your session has expired. Please sign in again.')).toBeInTheDocument();
  expect(screen.getByRole('button',{name:'Follow activity'})).toHaveAttribute('aria-pressed','false');
 });
});

describe('Activity cards',()=>{
 const card=(title:string)=>screen.getByRole('heading',{name:title}).closest<HTMLElement>('[data-card]')!;
 const showcase=async()=>{localStorage.setItem('myhcmus.activityShowcase','1');signInAs(STUDENT);const view=renderWithProviders(<ActivityDiscoveryView />);await screen.findByRole('heading',{name:'Open activity'});await screen.findAllByRole('link',{name:'View my registration'});return view;};
 afterEach(()=>localStorage.removeItem('myhcmus.activityShowcase'));
 it('shows one action and the right words for every state',async()=>{
  const {container}=await showcase();
  expect(within(card('Almost full activity')).getByText('Only 1 of 20 places left')).toBeInTheDocument();
  expect(within(card('Registered activity')).getByRole('link',{name:'View my registration'})).toBeInTheDocument();
  expect(within(card('Waitlisted activity')).getByText('You are on the waitlist')).toBeInTheDocument();
  expect(within(card('Pending approval activity')).getByText('Waiting for approval')).toBeInTheDocument();
  expect(within(card('Full activity')).getByRole('button',{name:'Full'})).toHaveAttribute('aria-disabled','true');
  expect(within(card('Closed activity')).getByRole('link',{name:'View details'})).toBeInTheDocument();
  expect(within(card('Past activity')).getByText('Completed · 24/30 joined')).toBeInTheDocument();
  expect(within(card('Unlimited activity')).getByText('No seat limit')).toBeInTheDocument();
  expect(within(card('Undated activity')).getByText('Date to be announced')).toBeInTheDocument();
  expect(within(card('Multi-session activity')).getByText('4 sessions')).toBeInTheDocument();
  expect(within(card('Activity seen by a non-student')).queryByRole('button',{name:/^Follow/})).not.toBeInTheDocument();
  await expectNoA11yViolations(container);
 });
 it('features the activity with the fewest places and does not repeat it',async()=>{
  await showcase();
  expect(card('Almost full activity')).toHaveAttribute('data-featured','true');
  expect(screen.getAllByRole('heading',{name:'Almost full activity'})).toHaveLength(1);
 });
 it('filters with chips, keeps them in the address and drops the featured card',async()=>{
  await showcase();
  expect(screen.queryByText(/Sorted by soonest/)).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('tab',{name:/^Registered/}));
  expect(screen.getByRole('tab',{name:/^Registered/})).toHaveAttribute('aria-selected','true');
  expect(screen.queryByText(/· Registered · Sorted by soonest/)).not.toBeInTheDocument();
  expect(screen.queryByRole('heading',{name:'Open activity'})).not.toBeInTheDocument();
  expect(card('Registered activity')).not.toHaveAttribute('data-featured');
  await waitFor(()=>expect(mockRouter.replace).toHaveBeenLastCalledWith(expect.stringContaining('status=registered'),{scroll:false}));
  await userEvent.click(screen.getByRole('button',{name:'Clear filters'}));
  expect(screen.getByRole('tab',{name:/^All activities/})).toHaveAttribute('aria-selected','true');
  expect(screen.getByRole('heading',{name:'Open activity'})).toBeInTheDocument();
 });
 it('uses compact rows on a phone: no view toggle, no featured card, filters in a sheet',async()=>{
  viewport(false);await showcase();
  expect(screen.getByRole('list',{name:'Activities'})).toHaveAttribute('data-view','compact');
  expect(screen.queryByRole('button',{name:'List view'})).not.toBeInTheDocument();
  expect(document.querySelector('[data-featured]')).toBeNull();
  await userEvent.click(screen.getByRole('button',{name:'Filters'}));
  expect(within(await screen.findByRole('dialog',{name:'Filters'})).getByRole('textbox',{name:'Faculty ID'})).toBeInTheDocument();
 });
});

describe('Search',()=>{
 it('searches with the Search button, not only with Enter',async()=>{
  signInAs(STUDENT);renderWithProviders(<ActivityDiscoveryView />);
  await screen.findByRole('heading',{name:'Green Campus Cleanup'});
  await userEvent.type(screen.getByRole('searchbox',{name:'Search title or organizer'}),'Hackathon');
  await userEvent.click(screen.getByRole('button',{name:'Search'}));
  expect(await screen.findByRole('heading',{name:'Hackathon Night'})).toBeInTheDocument();
  await waitFor(()=>expect(screen.queryByRole('heading',{name:'Green Campus Cleanup'})).not.toBeInTheDocument());
 });
});
