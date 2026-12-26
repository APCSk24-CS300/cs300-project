/** Display metadata only. Regular conduct Semester codes follow d2b_mapping_candidates:
 * HK1/HK2/HK3 + the first academic-year year. Never use this helper to authorize
 * scoring, resolve a current term, or replace the protected Term mapping.
 * Legacy quarter rows retain the existing August-based date fallback.
 */
export function semesterReferenceAcademicYear(code: string, startsOn: string): string {
	const regular = /^[123]([0-9]{4})$/.exec(code.trim());
	const year = regular ? Number(regular[1]) :
		Number(startsOn.slice(0, 4)) - (Number(startsOn.slice(5, 7)) < 8 ? 1 : 0);
	return `${year}-${year + 1}`;
}
