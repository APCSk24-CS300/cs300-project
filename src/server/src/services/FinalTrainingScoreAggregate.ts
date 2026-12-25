/** Calendar rows come from the caller's certified student curriculum, including expected unmapped terms. */
export type ConductCalendarTerm = {
	termRef: string;
	academicYear: string;
	kind: 'HK1' | 'HK2' | 'HK3' | 'HE';
	applicability: 'applicable' | 'not_applicable' | 'unknown';
	semesterId: string | null;
	timing: 'ended' | 'ongoing' | 'upcoming' | 'unknown';
};

type ScoreScale = { ref: string; minimum: number; maximum: number };
type FinalSemesterResult = { semesterId: string } & (
	{ status:'assessed'; total:number; scale:ScoreScale } |
	{ status:'not_assessed' | 'unavailable' }
);
type Coverage = 'assessed' | 'not_assessed' | 'ended_pending' | 'missing_term' | 'unavailable' | 'ongoing' | 'upcoming';

/** Supply one student's calendar and effective final results. Live score summaries are not inputs. */
export function aggregateFinalTrainingScores(input: {
	calendar: 'verified' | 'incomplete' | 'unavailable';
	terms: readonly ConductCalendarTerm[];
	results: readonly FinalSemesterResult[];
}, scope: { kind:'year'; academicYear:string } | { kind:'degree' }) {
	const refs = new Set<string>();
	const mappings = new Set<string>();
	const ambiguousRefs = new Set<string>();
	const ambiguousMappings = new Set<string>();
	for (const term of input.terms) {
		if (refs.has(term.termRef)) ambiguousRefs.add(term.termRef);
		refs.add(term.termRef);
		if (term.semesterId) {
			if (mappings.has(term.semesterId)) ambiguousMappings.add(term.semesterId);
			mappings.add(term.semesterId);
		}
	}
	const results = new Map<string,FinalSemesterResult | null>();
	for (const row of input.results) results.set(row.semesterId, results.has(row.semesterId) ? null : row);

	let count = 0;
	let sum = 0n;
	let scale: ScoreScale | undefined;
	let incompatibleScale = false;
	const coverage = input.terms.flatMap(term => {
		if (term.kind === 'HE' || term.applicability === 'not_applicable' ||
			scope.kind === 'year' && term.academicYear !== scope.academicYear) return [];
		const { semesterId, termRef } = term;
		const row = (status: Coverage) => [{ termRef, semesterId, status }];
		if (!semesterId) return row('missing_term');
		if (input.calendar === 'unavailable' || !termRef || ambiguousRefs.has(termRef) || ambiguousMappings.has(semesterId) ||
			term.applicability === 'unknown' || term.timing === 'unknown') return row('unavailable');
		if (term.timing !== 'ended') return row(term.timing);
		const result = results.get(semesterId);
		if (result === undefined) return row('ended_pending');
		if (result === null || result.status === 'unavailable') return row('unavailable');
		if (result.status === 'not_assessed') return row('not_assessed');
		if (result.status !== 'assessed') return row('unavailable');
		const { total, scale: current } = result;
		if (!current.ref || ![total,current.minimum,current.maximum].every(Number.isSafeInteger) ||
			current.minimum >= current.maximum || total < current.minimum || total > current.maximum) return row('unavailable');
		scale ??= current;
		incompatibleScale ||= current.ref !== scale.ref || current.minimum !== scale.minimum || current.maximum !== scale.maximum;
		count++;
		sum += BigInt(total);
		return row('assessed');
	});
	const complete = input.calendar === 'verified' && !incompatibleScale &&
		coverage.every(term => term.status === 'assessed' || term.status === 'not_assessed');
	const mean = count && !incompatibleScale ? { numerator:sum,denominator:BigInt(count) } : null;
	return { mean, scale:incompatibleScale ? null : scale ?? null, coverage, assessedSemesters:count,
		status:incompatibleScale || input.calendar === 'unavailable' ? 'unavailable' as const
			: !complete ? 'incomplete' as const : mean ? 'complete' as const : 'no_assessed_terms' as const,
		reason:incompatibleScale ? 'incompatible_scales' as const : null };
}
