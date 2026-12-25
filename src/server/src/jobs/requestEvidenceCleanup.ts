import type { Pool } from 'pg';

/** Calls the bounded database routine without granting the worker access to evidence bytes. */
export function startRequestEvidenceCleanup(pool: Pick<Pool,'query'>, intervalMs = 60_000) {
	let stopped = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const run = async () => {
		try {
			const { rows:[capability] } = await pool.query<{ available: boolean }>(`
				SELECT coalesce(has_function_privilege(to_regprocedure('public.phase_c_clean_expired_evidence(integer)'),'EXECUTE'),false) AS available`);
			if (capability?.available === true) await pool.query('SELECT public.phase_c_clean_expired_evidence(100)');
		} catch (error) {
			console.error('[REQUESTS] Evidence cleanup failed', error instanceof Error ? error.name : 'unknown');
		} finally {
			if (!stopped) {
				timer = setTimeout(() => void run(),intervalMs);
				timer.unref();
			}
		}
	};
	void run();
	return () => { stopped = true; clearTimeout(timer); };
}
