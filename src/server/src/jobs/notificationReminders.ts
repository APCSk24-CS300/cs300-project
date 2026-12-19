import type { NotificationService } from '../services/NotificationService.ts';

/** Sweeps the exact next 72-hour window and relies on recipient event keys for repeat safety. */
export function startNotificationReminderJob(service: NotificationService, intervalMs = 10 * 60_000): () => void {
	let running = false;
	const run = async () => {
		if (running) return;
		running = true;
		try {
			await service.queueDueActivityReminders();
		} catch (error) {
			console.error(`[NOTIFICATION] ${new Date().toISOString()} kind=reminder_sweep_failed`, error);
		} finally {
			running = false;
		}
	};
	void run();
	const timer = setInterval(() => void run(), intervalMs);
	timer.unref();
	return () => clearInterval(timer);
}
