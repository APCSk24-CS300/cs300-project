import type { Pool } from 'pg';
import { ManagerActivityRepository } from '../repositories/ManagerActivityRepository.ts';

export function startActivityCompletion(pool: Pool, intervalMs = 30_000) {
	const activities = new ManagerActivityRepository(pool);
	let cursor = '';
	let running = false;
	async function sweep() {
		if (running) return;
		running = true;
		try {
			cursor = await activities.completeElapsed(cursor);
		} catch (error) {
			console.error('[ACTIVITY] Completion scan failed', error instanceof Error ? error.name : 'unknown');
		} finally {
			running = false;
		}
	}
	void sweep();
	const timer = setInterval(sweep, intervalMs);
	timer.unref();
	return () => clearInterval(timer);
}
