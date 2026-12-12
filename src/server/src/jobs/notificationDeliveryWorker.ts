import type { NotificationService } from '../services/NotificationService.ts';

/** Polls the durable email outbox; source transactions never wait for the external provider. */
export function startNotificationDeliveryWorker(service: NotificationService, intervalMs = 30_000): () => void {
	let running = false;
	const run = async () => {
		if (running) return;
		running = true;
		try {
			await service.processPendingEmailDeliveries(100);
		} catch (error) {
			console.error(`[NOTIFICATION] ${new Date().toISOString()} kind=email_worker_failed`, error);
		} finally {
			running = false;
		}
	};
	void run();
	const timer = setInterval(() => void run(), intervalMs);
	timer.unref();
	return () => clearInterval(timer);
}
