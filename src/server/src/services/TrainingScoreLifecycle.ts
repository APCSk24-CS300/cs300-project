import type { Pool, PoolClient } from 'pg';
import { withTransaction } from '../repositories/AdminAudit.ts';
import { bindTrainingScoreLifecycleScope } from '../repositories/PrivateScoringScope.ts';
import { ReferenceDataRepository } from '../repositories/ReferenceDataRepository.ts';
import { readDeclarativeWorkflowPolicy } from '../repositories/TrainingPolicyRepository.ts';
import { hasScoringRoutine } from '../repositories/ScoringInventory.ts';
import { calendarFor } from './referenceCalendar.ts';
import { readAuthoritativeTrainingScore } from './OwnedTrainingPolicyScore.ts';

async function resolveTrainingTerm(db: PoolClient, fact: { program: string; faculty: string; code: string }) {
	const code = /^([123])(\d{4})$/.exec(fact.code);
	if (!code) return null;
	const year = `${code[2]}-${Number(code[2])+1}`;
	const calendar = calendarFor(await ReferenceDataRepository.readResolutionData(db),fact.program,fact.faculty,year);
	const term = calendar?.terms.find(row => row.code === `HK${code[1]}` && row.type === 'regular' && row.conductEvaluated);
	return term?.termId && term.endDate && term.endDateConfirmed ? term.termId : null;
}

/** Called by the reference-data operator for one prospective, certified student-term. */
export async function pinTrainingScoreTerm(db: PoolClient, student: string, semester: number) {
	await db.query('SELECT pg_advisory_xact_lock(20261222,20)');
	const { rows: [pinned] } = await db.query<{ term_id: number }>(
		'SELECT term_id FROM "TrainingScoreStudentTerm" WHERE student_user_id=$1 AND semester_id=$2',[student,semester]);
	if (pinned) return pinned.term_id;
	const { rows: [fact] } = await db.query<{
		program: string; faculty: string; code: string; roster: number; roster_ref: string;
	}>(`SELECT st.program_id::text AS program, st.faculty_id AS faculty,
		btrim(s.quarter_academic_year) AS code,f.revision AS roster,f.source_ref AS roster_ref
		FROM "Student" st JOIN "StudentSemesterFaculty" f ON f.student_user_id=st.user_id AND f.faculty_id=st.faculty_id
		JOIN "Semester" s USING (semester_id)
		WHERE st.user_id=$1 AND s.semester_id=$2 AND st.program_id IS NOT NULL`,[student,semester]);
	const term = fact && await resolveTrainingTerm(db,fact);
	if (!term) return null;
	const { rows: [mapping] } = await db.query<{ status: string }>(
		'SELECT public.d2b_reconcile_mapping($1) AS status',[term]);
	if (mapping.status !== 'mapped') return null;
	const { rows: [result] } = await db.query<{ term_id: number }>(`
		INSERT INTO "TrainingScoreStudentTerm"
			(student_user_id,semester_id,term_id,faculty_id,academic_year,term_code,end_date,source)
		SELECT $1,$2,t.term_id,$4,y.code,t.code,t.end_date,
			jsonb_build_object('program',pc.program_id,'faculty',$4::text,'programCalendar',pc.program_calendar_id,
				'programCalendarRevision',pc.version,'calendar',c.calendar_id,'calendarRevision',c.version,
				'yearRevision',y.version,'termRevision',t.version,'rosterRevision',$6::integer,'rosterSource',$7::text)
		FROM "TermSemesterMapping" m JOIN "Term" t USING (term_id)
		JOIN "TermCalendar" c USING (calendar_id) JOIN "AcademicYear" y USING (academic_year_id)
		JOIN "ProgramCalendar" pc USING (calendar_id,academic_year_id)
		WHERE (m.term_id,m.semester_id)=($3,$2) AND pc.program_id=$5
			AND (pc.faculty_id=$4 OR pc.faculty_id IS NULL)
		ORDER BY pc.faculty_id IS NULL LIMIT 1 RETURNING term_id`,
		[student,semester,term,fact.faculty,fact.program,fact.roster,fact.roster_ref]);
	return result?.term_id ?? null;
}

type Subject = { student: string; semester: number };
const batchSize = 20;
type FinalInventory = {
	deadline: string | null;
	assessment: { verified_at: string } | null;
	requests: { ready: boolean }[];
	activities: { ready: boolean }[];
};
type LifecycleAdvance =
	| 'contended' | 'scope_unavailable' | 'term_unavailable' | 'storage_unavailable' | 'binding_unavailable'
	| 'inventory_unavailable' | 'assessment_unavailable' | 'evaluation_unavailable' | 'preliminary_published'
	| 'finalization_not_requested' | 'evaluation_incomplete' | 'final_readiness_incomplete' | 'already_finalized'
	| 'final_scope_unavailable' | 'final_published' | 'final_publication_not_applied';

async function ensureProspectiveTerm(db: PoolClient, { student,semester }: Subject) {
	const { rows:[fact] } = await db.query<{
		term: number | null; program: string; faculty: string; code: string;
	}>('SELECT * FROM public.p1_term_context($1,$2)',[student,semester]);
	if (!fact || fact.term !== null) return fact?.term ?? null;
	const term = await resolveTrainingTerm(db,fact);
	if (!term) return null;
	const { rows:[pinned] } = await db.query<{ term: number | null }>(
		'SELECT public.p1_pin_term($1,$2,$3) AS term',[student,semester,term]);
	return pinned.term;
}

export async function advanceTrainingScoreLifecycle(pool: Pick<Pool,'connect'>, { student,semester }: Subject, finalize = false): Promise<LifecycleAdvance> {
	return withTransaction(pool,async db => {
		await db.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
		await db.query("SET LOCAL lock_timeout='250ms'");
		await db.query("SET LOCAL statement_timeout='10s'");
		const { rows: [barrier] } = await db.query<{ held: boolean }>(
			'SELECT pg_try_advisory_xact_lock(20261222,20) AS held');
		if (!barrier.held) return 'contended';
		if (!await bindTrainingScoreLifecycleScope(db,{
			operation:'lifecycle_subject',student,semester:String(semester),
		})) return 'scope_unavailable';
		const completeStorage = await hasScoringRoutine(db,'public.p1_term_context(text,integer)');
		if (completeStorage && !await ensureProspectiveTerm(db,{ student,semester })) return 'term_unavailable';
		if (finalize && !completeStorage) return 'storage_unavailable';
		const binding = await readDeclarativeWorkflowPolicy(db,String(semester));
		if (binding?.kind !== 'resolved') return 'binding_unavailable';
		const { rows: [inventory] } = await db.query<{ source: {
			requests: unknown; activities: unknown; assessment: string | null; incompleteApprovals: number;
		} | null }>(
			'SELECT public.d2b_request_inventory($1,$2) AS source',[student,semester]);
		if (!inventory.source || inventory.source.incompleteApprovals !== 0 ||
			!Array.isArray(inventory.source.requests) || !Array.isArray(inventory.source.activities)) return 'inventory_unavailable';
		const { rows: [assessment] } = await db.query<{ visible: boolean }>(`SELECT EXISTS (
			SELECT FROM "TrainingAssessmentContext" WHERE student_user_id=$1 AND semester_id=$2
				AND verified_at=$3::timestamptz) AS visible`,[student,semester,inventory.source.assessment]);
		if (inventory.source.assessment !== null && !assessment.visible) return 'assessment_unavailable';
		const evaluated = await readAuthoritativeTrainingScore(db,student,String(semester));
		const { summary,items } = evaluated;
		if (evaluated.profile !== 'declarative' || ['unavailable','integrity_exception'].includes(summary.status)) return 'evaluation_unavailable';
		const { rows:[publication] } = await db.query<{ published: boolean }>('SELECT public.d2b_publish_preliminary($1,$2,$3,$4,$5,$6) AS published',[
			student,semester,binding.compiled.digest,summary,JSON.stringify(items),
			{ binding:binding.binding, ...inventory.source, coverage:summary.reasonCodes,
				evaluationRevision:evaluated.evaluationRevision, contributions:items.map(row => row.contributionId) },
		]);
		if (publication.published) return 'preliminary_published';
		if (!finalize) return 'finalization_not_requested';
		if (!evaluated.evaluationRevision || (summary.status !== 'available' && summary.status !== 'not_assessed')) {
			return 'evaluation_incomplete';
		}
		const { rows:[ready] } = await db.query<{
			inventory: FinalInventory | { alreadyFinalized: true } | null; tick: Date; assessmentMatches: boolean;
		}>(`
			SELECT inventory,statement_timestamp() AS tick,exists (
				SELECT FROM "TrainingAssessmentContext" WHERE (student_user_id,semester_id)=($1,$2)
					AND verified_at=(inventory#>>'{assessment,verified_at}')::timestamptz
			) AS "assessmentMatches" FROM (SELECT public.p1_ready_subject($1,$2) AS inventory) readiness`,[student,semester]);
		const final = ready.inventory;
		if (final && 'alreadyFinalized' in final) return 'already_finalized';
		if (!final?.deadline || Date.parse(final.deadline) > ready.tick.getTime() || !ready.assessmentMatches ||
			final.requests.some(request => !request.ready) || final.activities.some(activity => !activity.ready)) return 'final_readiness_incomplete';
		if (!await bindTrainingScoreLifecycleScope(db,{ operation:'lifecycle_finalize',student,semester:String(semester) })) {
			return 'final_scope_unavailable';
		}
		const { rows:[result] } = await db.query<{ published: boolean }>('SELECT public.p1_publish_final($1,$2,$3,$4,$5,$6,$7,$8) AS published',[
			student,semester,binding.compiled.digest,summary,JSON.stringify(items),final,evaluated.evaluationRevision,
			JSON.stringify(evaluated.evaluationProvenance),
		]);
		return result.published ? 'final_published' : 'final_publication_not_applied';
	});
}

export function publishTrainingScorePreliminary(pool: Pick<Pool,'connect'>, subject: Subject) {
	return advanceTrainingScoreLifecycle(pool,subject);
}

/** Keyset traversal visits held subjects again on the next pass without starving later subjects. */
export function startTrainingScoreLifecycle(pool: Pick<Pool,'connect'>, intervalMs = 30_000, finalize = false) {
	let cursor: Subject | undefined;
	let running = false, stopped = false;
	const run = async () => {
		if (running || stopped) return;
		running = true;
		try {
			const subjects = await withTransaction(pool, async db => {
				await db.query("SET LOCAL statement_timeout='10s'");
				if (!await bindTrainingScoreLifecycleScope(db,{ operation:'lifecycle_scan' })) return [];
				if (await hasScoringRoutine(db,'public.p1_candidates(text,integer,integer,boolean)')) {
					return (await db.query<Subject>('SELECT * FROM public.p1_candidates($1,$2,$3,$4)',
						[cursor?.student ?? null,cursor?.semester ?? null,batchSize,finalize])).rows;
				}
				return finalize ? [] : (await db.query<Subject>('SELECT * FROM public.d2b_due_subjects($1,$2,$3)',
					[cursor?.student ?? null,cursor?.semester ?? null,batchSize])).rows;
			});
			for (const subject of subjects) {
				if (stopped) break;
				cursor = subject;
				try { await advanceTrainingScoreLifecycle(pool,subject,finalize); }
				catch (error) {
					console.error('[TRAINING SCORE] Lifecycle update failed', error instanceof Error ? error.name : 'unknown');
				}
			}
			if (subjects.length < batchSize) cursor = undefined;
		} catch (error) {
			console.error('[TRAINING SCORE] Candidate scan failed', error instanceof Error ? error.name : 'unknown');
		} finally {
			running = false;
		}
	};
	const firstSweep = run();
	const timer = setInterval(() => void run(),intervalMs);
	timer.unref();
	return Object.assign(() => { stopped = true; clearInterval(timer); }, { firstSweep });
}
