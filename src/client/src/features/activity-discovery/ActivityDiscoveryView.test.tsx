import {beforeEach,describe,expect,it} from 'vitest';
import {screen,waitFor,within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {ActivityDiscoveryView} from './ActivityDiscoveryView';
import {ActivityRegistrationView} from '@/features/registrations/components/ActivityRegistrationView';
import {readRegistrationDb,resetRegistrationDb,updateRegistrationDb} from '@/mocks/db/registration-store';
import {markMockActivityPreviouslyPublished,resetActivityDiscoveryFollows,setMockDiscoveryCapacity} from '@/mocks/handlers/activity-discovery';
import {expectNoA11yViolations,renderWithProviders,signInAs} from '../../../tests/test-utils';
const STUDENT='student1@example.invalid'; const MANAGER='manager1@example.invalid';
beforeEach(()=>{resetRegistrationDb();resetActivityDiscoveryFollows();});
describe('Activity Discovery',()=>{
 it('combines filters, clears them and shows an empty state',async()=>{
  signInAs(STUDENT);const {container}=renderWithProviders(<ActivityDiscoveryView />);
  const form=screen.getByRole('form',{name:'Activity filters'});
  await screen.findByRole('heading',{name:'Green Campus Cleanup'});
  const activity=readRegistrationDb().activities.find(a=>a.id==='ACT-M01')!;
  expect(within(form).getByText('More filters').closest('details')).not.toHaveAttribute('open');
  await userEvent.click(within(form).getByText('More filters'));
  await userEvent.type(within(form).getByRole('textbox',{name:'Search title or organizer'}),'Green');
  await userEvent.type(within(form).getByRole('textbox',{name:'Faculty ID'}),'120');
  await userEvent.type(within(form).getByRole('textbox',{name:'Location'}),'Linh Trung');
  await userEvent.click(within(within(form).getByRole('group',{name:'Topic'})).getByRole('checkbox',{name:'A'}));
  await userEvent.click(within(within(form).getByRole('group',{name:'Score criterion'})).getByRole('checkbox',{name:'Community Service'}));
  await userEvent.click(within(within(form).getByRole('group',{name:'Registration status'})).getByRole('checkbox',{name:'Open'}));
  await userEvent.type(within(form).getByLabelText('Session date'),activity.sessions[0]!.startsAt.slice(0,10));
  await userEvent.click(within(form).getByRole('button',{name:'Apply filters'}));
  expect(await screen.findByRole('heading',{name:'Green Campus Cleanup'})).toBeInTheDocument();
  expect(screen.queryByText('Published')).not.toBeInTheDocument();
  await userEvent.clear(within(form).getByRole('textbox',{name:'Search title or organizer'}));
  await userEvent.type(within(form).getByRole('textbox',{name:'Search title or organizer'}),'No such activity');
  await userEvent.click(within(form).getByRole('button',{name:'Apply filters'}));
  expect(await screen.findByText('No activities match')).toBeInTheDocument();
  await userEvent.click(within(form).getByRole('button',{name:'Clear'}));
  expect(await screen.findByRole('heading',{name:'Green Campus Cleanup'})).toBeInTheDocument();
  await expectNoA11yViolations(container);
 });
 it('renders unlimited capacity and excludes cancelled activities from the catalog',async()=>{
  setMockDiscoveryCapacity('ACT-M01',null);
  updateRegistrationDb(db=>{db.activities.find(a=>a.id==='ACT-M03')!.status='cancelled';});
  signInAs(STUDENT);renderWithProviders(<ActivityDiscoveryView />);
  const heading=await screen.findByRole('heading',{name:'Green Campus Cleanup'});
  const card=heading.closest('li')!;
  expect(within(card).getByText('Unlimited')).toBeInTheDocument();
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
  await userEvent.click(screen.getByRole('checkbox',{name:'Hide closed registrations'}));
  expect(screen.queryByRole('heading',{name:'Ngày hội Nhiếp ảnh'})).not.toBeInTheDocument();
  expect(screen.getByRole('heading',{name:'Green Campus Cleanup'})).toBeInTheDocument();
 });
 it('matches Vietnamese titles when accents are omitted',async()=>{
  signInAs(STUDENT);renderWithProviders(<ActivityDiscoveryView />);
  const form=screen.getByRole('form',{name:'Activity filters'});
  await screen.findByRole('heading',{name:'Ngày hội Nhiếp ảnh'});
  await userEvent.type(within(form).getByRole('textbox',{name:'Search title or organizer'}),'Ngay hoi Nhiep anh');
  await userEvent.click(within(form).getByRole('button',{name:'Apply filters'}));
  expect(await screen.findByRole('heading',{name:'Ngày hội Nhiếp ảnh'})).toBeInTheDocument();
 });
 it('shows field feedback and retains valid selections after an invalid filter',async()=>{
  signInAs(STUDENT);renderWithProviders(<ActivityDiscoveryView />);
  const form=screen.getByRole('form',{name:'Activity filters'});
  await screen.findByRole('heading',{name:'Green Campus Cleanup'});
  await userEvent.click(within(form).getByText('More filters'));
  await userEvent.type(within(form).getByRole('textbox',{name:'Search title or organizer'}),'Green');
  await userEvent.type(within(form).getByRole('textbox',{name:'Faculty ID'}),'bad!');
  await userEvent.click(within(form).getByRole('button',{name:'Apply filters'}));
  expect(await screen.findByText('Choose a valid identifier')).toBeInTheDocument();
  expect(within(form).getByRole('textbox',{name:'Search title or organizer'})).toHaveValue('Green');
 });
 it('lets a student follow without registering and gives a manager a read-only catalog',async()=>{
  signInAs(STUDENT);const student=renderWithProviders(<ActivityDiscoveryView />);
  await screen.findByRole('heading',{name:'Green Campus Cleanup'});
  const card=screen.getByRole('heading',{name:'Green Campus Cleanup'}).closest('li')!;
  const before=readRegistrationDb().registrations.length;
  await userEvent.click(within(card).getByRole('button',{name:'Follow activity'}));
  expect(await within(card).findByRole('button',{name:'Following'})).toBeInTheDocument();
  expect(within(card).getByRole('button',{name:'Following'})).toHaveClass('bg-primary');
  expect(readRegistrationDb().registrations).toHaveLength(before);
  student.unmount();const reloaded=renderWithProviders(<ActivityDiscoveryView />);
  const saved=await screen.findByRole('heading',{name:'Green Campus Cleanup'});
  expect(within(saved.closest('li')!).getByRole('button',{name:'Following'})).toBeInTheDocument();
  reloaded.unmount();signInAs(MANAGER);renderWithProviders(<ActivityDiscoveryView />);
  expect(await screen.findByRole('heading',{name:'Green Campus Cleanup'})).toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Follow activity'})).not.toBeInTheDocument();
 });
 it('links a manager to the discovery detail without any three-dots menu',async()=>{
  signInAs(MANAGER);renderWithProviders(<ActivityDiscoveryView />);
  const card=(await screen.findByRole('heading',{name:'Green Campus Cleanup'})).closest('li')!;
  expect(within(card).queryByRole('button',{name:/Actions for/})).not.toBeInTheDocument();
  expect(within(card).getByRole('link',{name:'Green Campus Cleanup'}).getAttribute('href')).toMatch(/^\/manager\/activity-discovery\/.+/);
 });
 it('shows one page of activities and loads the next on request',async()=>{
  updateRegistrationDb(db=>{const base=db.activities.find(x=>x.status==='published')!;for(let n=0;n<14;n++)db.activities.push({...base,id:`PAGED-${n}`,title:`Paged activity ${String(n).padStart(2,'0')}`});});
  signInAs(STUDENT);renderWithProviders(<ActivityDiscoveryView />);
  await screen.findByRole('list',{name:'Activities'});
  const list=()=>within(screen.getByRole('list',{name:'Activities'})).getAllByRole('listitem').filter(li=>li.querySelector('h2'));
  expect(list()).toHaveLength(12);
  await userEvent.click(screen.getByRole('button',{name:'Load more activities'}));
  await waitFor(()=>expect(list().length).toBeGreaterThan(12));
  for(let guard=0;guard<5&&screen.queryByRole('button',{name:'Load more activities'});guard++){const before=list().length;await userEvent.click(screen.getByRole('button',{name:'Load more activities'}));await waitFor(()=>expect(list().length).toBeGreaterThan(before));}
  await waitFor(()=>expect(screen.queryByRole('button',{name:'Load more activities'})).not.toBeInTheDocument());
 });
 it('registers from the overview card and shows the resulting status',async()=>{
  signInAs(STUDENT);renderWithProviders(<ActivityDiscoveryView />);
  const card=(await screen.findByRole('heading',{name:'Green Campus Cleanup'})).closest('li')!;
  await userEvent.click(await within(card).findByRole('button', { name: 'Register' }));
  expect(await screen.findByRole('dialog',{name:'Confirm registration'})).toBeInTheDocument();
  await userEvent.click(screen.getByRole('dialog').querySelector('button:last-child')!);
  expect(await within(card).findByText('Confirmed')).toBeInTheDocument();
  expect(readRegistrationDb().registrations.some(r=>r.activityId==='ACT-M01'&&r.status==='confirmed')).toBe(true);
 });
 it('shows a schedule conflict from the overview and registers only after acknowledgement',async()=>{
  signInAs(STUDENT);renderWithProviders(<ActivityDiscoveryView />);
  const card=(await screen.findByRole('heading',{name:'Hackathon Night'})).closest('li')!;
  await userEvent.click(await within(card).findByRole('button', { name: 'Register' }));
  await userEvent.click(within(await screen.findByRole('dialog',{name:'Confirm registration'})).getByRole('button',{name:'Register'}));
  const warning=await screen.findByText('Schedule conflict');
  expect(warning.closest('[role="status"]')).toHaveTextContent('Overlaps with');
  expect(readRegistrationDb().registrations.some(r=>r.activityId==='ACT-M06'&&r.userId==='user-001')).toBe(false);
  await userEvent.click(screen.getByRole('button',{name:'Register anyway'}));
  expect(await within(card).findByRole('button',{name:'Registered'})).toBeDisabled();
  expect(readRegistrationDb().registrations.some(r=>r.activityId==='ACT-M06'&&r.userId==='user-001')).toBe(true);
 });
});

describe('Shared activity detail',()=>{
 it('keeps registration controls beside discovery facts and Follow',async()=>{
  signInAs(STUDENT);renderWithProviders(<ActivityRegistrationView activityId="ACT-M01" />);
  expect(await screen.findAllByText('Current semester')).toHaveLength(2);
  expect(screen.getByRole('heading',{name:'Announcements'})).toBeInTheDocument();
  expect(screen.getByRole('button',{name:'Register'})).toBeInTheDocument();
  expect(screen.queryByText('Published')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button',{name:'Follow activity'}));
  expect(await screen.findByRole('button',{name:'Following'})).toBeInTheDocument();
 });
 it('shows manager detail without student registration controls, with an Edit link when given one',async()=>{
  signInAs(MANAGER);renderWithProviders(<ActivityRegistrationView activityId="ACT-M01" backHref="/manager/activity-discovery" editHref="/manager/activities/ACT-M01" />);
  expect(await screen.findByRole('link',{name:'Edit'})).toHaveAttribute('href','/manager/activities/ACT-M01');
  expect(await screen.findAllByText('Current semester')).toHaveLength(2);
  expect(screen.queryByRole('button',{name:'Register'})).not.toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Follow activity'})).not.toBeInTheDocument();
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
  expect(screen.queryByRole('button',{name:'Register'})).not.toBeInTheDocument();
  const following=await screen.findByRole('button',{name:'Following'});
  expect(following).toBeEnabled();
  await userEvent.click(following);
  expect(await screen.findByText('Removed from followed activities.')).toBeInTheDocument();
  expect(screen.getByRole('button',{name:'Follow closed'})).toBeDisabled();
 });
});
