import {beforeEach,describe,expect,it} from 'vitest';
import {screen,within} from '@testing-library/react';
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
  await userEvent.selectOptions(within(form).getByRole('combobox',{name:'Topic'}),'a');
  await userEvent.selectOptions(within(form).getByRole('combobox',{name:'Score criterion'}),'99');
  await userEvent.selectOptions(within(form).getByRole('combobox',{name:'Registration status'}),'open');
  await userEvent.type(within(form).getByLabelText('Session date'),activity.sessions[0]!.startsAt.slice(0,10));
  await userEvent.click(within(form).getByRole('button',{name:'Apply filters'}));
  expect(await screen.findByRole('heading',{name:'Green Campus Cleanup'})).toBeInTheDocument();
  expect(screen.getByText('Published')).toBeInTheDocument();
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
  expect(readRegistrationDb().registrations).toHaveLength(before);
  student.unmount();const reloaded=renderWithProviders(<ActivityDiscoveryView />);
  const saved=await screen.findByRole('heading',{name:'Green Campus Cleanup'});
  expect(within(saved.closest('li')!).getByRole('button',{name:'Following'})).toBeInTheDocument();
  reloaded.unmount();signInAs(MANAGER);renderWithProviders(<ActivityDiscoveryView />);
  expect(await screen.findByRole('heading',{name:'Green Campus Cleanup'})).toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Follow activity'})).not.toBeInTheDocument();
 });
 it('registers from the overview card and shows the resulting status',async()=>{
  signInAs(STUDENT);renderWithProviders(<ActivityDiscoveryView />);
  const card=(await screen.findByRole('heading',{name:'Green Campus Cleanup'})).closest('li')!;
  await userEvent.click(within(card).getByRole('button',{name:'Register'}));
  expect(await screen.findByRole('dialog',{name:'Confirm registration'})).toBeInTheDocument();
  await userEvent.click(screen.getByRole('dialog').querySelector('button:last-child')!);
  expect(await within(card).findByText('Confirmed')).toBeInTheDocument();
  expect(readRegistrationDb().registrations.some(r=>r.activityId==='ACT-M01'&&r.status==='confirmed')).toBe(true);
 });
});

describe('Shared activity detail',()=>{
 it('keeps registration controls beside discovery facts and Follow',async()=>{
  signInAs(STUDENT);renderWithProviders(<ActivityRegistrationView activityId="ACT-M01" />);
  expect(await screen.findAllByText('Current semester')).toHaveLength(2);
  expect(screen.getByRole('heading',{name:'Announcements'})).toBeInTheDocument();
  expect(screen.getByRole('button',{name:'Register'})).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button',{name:'Follow activity'}));
  expect(await screen.findByRole('button',{name:'Following'})).toBeInTheDocument();
 });
 it('shows manager detail without student registration controls',async()=>{
  signInAs(MANAGER);renderWithProviders(<ActivityRegistrationView activityId="ACT-M01" />);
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
