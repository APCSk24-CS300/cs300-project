import {beforeEach,describe,expect,it} from 'vitest';
import {screen,within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {ActivityDiscoveryView} from './ActivityDiscoveryView';
import {ActivityRegistrationView} from '@/features/registrations/components/ActivityRegistrationView';
import {readRegistrationDb,resetRegistrationDb} from '@/mocks/db/registration-store';
import {resetActivityDiscoveryFollows} from '@/mocks/handlers/activity-discovery';
import {expectNoA11yViolations,renderWithProviders,signInAs} from '../../../tests/test-utils';
const STUDENT='student1@example.invalid'; const MANAGER='manager1@example.invalid';
beforeEach(()=>{resetRegistrationDb();resetActivityDiscoveryFollows();});
describe('Activity Discovery',()=>{
 it('combines filters, clears them and shows an empty state',async()=>{
  signInAs(STUDENT);const {container}=renderWithProviders(<ActivityDiscoveryView />);
  const form=screen.getByRole('form',{name:'Activity filters'});
  await screen.findByRole('heading',{name:'Green Campus Cleanup'});
  const activity=readRegistrationDb().activities.find(a=>a.id==='ACT-M01')!;
  await userEvent.type(within(form).getByRole('textbox',{name:'Search title or organizer'}),'Green');
  await userEvent.type(within(form).getByRole('textbox',{name:'Faculty ID'}),'120');
  await userEvent.type(within(form).getByRole('textbox',{name:'Location'}),'Linh Trung');
  await userEvent.selectOptions(within(form).getByRole('combobox',{name:'Topic'}),'A');
  await userEvent.type(within(form).getByRole('textbox',{name:'Score criterion ID'}),'99');
  await userEvent.selectOptions(within(form).getByRole('combobox',{name:'Registration status'}),'open');
  await userEvent.type(within(form).getByLabelText('Session date'),activity.sessions[0]!.startsAt.slice(0,10));
  await userEvent.click(within(form).getByRole('button',{name:'Apply filters'}));
  expect(await screen.findByRole('heading',{name:'Green Campus Cleanup'})).toBeInTheDocument();
  await userEvent.clear(within(form).getByRole('textbox',{name:'Search title or organizer'}));
  await userEvent.type(within(form).getByRole('textbox',{name:'Search title or organizer'}),'No such activity');
  await userEvent.click(within(form).getByRole('button',{name:'Apply filters'}));
  expect(await screen.findByText('No activities match')).toBeInTheDocument();
  await userEvent.click(within(form).getByRole('button',{name:'Clear'}));
  expect(await screen.findByRole('heading',{name:'Green Campus Cleanup'})).toBeInTheDocument();
  await expectNoA11yViolations(container);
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
  await userEvent.click(within(card).getByRole('button',{name:'Follow'}));
  expect(await within(card).findByRole('button',{name:'Following'})).toBeInTheDocument();
  expect(readRegistrationDb().registrations).toHaveLength(before);
  student.unmount();const reloaded=renderWithProviders(<ActivityDiscoveryView />);
  const saved=await screen.findByRole('heading',{name:'Green Campus Cleanup'});
  expect(within(saved.closest('li')!).getByRole('button',{name:'Following'})).toBeInTheDocument();
  reloaded.unmount();signInAs(MANAGER);renderWithProviders(<ActivityDiscoveryView />);
  expect(await screen.findByRole('heading',{name:'Green Campus Cleanup'})).toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Follow'})).not.toBeInTheDocument();
 });
});

describe('Shared activity detail',()=>{
 it('keeps registration controls beside discovery facts and Follow',async()=>{
  signInAs(STUDENT);renderWithProviders(<ActivityRegistrationView activityId="ACT-M01" />);
  expect(await screen.findByText('Current semester')).toBeInTheDocument();
  expect(screen.getByRole('heading',{name:'Announcements'})).toBeInTheDocument();
  expect(screen.getByRole('button',{name:'Register'})).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button',{name:'Follow activity'}));
  expect(await screen.findByRole('button',{name:'Following'})).toBeInTheDocument();
 });
 it('shows manager detail without student registration controls',async()=>{
  signInAs(MANAGER);renderWithProviders(<ActivityRegistrationView activityId="ACT-M01" />);
  expect(await screen.findByText('Current semester')).toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Register'})).not.toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Follow activity'})).not.toBeInTheDocument();
 });
});
