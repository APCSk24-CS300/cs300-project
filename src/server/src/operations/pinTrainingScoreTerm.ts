import pg from 'pg';
import { withTransaction } from '../repositories/AdminAudit.ts';
import { pinTrainingScoreTerm } from '../services/TrainingScoreLifecycle.ts';

const [student, semesterText, ...extra] = process.argv.slice(2);
const semester = Number(semesterText);
if (!student || !/^[1-9]\d*$/.test(semesterText ?? '') || semester > 2147483647 || extra.length) {
	throw new Error('Usage: pinTrainingScoreTerm.ts <student> <semester-id>');
}
const pool = new pg.Pool();
try {
	const term = await withTransaction(pool,db => pinTrainingScoreTerm(db,student,semester));
	if (term === null) throw new Error('No confirmed applicable Term with a unique scoring Semester and certified roster');
	console.log(term);
} finally {
	await pool.end();
}
