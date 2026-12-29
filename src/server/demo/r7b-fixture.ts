import assert from 'node:assert/strict';
import type { PoolClient } from 'pg';
import { ReferenceDataRepository } from '../src/repositories/ReferenceDataRepository.ts';
import { calendarFor, termsAt, vnDay } from '../src/services/referenceCalendar.ts';
import { pinTrainingScoreTerm } from '../src/services/TrainingScoreLifecycle.ts';
import type { compileTrainingPolicy } from '../src/services/TrainingPolicyCompiler.ts';
import { seedSyntheticDb03Projections } from '../tests/helpers/declarativeScoreSeed.ts';

type Policy = Extract<ReturnType<typeof compileTrainingPolicy>, { status: 'valid' }>;
export const admin = 'SEED-ADMIN';
export const student = 'SEED-STUDENT-3';
export const faculty = 'SEED-FAC-MCS';
export const activityManager = 'SEED-MANAGER';
export const requestManager = 'r7b-reviewer';
export const donation = '4.2.blood-donation';
export const prize = '5.2.other-prize';
export const achievement = '5.3.team-or-award';
export const termIds = ['847201', '847202', '847203'] as const;
export const activities = { base: 'R7B-DONATION-1', prize: 'R7B-PRIZE-1', appeal: 'R7B-DONATION-2',
	live: 'R7B-PRIZE-3', unbound: 'R7B-UNBOUND' } as const;

type Term = { id: string; registration: string; opens: string; closes: string;
	start: string; finish: string; completed: string; boundAt: string; activityPublishedAt: string };

const insertTables = ['TrainingPolicy', 'TrainingPolicySection', 'TrainingPolicyRule', 'SemesterTrainingPolicy', 'AuditLog'];
const aclTables = [...insertTables, 'Semester', 'AuditLog_audit_id_seq'];

async function publicationPrivileges(db: PoolClient) {
	const relations = await db.query(`
		SELECT c.relname, c.relacl, c.relrowsecurity, c.relforcerowsecurity,
			(SELECT jsonb_agg(jsonb_build_array(a.attname,a.attacl) ORDER BY a.attnum)
			 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attacl IS NOT NULL) AS columns,
			(SELECT jsonb_agg(to_jsonb(p) ORDER BY p.policyname) FROM pg_policies p
			 WHERE p.schemaname='public' AND p.tablename=c.relname) AS policies
		FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
		WHERE n.nspname='public' AND c.relname=ANY($1) ORDER BY c.relname`, [aclTables]);
	assert.equal(relations.rowCount, aclTables.length);
	const { rows } = await db.query(`
		SELECT pg_has_role('app_runtime','training_policy_publisher','MEMBER') AS runtime_member,
			EXISTS (SELECT FROM pg_auth_members WHERE 'training_policy_publisher'::regrole::oid IN (roleid,member)) AS publisher_member,
			EXISTS (SELECT FROM pg_roles WHERE rolname='training_policy_publisher'
				AND (rolcanlogin OR rolsuper OR rolbypassrls OR rolinherit)) AS publisher_unrestricted`);
	assert.deepEqual(rows, [{ runtime_member: false, publisher_member: false, publisher_unrestricted: false }]);
	return relations.rows;
}

async function provisionPublisher(db: PoolClient) {
	for (const table of insertTables) {
		await db.query(`GRANT INSERT ON "${table}" TO training_policy_publisher;
			CREATE POLICY r7b_fixture_insert ON "${table}" FOR INSERT TO training_policy_publisher WITH CHECK (true)`);
	}
	await db.query(`GRANT SELECT (definition) ON "TrainingPolicy" TO training_policy_publisher;
		GRANT UPDATE (semester_id) ON "Semester" TO training_policy_publisher;
		CREATE POLICY r7b_fixture_lock ON "Semester" FOR UPDATE TO training_policy_publisher USING (true) WITH CHECK (false);
		GRANT USAGE ON SEQUENCE "AuditLog_audit_id_seq" TO training_policy_publisher`);
}

async function restorePublisher(db: PoolClient) {
	for (const table of insertTables) {
		await db.query(`DROP POLICY r7b_fixture_insert ON "${table}";
			REVOKE INSERT ON "${table}" FROM training_policy_publisher`);
	}
	await db.query(`REVOKE SELECT (definition) ON "TrainingPolicy" FROM training_policy_publisher;
		REVOKE UPDATE (semester_id) ON "Semester" FROM training_policy_publisher;
		DROP POLICY r7b_fixture_lock ON "Semester";
		REVOKE USAGE ON SEQUENCE "AuditLog_audit_id_seq" FROM training_policy_publisher`);
}

// Manual fixture uses the seeded reference calendar, never a future year with past dates.
// Canonical Semester date windows use one representative calendar, not a union of different
// program date windows. Term remains authoritative for per-student timing and finalization.
async function createManualCalendar(db: PoolClient) {
	const { rows: [program] } = await db.query<{ id: string }>(`SELECT program_id::text AS id FROM "Program" WHERE code='TT'`);
	assert.ok(program?.id, 'Missing seeded TT program');
	const data = await ReferenceDataRepository.readResolutionData(db);
	const day = vnDay(new Date());
	const context = { programId: program.id, facultyId: faculty };
	const current = termsAt(data, day, context).filter(({ term }) => term.type === 'regular' && term.conductEvaluated);
	assert.equal(current.length, 1, 'Expected one current TT conduct term');
	assert.ok(current[0].term.endDateConfirmed && current[0].term.endDate, 'Current demo term must support lifecycle');
	const previous = data.years.flatMap(year => {
		const calendar = calendarFor(data, program.id, faculty, year.code);
		return (calendar?.terms ?? []).filter(term => term.type === 'regular' && term.conductEvaluated &&
			term.endDateConfirmed && term.endDate && term.endDate < day).map(term => ({ calendar: calendar!, term }));
	}).sort((a,b) => a.term.startDate.localeCompare(b.term.startDate)).slice(-2);
	assert.equal(previous.length, 2, 'Expected two ended TT conduct terms');
	const chosen = [...previous, current[0]];
	const codeOf = (row: typeof chosen[number]) => row.term.code.slice(2) + row.calendar.academicYearCode.slice(0,4);
	const fixed = new Map(chosen.map((row,i) => [codeOf(row), Number(termIds[i])]));
	assert.equal(fixed.size, 3);
	await db.query(`INSERT INTO "Semester" (semester_id,quarter_academic_year,starts_at,ends_at)
		VALUES (20201,'12020','2020-09-01','2021-01-31') ON CONFLICT (semester_id) DO NOTHING`);
	// Choose known dated reference terms; prefer the selected student's calendar, then
	// confirmed dates. Do not edit Term or confirm pending calendar dates.
	const candidates = data.calendars.filter(c => c.isActive).flatMap(calendar => calendar.terms
		.filter(term => term.type === 'regular' && term.conductEvaluated && term.endDate)
		.map(term => ({ calendar, term })));
	const codes = [...new Set(candidates.map(codeOf))].sort();
	for (const code of codes) {
		const group = candidates.filter(row => codeOf(row) === code);
		const preferred = group.find(row => row.calendar.calendarId === calendarFor(data, program.id, faculty, row.calendar.academicYearCode)?.calendarId && row.term.endDateConfirmed)
			?? group.find(row => row.term.endDateConfirmed) ?? group[0];
		const id = fixed.get(code) ?? 850000 + Number(code.slice(1))*10 + Number(code[0]);
		const existing = await db.query<{ id: number }>(`SELECT semester_id AS id FROM "Semester" WHERE btrim(quarter_academic_year)=$1`,[code]);
		assert.ok(existing.rowCount === 0, `Unexpected existing canonical Semester ${code} in fresh fixture`);
		await db.query(`INSERT INTO "Semester"(semester_id,quarter_academic_year,starts_at,ends_at) VALUES ($1,$2,$3,$4)`,
			[id,code,preferred.term.startDate,preferred.term.endDate]);
	}
	const { rows: allTerms } = await db.query<{ id: number }>(`SELECT t.term_id AS id FROM "Term" t JOIN "TermCalendar" c USING(calendar_id)
		WHERE c.is_active AND t.type='regular' AND t.conduct_evaluated AND t.code IN ('HK1','HK2','HK3') ORDER BY t.term_id`);
	for (const { id } of allTerms) {
		const { rows: [mapping] } = await db.query<{ status: string }>('SELECT public.d2b_reconcile_mapping($1) AS status',[id]);
		assert.equal(mapping.status,'mapped',`Unresolved calendar Term ${id}`);
	}
	const academicYear = current[0].calendar.academicYearCode;
	await db.query(`UPDATE "Student" SET program_id=$2,enrollment_year=$3 WHERE user_id=$1 AND faculty_id=$4`,
		[student,program.id,Number(previous[0].calendar.academicYearCode.slice(0,4))-1,faculty]).then(r=>assert.equal(r.rowCount,1));
	console.log('MANUAL_CALENDAR',JSON.stringify({academicYear, day, mappedTerms:allTerms.length, canonicalSemesters:codes.length,
		selected:chosen.map((row,i)=>({semesterId:termIds[i],code:codeOf(row),termId:row.term.termId,start:row.term.startDate,end:row.term.endDate}))}));
	return academicYear;
}

async function createCalendar(db: PoolClient, elapsed: boolean, manual: boolean) {
	let academicYear: string;
	if (manual) {
		academicYear = await createManualCalendar(db);
	} else {
	// Use a distinct synthetic calendar label. The actual dates are relative to the local database clock.
	const { rows: [{ year }] } = await db.query<{ year: number }>(`
		SELECT y AS year FROM generate_series(extract(year FROM current_date)::int,
			extract(year FROM current_date)::int + 5) y
		WHERE NOT EXISTS (SELECT FROM "AcademicYear" a WHERE left(a.code,4)=y::text)
			AND NOT EXISTS (SELECT FROM "Semester" s WHERE right(btrim(s.quarter_academic_year),4)=y::text)
		ORDER BY y LIMIT 1`);
	academicYear = `${year}-${year + 1}`;
	const { rows: [{ id: yearId }] } = await db.query(`INSERT INTO "AcademicYear"(code,start_date,end_date)
		VALUES ($1,CURRENT_DATE-210,CURRENT_DATE+100) RETURNING academic_year_id AS id`, [academicYear]);
	const { rows: [{ id: calendar }] } = await db.query(`
		INSERT INTO "TermCalendar"(academic_year_id,code,name_vi,name_en,source_note)
		VALUES ($1,'R7B_DEMO','R7B synthetic','R7B synthetic','Date-relative disposable fixture') RETURNING calendar_id AS id`, [yearId]);
	const { rows: [{ id: program }] } = await db.query(`
		INSERT INTO "Program"(code,name_vi,name_en,program_group)
		VALUES ('R7B_DEMO','R7B synthetic','R7B synthetic','dai_tra') RETURNING program_id AS id`);
	await db.query(`UPDATE "Student" SET program_id=$2,enrollment_year=$3 WHERE user_id=$1 AND faculty_id=$4`,
		[student, program, year - 1, faculty]).then(result => assert.equal(result.rowCount, 1));
	await db.query('INSERT INTO "ProgramCalendar"(program_id,academic_year_id,calendar_id) VALUES ($1,$2,$3)', [program, yearId, calendar]);
	await db.query(`INSERT INTO "Semester" (semester_id,quarter_academic_year,starts_at,ends_at)
		VALUES (20201,'12020','2020-09-01','2021-01-31') ON CONFLICT (semester_id) DO NOTHING`);
	await db.query(`INSERT INTO "Semester" (semester_id,quarter_academic_year,starts_at,ends_at)
		SELECT semester,ordinality||$2::text,CURRENT_DATE+offsets.start_day,CURRENT_DATE+offsets.end_day
		FROM unnest($1::int[]) WITH ORDINALITY AS ids(semester,ordinality)
		JOIN (VALUES (1,-210,-126),(2,-125,CASE WHEN $3 THEN -41 ELSE -11 END),
			(3,CASE WHEN $3 THEN -40 ELSE -10 END,100)) offsets(n,start_day,end_day) ON n=ordinality`, [termIds, year, elapsed]);
	await db.query(`INSERT INTO "Term"(calendar_id,code,term_order,type,name_vi,name_en,start_date,end_date,conduct_evaluated)
		SELECT $1,'HK'||left(quarter_academic_year,1),left(quarter_academic_year,1)::int,'regular',
			'HK'||left(quarter_academic_year,1),'HK'||left(quarter_academic_year,1),starts_at,ends_at,true
		FROM "Semester" WHERE semester_id=ANY($2::int[])`, [calendar, termIds]);
	}
	await db.query(`INSERT INTO "StudentSemesterFaculty"
		(student_user_id,semester_id,faculty_id,source_ref,certified_by_user_id,certified_at)
		SELECT $1,semester_id,$2,'r7b-synthetic-roster',$3,(starts_at+1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
		FROM "Semester" WHERE semester_id=ANY($4::int[])`, [student, faculty, admin, termIds]);
	for (const id of termIds) assert.ok(await pinTrainingScoreTerm(db, student, Number(id)), `Unresolved term ${id}`);
	await db.query(`INSERT INTO "TrainingAssessmentContext"
		(student_user_id,semester_id,discipline,disability,suspended,expelled,evidence_ref,verified_by_user_id,verified_at)
		SELECT $1,semester_id,'none',false,false,false,'r7b-synthetic-assessment',$2,
			(starts_at+2)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
		FROM "Semester" WHERE semester_id=ANY($3::int[])`, [student, activityManager, termIds]);
	const { rows: terms } = await db.query<Term>(`
		SELECT semester_id::text AS id,
			((starts_at+3)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')::text AS opens,
			((starts_at+4)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')::text AS registration,
			((starts_at+5)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')::text AS closes,
			((starts_at+6)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')::text AS start,
			(((starts_at+6)::timestamp + interval '3 hours') AT TIME ZONE 'Asia/Ho_Chi_Minh')::text AS finish,
			((starts_at+7)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')::text AS completed,
			to_char(((starts_at-1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'UTC',
				'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "boundAt",
			((starts_at+2)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')::text AS "activityPublishedAt"
		FROM "Semester" WHERE semester_id=ANY($1::int[]) ORDER BY starts_at`, [termIds]);
	return { terms, academicYear };
}

async function publishCatalogue(db: PoolClient, compiled: Policy, terms: Term[]) {
	const { rows: [{ published, approved }] } = await db.query(`SELECT
		to_char(((starts_at-1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS published,
		to_char(((starts_at-2)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS approved
		FROM "Semester" WHERE semester_id=$1`, [compiled.scope.effectiveFromSemesterId]);
	const receipt = {
		policyKey: compiled.policyKey, schemaVersion: compiled.schemaVersion, evaluator: compiled.evaluator,
		canonicalization: compiled.canonicalization, packageDigest: compiled.digest, ...compiled.scope,
		publicationRef: 'r7b-synthetic-d4-publication', approvalRef: 'r7b-synthetic-d4-approval',
		approvalAuthorityRef: 'r7b-disposable-fixture', approvedByUserId: admin, publishedByUserId: admin,
		publishedAt: published as string, approvedAt: approved as string,
	};
	await db.query('SET LOCAL ROLE training_policy_publisher');
	await db.query('INSERT INTO "TrainingPolicy"(policy_key,definition,publication_receipt,created_at) VALUES ($1,$2,$3,$4)',
		[receipt.policyKey, compiled.canonicalPackage.definition, receipt, receipt.publishedAt]);
	for (const section of compiled.canonicalPackage.sections) {
		await db.query('INSERT INTO "TrainingPolicySection"(policy_key,section_key,category,storage_profile) VALUES ($1,$2,$3,1)',
			[receipt.policyKey, section.sectionKey, section.category]);
	}
	for (const rule of compiled.canonicalPackage.rules) {
		await db.query('INSERT INTO "TrainingPolicyRule"(policy_key,rule_key,section_key,metadata) VALUES ($1,$2,$3,$4)',
			[receipt.policyKey, rule.ruleKey, rule.sectionKey, rule.metadata]);
	}
	await db.query(`INSERT INTO "AuditLog"(actor_user_id,entity_type,entity_id,action,reason,after_values,occurred_at)
		VALUES ($1,'TrainingPolicy',$2,'training_policy.catalogue_publish_v1','Synthetic R7B fixture',$3,$4)`,
		[admin, receipt.policyKey, receipt, receipt.publishedAt]);
	await db.query('RESET ROLE');
	const policies = [];
	for (const term of terms) {
		const binding = {
			semesterId: term.id, policyKey: receipt.policyKey, interpretationRevision: receipt.evaluator,
			packageDigest: receipt.packageDigest, populationRef: receipt.populationRef, publicationRef: receipt.publicationRef,
			approvalRef: receipt.approvalRef, approvedByUserId: admin, assignedByUserId: admin,
			bindingRef: `r7b-synthetic-binding-${term.id}`, mode: 'prospective',
		};
		const projections = await seedSyntheticDb03Projections(db, { compiled, binding }, term.boundAt);
		await db.query('SET LOCAL ROLE training_policy_publisher');
		await db.query(`INSERT INTO "SemesterTrainingPolicy"(semester_id,policy_key,interpretation_revision,approved_by_user_id,
			approval_ref,publication_ref,approved_at,published_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
			[term.id, receipt.policyKey, receipt.evaluator, admin, binding.approvalRef, binding.bindingRef, receipt.approvedAt, term.boundAt]);
		await db.query(`INSERT INTO "AuditLog"(actor_user_id,entity_type,entity_id,action,reason,after_values,occurred_at)
			VALUES ($1,'SemesterTrainingPolicy',$2,'training_policy.semester_bind_v1','Synthetic R7B fixture',
				jsonb_build_object('binding',$3::jsonb || jsonb_build_object('boundAt',$4::timestamptz)),$4)`,
			[admin, term.id, { ...binding, db03Projections: projections }, term.boundAt]);
		await db.query('RESET ROLE');
		policies.push({ ...term, ...receipt, binding, projections });
	}
	return policies;
}
export type DemoPolicy = Awaited<ReturnType<typeof publishCatalogue>>[number];

async function seedActivity(db: PoolClient, policy: DemoPolicy, id: string, baseRule?: string) {
	const activity = await db.query(`INSERT INTO "Activity"(activity_id,organization_id,title,category_id,
		semester_id,scoring_semester_id,capacity,registration_opens_at,registration_closes_at,status,created_by_user_id,min_attended_sessions,created_at)
		SELECT $1,seed.organization_id,$1,seed.category_id,$2,$2,10,$4,$5,'completed',$3,1,$6::timestamptz-interval '1 day'
		FROM "Activity" seed JOIN "OrganizationMember" m USING (organization_id)
		WHERE m.user_id=$3 AND m.scope_level IS NOT NULL AND m.starts_at<=now() AND (m.ends_at IS NULL OR m.ends_at>now())
		ORDER BY seed.activity_id LIMIT 1`, [id, policy.id, activityManager, policy.opens, policy.closes, policy.activityPublishedAt]);
	assert.equal(activity.rowCount, 1);
	await db.query('INSERT INTO "ActivityManage"(activity_id,user_id) VALUES ($1,$2)', [id, activityManager]);
	const { rows: [{ schedule }] } = await db.query(`INSERT INTO "ActivitySchedule"
		(activity_id,starts_at,ends_at,location,is_mandatory)
		VALUES ($1,$2,$3,'Synthetic demo',true) RETURNING schedule_id AS schedule`, [id, policy.start, policy.finish]);
	const { rows: [{ registration }] } = await db.query(`INSERT INTO "Registration"
		(activity_id,user_id,attempt_number,status,registered_at,confirmed_at)
		VALUES ($1,$2,1,'confirmed',$3,$3) RETURNING registration_id::text AS registration`, [id, student, policy.registration]);
	await db.query('INSERT INTO "RegistrationSession"(registration_id,activity_id,schedule_id) VALUES ($1,$2,$3)', [registration, id, schedule]);
	await db.query('INSERT INTO "AttendanceList"(activity_id,schedule_id,is_saved,revision) VALUES ($1,$2,true,1)', [id, schedule]);
	await db.query(`INSERT INTO "AttendanceListMember"(activity_id,schedule_id,registration_id,student_id)
		VALUES ($1,$2,$3,$4)`, [id, schedule, registration, student]);
	await db.query(`INSERT INTO "AuditLog"(actor_user_id,entity_type,entity_id,action,reason,before_values,after_values,occurred_at)
		VALUES ($1,'Activity',$2,'activity.transition','Synthetic R7B completion','{"status":"ongoing"}',$3,$4)`,
		[activityManager, id, { status: 'completed', completedAt: new Date(policy.completed).toISOString() }, policy.completed]);
	if (id === activities.unbound) return String(registration);
	const tuple = policy.projections.find(item => item.ruleKey === baseRule);
	if (baseRule) assert.ok(tuple);
	if (tuple) await db.query('INSERT INTO "ActivityScore" VALUES ($1,$2,$3)', [id, tuple.policyVersionId, 10]);
	await db.query(`INSERT INTO "ActivityTrainingPolicy"(activity_id,semester_id,policy_key,interpretation_revision,mode,
		base_rule_key,criterion_id,policy_version_id,approved_by_user_id,approval_ref,publication_ref,approved_at,published_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$1||'-fixture-binding',$11,$12)`,
		[id, policy.id, policy.policyKey, policy.evaluator, baseRule ? 'required_numeric_base' : 'participation_only',
			baseRule ?? null, tuple?.criterionId ?? null, tuple?.policyVersionId ?? null, activityManager,
			tuple?.approvalRef ?? policy.approvalRef, policy.activityPublishedAt, policy.activityPublishedAt]);
	return String(registration);
}

export async function seedFixture(db: PoolClient, compiled: Policy, elapsed: boolean, manual = false) {
	await db.query("SET LOCAL TIME ZONE 'UTC'");
	const baseline = await publicationPrivileges(db);
	const { terms, academicYear } = await createCalendar(db, elapsed, manual);
	await provisionPublisher(db);
	const policies = await publishCatalogue(db, compiled, terms);
	await db.query('SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED');
	await restorePublisher(db);
	assert.deepEqual(await publicationPrivileges(db), baseline, 'Publisher ACL/RLS restoration differs from baseline');
	console.log('PUBLISHER baseline ACL, column ACL, RLS policies and role state restored inside transaction');
	const { rows: [{ office }] } = await db.query(`INSERT INTO "Organization"(name,type)
		VALUES ('R7B synthetic Student Affairs','student_affairs_office') RETURNING organization_id::text AS office`);
	await db.query(`INSERT INTO "User"(user_id,email,password_hash,full_name,is_active,must_change_password)
		VALUES ($1,'r7b-reviewer@example.invalid','unused','R7B synthetic reviewer',true,false)`, [requestManager]);
	await db.query('INSERT INTO "Manager"(user_id) VALUES ($1)', [requestManager]);
	await db.query(`INSERT INTO "UserRole"(user_id,role_id,granted_by_user_id)
		SELECT $1,role_id,$2 FROM "Role" WHERE code='manager'`, [requestManager, admin]);
	await db.query(`INSERT INTO "OrganizationMember"(organization_id,user_id,responsibility,starts_at)
		VALUES ($1,$2,'R7B synthetic reviewer',now()-interval '1 day')`, [office, requestManager]);
	await db.query(`INSERT INTO "UserPermission"(user_id,permission_id,granted_by_user_id)
		SELECT g.actor,p.permission_id,$4 FROM (VALUES
			($1::text,'attendance.record'),($1,'score.submit'),($1,'appeal.review'),
			($2,'score.submit'),($2,'appeal.review'),($3,'score.read_own'),($3,'appeal.submit')) g(actor,code)
		JOIN "Permission" p USING (code) ON CONFLICT DO NOTHING`, [activityManager, requestManager, student, admin]);
	const registrations = {
		live: await seedActivity(db, policies[2], activities.live),
		...(!elapsed && {
			base: await seedActivity(db, policies[0], activities.base, donation),
			prize: await seedActivity(db, policies[0], activities.prize),
			appeal: await seedActivity(db, policies[1], activities.appeal, donation),
			unbound: await seedActivity(db, policies[2], activities.unbound),
		}),
	};
	if (manual) {
		const draft = await db.query(`INSERT INTO "Activity"(activity_id,organization_id,title,description,category_id,semester_id,scoring_semester_id,
			capacity,registration_opens_at,registration_closes_at,status,created_by_user_id,min_attended_sessions)
			SELECT 'R7B-PUBLISH-DRAFT',organization_id,'R7B - Publish scoring demo','Synthetic draft for explicit participation criterion selection',
				category_id,semester_id,scoring_semester_id,20,now()+interval '1 hour',now()+interval '1 day','draft',$1,1
			FROM "Activity" WHERE activity_id=$2`,[activityManager,activities.live]);
		assert.equal(draft.rowCount,1);
		await db.query(`INSERT INTO "ActivityManage"(activity_id,user_id) VALUES ('R7B-PUBLISH-DRAFT',$1)`,[activityManager]);
		await db.query(`INSERT INTO "ActivitySchedule"(activity_id,starts_at,ends_at,location,is_mandatory)
			VALUES ('R7B-PUBLISH-DRAFT',now()+interval '2 days',now()+interval '2 days 2 hours','Synthetic demo',true)`);
		console.log('MANUAL_PUBLISH_DRAFT=R7B-PUBLISH-DRAFT (not published; readiness to verify in UC18)');
	}
	const { rows: [{ category }] } = await db.query(`SELECT category_id::text AS category FROM "Activity" WHERE activity_id=$1`, [activities.live]);
	return { policies, academicYear, registrations, office: String(office), category: String(category) };
}
export type DemoFixture = Awaited<ReturnType<typeof seedFixture>>;
