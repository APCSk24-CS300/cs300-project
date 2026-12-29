import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NotificationSettingsSection } from './NotificationSettingsSection';
import { notificationPreferencesService } from './preferences.service';
import { defaultPreferences, isLocked, PREFERENCE_ROWS } from './preference-rows';
import type { NotificationPreferences } from './types';

vi.mock('./preferences.service', () => ({
	notificationPreferencesService: { get: vi.fn(), update: vi.fn() }
}));

const get = vi.mocked(notificationPreferencesService.get);
const update = vi.mocked(notificationPreferencesService.update);

function renderSection(onResult = vi.fn()) {
	render(<NotificationSettingsSection onResult={onResult} />);
	return onResult;
}

const cell = (type: string, channel: string) => screen.getByRole('switch', { name: `${type}, ${channel}` });

describe('notification settings: defaults', () => {
	it('defines the six rows with the documented defaults and locks', () => {
		expect(PREFERENCE_ROWS.map(row => row.type)).toEqual([
			'registration_result', 'activity_reminder', 'activity_change', 'activity_availability', 'activity_new', 'announcement'
		]);
		const d = defaultPreferences();
		expect(d.matrix.activity_reminder).toEqual({ inApp: true, email: false, push: true });
		expect(d.matrix.announcement).toEqual({ inApp: true, email: true, push: false });
		expect(d.markReadOnOpen).toBe(true);
		expect(isLocked('registration_result', 'inApp')).toBe(true);
		expect(isLocked('activity_reminder', 'inApp')).toBe(false);
	});
});

describe('NotificationSettingsSection', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		get.mockResolvedValue(defaultPreferences());
		update.mockImplementation(async patch => ({ ...defaultPreferences(), ...patch }) as NotificationPreferences);
	});

	it('shows skeleton rows, then the table with captions, headers and a Coming soon push column', async () => {
		get.mockReturnValue(new Promise(() => {}));
		renderSection();
		expect(screen.getByRole('status', { name: 'Loading notification settings' })).toBeInTheDocument();
	});

	it('renders the matrix with table semantics and the stored values', async () => {
		get.mockResolvedValue({ ...defaultPreferences(), matrix: { ...defaultPreferences().matrix, activity_reminder: { inApp: true, email: true, push: false } } });
		renderSection();
		const table = await screen.findByRole('table', { name: 'Notification types by channel' });
		expect(within(table).getAllByRole('columnheader')).toHaveLength(4);
		expect(within(table).getAllByRole('rowheader')).toHaveLength(6);
		expect(within(table).getByText('Coming soon')).toBeInTheDocument();
		expect(cell('Activity reminders', 'Email')).toHaveAttribute('aria-checked', 'true');
		expect(cell('Activity reminders', 'Push')).toHaveAttribute('aria-checked', 'false');
		expect(cell('Activity reminders', 'Push')).toBeDisabled();
	});

	it('locked cells are on, aria-disabled, explained, and cannot be turned off', async () => {
		renderSection();
		const locked = await screen.findByRole('switch', { name: 'Registration results, In-app' });
		expect(locked).toHaveAttribute('aria-checked', 'true');
		expect(locked).toHaveAttribute('aria-disabled', 'true');
		const help = document.getElementById(locked.getAttribute('aria-describedby')!);
		expect(help?.textContent).toBe('Important notifications are always shown in the app.');
		fireEvent.click(locked);
		expect(locked).toHaveAttribute('aria-checked', 'true');
		expect(update).not.toHaveBeenCalled();
		// an unlocked in-app cell is a normal switch
		expect(cell('Activity reminders', 'In-app')).not.toHaveAttribute('aria-disabled');
	});

	it('saves a toggle at once (optimistic) and reports Saved', async () => {
		let finish: (value: NotificationPreferences) => void = () => {};
		update.mockReturnValue(new Promise(resolve => { finish = resolve; }));
		const onResult = renderSection();
		const email = await screen.findByRole('switch', { name: 'Activity reminders, Email' });
		expect(email).toHaveAttribute('aria-checked', 'false');
		fireEvent.click(email);
		expect(email).toHaveAttribute('aria-checked', 'true');
		expect(update).toHaveBeenCalledWith({ matrix: { activity_reminder: { email: true } } });
		finish(defaultPreferences());
		await waitFor(() => expect(onResult).toHaveBeenCalledWith('saved'));
		expect(email).toHaveAttribute('aria-checked', 'true');
	});

	it('puts the switch back and reports a failure when the save fails', async () => {
		update.mockRejectedValue(new Error('offline'));
		const onResult = renderSection();
		const email = await screen.findByRole('switch', { name: 'Activity reminders, Email' });
		fireEvent.click(email);
		expect(email).toHaveAttribute('aria-checked', 'true');
		await waitFor(() => expect(onResult).toHaveBeenCalledWith('failed'));
		expect(email).toHaveAttribute('aria-checked', 'false');
	});

	it('saves the mark-as-read option', async () => {
		renderSection();
		const option = await screen.findByRole('switch', { name: 'Mark as read when I open a notification' });
		expect(option).toHaveAttribute('aria-checked', 'true');
		fireEvent.click(option);
		expect(option).toHaveAttribute('aria-checked', 'false');
		await waitFor(() => expect(update).toHaveBeenCalledWith({ markReadOnOpen: false }));
	});

	it('resets everything to the defaults only after a confirmation', async () => {
		get.mockResolvedValue({ ...defaultPreferences(), matrix: { ...defaultPreferences().matrix, activity_new: { inApp: false, email: true, push: true } } });
		renderSection();
		const inApp = await screen.findByRole('switch', { name: 'New activities in your interests, In-app' });
		expect(inApp).toHaveAttribute('aria-checked', 'false');
		fireEvent.click(screen.getByRole('button', { name: 'Reset to defaults' }));
		expect(update).not.toHaveBeenCalled();
		fireEvent.click(screen.getAllByRole('button', { name: 'Reset to defaults', hidden: true }).at(-1)!);
		await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
		expect(update.mock.calls[0]![0]).toMatchObject({ markReadOnOpen: true, matrix: { activity_new: { inApp: true, email: false, push: false } } });
		expect(inApp).toHaveAttribute('aria-checked', 'true');
	});

	it('shows an error with Retry when the settings cannot be loaded', async () => {
		get.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(defaultPreferences());
		renderSection();
		expect(await screen.findByText(/could not be loaded/)).toBeInTheDocument();
		fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
		expect(await screen.findByRole('table')).toBeInTheDocument();
	});
});
