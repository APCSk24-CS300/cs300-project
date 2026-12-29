import type { NotificationService } from '../services/NotificationService.ts';
import type { Pool } from 'pg';
import { ParticipationNoticeService, verificationNoticeCreator } from '../services/ParticipationNoticeService.ts';
import { hasVerificationNoticeStorage } from '../repositories/ParticipationNoticeRepository.ts';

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

/** Advance one bounded page per tick. A finished cycle starts again at the beginning. */
export function startParticipationNoticeJob(service: Pick<ParticipationNoticeService, 'runBatch'>,
	intervalMs = 60_000, limit = 100): () => Promise<void> {
	let after: string | null = null;
	let active: Promise<void> | undefined;
	const run = () => {
		if (active) return;
		active = service.runBatch(after, limit).then(batch => {
			after = batch.next;
			const failures = batch.results.filter(row => row.state === 'failed').length;
			if (failures) console.error('[NOTIFICATION] Verification notice activities failed', failures);
		}).catch(error => {
			console.error('[NOTIFICATION] Verification notice sweep failed', error instanceof Error ? error.name : 'unknown');
		}).finally(() => { active = undefined; });
	};
	run();
	const timer = setInterval(run, intervalMs);
	timer.unref();
	return async () => {
		clearInterval(timer);
		await active;
	};
}

export async function startRuntimeParticipationNotices(pool: Pool, verifiedRestrictedRuntime: boolean,
	intervalMs?: number, limit?: number) {
	if (!verifiedRestrictedRuntime) return;
	const available = await hasVerificationNoticeStorage(pool).catch(error => {
		console.error('[NOTIFICATION] Verification notice capability check failed', error instanceof Error ? error.name : 'unknown');
		return false;
	});
	if (!available) {
		console.error('[NOTIFICATION] Verification notice storage is unavailable to the restricted runtime');
		return;
	}
	return startParticipationNoticeJob(new ParticipationNoticeService(pool, verificationNoticeCreator), intervalMs, limit);
}
