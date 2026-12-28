import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { Pool } from 'pg';
import { resolveScoringTerm, vnDay } from '../../src/services/referenceCalendar.ts';

// specs/011 against a database migrated to d3.2-v15 (db/migrate.sh), with the seed accounts of db/seed.sql:
//   REFDATA_OWNER_URL=postgres://postgres:…@127.0.0.1:55432/myHCMUS REFDATA_RUNTIME_URL=postgres://app_runtime:…@127.0.0.1:55432/myHCMUS
const ownerUrl = process.env.REFDATA_OWNER_URL;
const runtimeUrl = process.env.REFDATA_RUNTIME_URL;

test('admin reference data, lookups, scoring term and rooms over HTTP on PostgreSQL', { skip: !ownerUrl || !runtimeUrl }, async t => {
	const runtime = new URL(runtimeUrl!);
	Object.assign(process.env, {
		JWT_SECRET: 'refdata-pg-secret', DB_HOST: runtime.hostname, DB_PORT: runtime.port, DB_NAME: runtime.pathname.slice(1),
		DB_USER: decodeURIComponent(runtime.username), DB_PASSWORD: decodeURIComponent(runtime.password), DB_SSL: 'false'
	});
	const jwt = (await import('jsonwebtoken')).default;
	const { createApp } = await import('../../src/app.ts');
	const DbConnection = (await import('../../src/connections/db.ts')).default;
	const { ReferenceDataRepository } = await import('../../src/repositories/ReferenceDataRepository.ts');
	const owner = new Pool({ connectionString: ownerUrl });
	const server = createApp({ llmClient: { generate: async () => ({ text: '' }) } as never }).listen(0, '127.0.0.1');
	await new Promise<void>(resolve => server.once('listening', resolve));
	t.after(async () => {
		await new Promise<void>(resolve => server.close(() => resolve()));
		await owner.end();
		await DbConnection.pool.end().catch(() => undefined);
	});
	const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
	const token = (sub: string) => jwt.sign({ sub }, 'refdata-pg-secret');
	const call = async (method: string, path: string, sub: string, body?: unknown, headers: Record<string, string> = {}) => {
		const res = await fetch(base + path, {
			method, headers: { Authorization: `Bearer ${token(sub)}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
			body: body === undefined ? undefined : JSON.stringify(body)
		});
		const json = await res.json().catch(() => null) as { data?: any, code?: string, errors?: { field: string, code: string }[], payload?: { data: any } } | null;
		return { status: res.status, etag: res.headers.get('etag'), data: json?.data ?? json?.payload?.data, code: json?.code, errors: json?.errors ?? [] };
	};
	const ADMIN = 'SEED-ADMIN', MANAGER = 'SEED-MANAGER', IT_STUDENT = 'SEED-STUDENT-2', MCS_STUDENT = 'SEED-STUDENT-1';
	const suffix = randomUUID().slice(0, 6).toUpperCase().replace(/[^A-Z0-9]/g, 'X');
	const id = async (sql: string, params: unknown[] = []) => String((await owner.query(sql, params)).rows[0].id);

	await t.test('programs: list localized, create, duplicate, versioned update, remove', async () => {
		const en = await call('GET', '/admin/programs', ADMIN, undefined, { 'Accept-Language': 'en' });
		assert.equal(en.status, 200);
		assert.deepEqual(en.data.map((p: any) => p.code), ['CLC', 'DT', 'LK', 'TCTA', 'TN', 'TT', 'VP']);
		assert.equal(en.data.find((p: any) => p.code === 'DT').name, 'Standard Program');
		const vi = await call('GET', '/admin/programs', ADMIN, undefined, { 'Accept-Language': 'vi' });
		assert.equal(vi.data.find((p: any) => p.code === 'DT').name, 'Chương trình chuẩn (đại trà)');
		assert.equal((await call('GET', '/admin/programs', MANAGER)).status, 403, 'reference.manage is for administrators');
		const dup = await call('POST', '/admin/programs', ADMIN, { code: 'DT', nameVi: 'x', nameEn: 'x', programGroup: 'dai_tra' });
		assert.equal(dup.status, 409); assert.equal(dup.code, 'DUPLICATE_VALUE');
		const bad = await call('POST', '/admin/programs', ADMIN, { code: 'lower', nameVi: '', programGroup: 'x', extra: 1 });
		assert.equal(bad.status, 400);
		assert.deepEqual(bad.errors.map(e => e.field).sort(), ['code', 'extra', 'nameEn', 'nameVi', 'programGroup']);
		const created = await call('POST', '/admin/programs', ADMIN, { code: `T${suffix}`, nameVi: 'Thử', nameEn: 'Test', programGroup: 'other' });
		assert.equal(created.status, 201); assert.equal(created.etag, '"1"');
		const stale = await call('PATCH', `/admin/programs/${created.data.programId}`, ADMIN, { nameEn: 'Changed' }, { 'If-Match': '"9"' });
		assert.equal(stale.status, 412);
		const changed = await call('PATCH', `/admin/programs/${created.data.programId}`, ADMIN, { nameEn: 'Changed' }, { 'If-Match': '"1"' });
		assert.equal(changed.status, 200); assert.equal(changed.etag, '"2"'); assert.equal(changed.data.nameEn, 'Changed');
		const removed = await call('DELETE', `/admin/programs/${created.data.programId}`, ADMIN);
		assert.deepEqual(removed.data, { outcome: 'deleted', references: 0 });
		const audit = await owner.query(`SELECT action FROM "AuditLog" WHERE entity_type = 'Program' AND entity_id = $1 ORDER BY audit_id`, [created.data.programId]);
		assert.deepEqual(audit.rows.map(r => r.action), ['reference.program.create', 'reference.program.update', 'reference.program.remove']);
		const tt = await call('DELETE', `/admin/programs/${en.data.find((p: any) => p.code === 'TT').programId}`, ADMIN);
		assert.equal(tt.data.outcome, 'deactivated', 'TT is used by students and mappings');
		await owner.query(`UPDATE "Program" SET is_active = TRUE WHERE code = 'TT'`);
	});

	const year2627 = await id(`SELECT academic_year_id::text AS id FROM "AcademicYear" WHERE code = '2026-2027'`);
	await t.test('calendars: terms and warnings, overlap rejected, summer overlap accepted, confirm an end date', async () => {
		const list = await call('GET', `/admin/term-calendars?academicYearId=${year2627}`, ADMIN);
		assert.equal(list.status, 200);
		const cntt = list.data.find((c: any) => c.code === 'DA_CNTT_2627');
		assert.deepEqual(cntt.terms.map((x: any) => x.code), ['HK1', 'HK2', 'HK3']);
		assert.deepEqual(cntt.warnings.map((w: any) => `${w.code}:${w.termCode}`), ['END_DATE_UNCONFIRMED:HK1', 'END_DATE_UNCONFIRMED:HK2', 'END_DATE_MISSING:HK3']);
		const dt = list.data.find((c: any) => c.code === 'DT_2627');
		assert.ok(dt.warnings.some((w: any) => w.code === 'TERM_GAP' && w.from === '2027-02-01' && w.to === '2027-02-21'), 'Tết gap');
		const da = list.data.find((c: any) => c.code === 'DA_2627');
		const overlap = await call('POST', '/admin/terms', ADMIN, { calendarId: da.calendarId, code: 'HE', order: 4, type: 'summer', nameVi: 'Hè', nameEn: 'Summer', startDate: '2027-07-01', endDate: '2027-08-30' });
		assert.equal(overlap.status, 201, 'a summer term may overlap HK3');
		const he = overlap.data.terms.find((x: any) => x.code === 'HE');
		const regularOverlap = await call('PATCH', `/admin/terms/${da.terms[1].termId}`, ADMIN, { startDate: '2027-01-02' });
		assert.equal(regularOverlap.status, 400); assert.equal(regularOverlap.errors[0].code, 'TERM_OVERLAP');
		assert.equal((await call('DELETE', `/admin/terms/${he.termId}`, ADMIN)).status, 200);
		const hk3 = cntt.terms[2];
		const confirmed = await call('PATCH', `/admin/terms/${hk3.termId}`, ADMIN, { endDate: '2027-08-15', endDateConfirmed: true }, { 'If-Match': `"${hk3.version}"` });
		assert.equal(confirmed.status, 200);
		assert.ok(!confirmed.data.warnings.some((w: any) => w.termCode === 'HK3'));
		const missing = await call('PATCH', `/admin/terms/${hk3.termId}`, ADMIN, { endDate: null, endDateConfirmed: true });
		assert.equal(missing.status, 400); assert.equal(missing.errors[0].code, 'END_DATE_REQUIRED');
		assert.equal((await call('PATCH', `/admin/terms/${hk3.termId}`, ADMIN, { endDate: null, endDateConfirmed: false })).status, 200);
	});

	await t.test('copy from previous year: draft needs the next year, then shifts dates and unconfirms ends', async () => {
		const dt = (await call('GET', `/admin/term-calendars?academicYearId=${year2627}`, ADMIN)).data.find((c: any) => c.code === 'DT_2627');
		const none = await call('GET', `/admin/term-calendars/${dt.calendarId}/next-year-draft`, ADMIN);
		assert.equal(none.status, 404); assert.equal(none.code, 'NEXT_YEAR_MISSING');
		const year = await call('POST', '/admin/academic-years', ADMIN, { code: '2027-2028', startDate: '2027-08-16', endDate: '2028-09-10' });
		assert.equal(year.status, 201);
		const draft = await call('GET', `/admin/term-calendars/${dt.calendarId}/next-year-draft`, ADMIN);
		assert.equal(draft.status, 200);
		assert.equal(draft.data.code, 'DT_2728');
		assert.deepEqual(draft.data.terms.map((x: any) => `${x.code}:${x.startDate}:${x.endDateConfirmed}`), ['HK1:2027-09-14:false', 'HK2:2028-02-22:false', 'HE:2028-07-12:false']);
		const saved = await call('POST', '/admin/term-calendars', ADMIN, draft.data);
		assert.equal(saved.status, 201, JSON.stringify(saved.errors));
		assert.equal(saved.data.isActive, false, 'a copy starts as a draft');
		assert.equal((await call('DELETE', `/admin/academic-years/${year.data.academicYearId}`, ADMIN)).status, 409, 'the year is used by the copy');
		assert.equal((await call('DELETE', `/admin/term-calendars/${saved.data.calendarId}`, ADMIN)).data.outcome, 'deleted');
		assert.equal((await call('DELETE', `/admin/academic-years/${year.data.academicYearId}`, ADMIN)).data.outcome, 'deleted');
	});

	await t.test('program calendar mappings: overview, duplicate and year mismatch', async () => {
		const overview = await call('GET', `/admin/program-calendars?academicYearId=${year2627}`, ADMIN);
		assert.equal(overview.status, 200);
		assert.ok(overview.data.items.some((m: any) => m.programCode === 'TT' && m.facultyId === 'SEED-FAC-IT' && m.calendarCode === 'DA_CNTT_2627'));
		assert.deepEqual(overview.data.unmappedPrograms.map((p: any) => p.code).sort(), ['LK', 'VP']);
		const dt = overview.data.items.find((m: any) => m.programCode === 'DT' && m.facultyId === null);
		const duplicate = await call('POST', '/admin/program-calendars', ADMIN, { programId: dt.programId, academicYearId: year2627, facultyId: null, calendarId: dt.calendarId });
		assert.equal(duplicate.status, 409); assert.equal(duplicate.code, 'DUPLICATE_MAPPING');
		const other = await id(`SELECT calendar_id::text AS id FROM "TermCalendar" WHERE code = 'DT_2526'`);
		const mismatch = await call('POST', '/admin/program-calendars', ADMIN, { programId: dt.programId, academicYearId: year2627, facultyId: 'SEED-FAC-MCS', calendarId: other });
		assert.equal(mismatch.status, 400); assert.equal(mismatch.errors[0].code, 'CALENDAR_YEAR_MISMATCH');
		assert.equal((await call('GET', '/admin/program-calendars', ADMIN)).status, 400);
	});

	await t.test('locations: tree, search, remove or deactivate', async () => {
		const lt = await id(`SELECT campus_id::text AS id FROM "Campus" WHERE code = 'LT'`);
		const building = await call('POST', '/admin/buildings', ADMIN, { campusId: lt, code: `F${suffix}`, nameVi: 'Tòa nhà F', nameEn: 'Building F' });
		assert.equal(building.status, 201);
		const room = await call('POST', '/admin/rooms', ADMIN, { buildingId: building.data.buildingId, code: `F${suffix}106`, nameVi: 'Phòng F106', nameEn: 'Room F106', type: 'lab', capacity: 40, accessible: true });
		assert.equal(room.status, 201); assert.equal(room.data.campusId, lt); assert.equal(room.data.floor, null, 'no floor is guessed from the code');
		// UI-019: an optional floor, shown in the activity room picker.
		const floored = await call('PATCH', `/admin/rooms/${room.data.roomId}`, ADMIN, { floor: '1' }, { 'If-Match': `"${room.data.version}"` });
		assert.equal(floored.status, 200); assert.equal(floored.data.floor, '1');
		assert.equal((await call('PATCH', `/admin/rooms/${room.data.roomId}`, ADMIN, { floor: ' 1 ' }, { 'If-Match': `"${floored.data.version}"` })).status, 400);
		const tree = await call('GET', `/lookups/locations?campusId=${lt}`, ADMIN);
		const listed = tree.data.flatMap((c: any) => c.buildings).flatMap((b: any) => b.rooms).find((r: any) => r.roomId === room.data.roomId);
		assert.equal(listed?.floor, '1');
		const dup = await call('POST', '/admin/rooms', ADMIN, { buildingId: building.data.buildingId, code: `F${suffix}106`, nameVi: 'x', nameEn: 'x', type: 'lab' });
		assert.equal(dup.status, 409);
		const found = await call('GET', `/admin/rooms?search=${encodeURIComponent(`f${suffix.toLowerCase()}106`)}`, ADMIN);
		assert.deepEqual(found.data.map((r: any) => r.roomId), [room.data.roomId]);
		assert.equal((await call('DELETE', `/admin/buildings/${building.data.buildingId}`, ADMIN)).data.outcome, 'deactivated', 'it has a room');
		assert.equal((await call('DELETE', `/admin/rooms/${room.data.roomId}`, ADMIN)).data.outcome, 'deleted');
		assert.equal((await call('DELETE', `/admin/buildings/${building.data.buildingId}`, ADMIN)).data.outcome, 'deleted');
		const campus = await call('PATCH', `/admin/campuses/${lt}`, ADMIN, { latitude: 10, longitude: null });
		assert.equal(campus.status, 400, 'both coordinates or neither');
	});

	await t.test('organizations: new types, create, move with cycle and depth rules, faculty link only on a faculty', async () => {
		const offices = await call('GET', '/admin/organizations?type=office&limit=50', ADMIN);
		assert.equal(offices.status, 200);
		assert.ok(offices.data.items.some((o: any) => o.code === 'PDT'));
		const a = await call('POST', '/admin/organizations', ADMIN, { code: `A${suffix}`, nameVi: 'Đơn vị A', type: 'union' });
		assert.equal(a.status, 201); assert.equal(a.data.name, 'Đơn vị A');
		const b = await call('POST', '/admin/organizations', ADMIN, { code: `B${suffix}`, nameVi: 'CLB B', nameEn: 'Club B', type: 'club', parentOrganizationId: a.data.id });
		assert.equal(b.status, 201);
		const cycle = await call('PATCH', `/admin/organizations/${a.data.id}`, ADMIN, { parentOrganizationId: b.data.id });
		assert.equal(cycle.status, 400); assert.equal(cycle.errors[0].code, 'ORGANIZATION_CYCLE');
		const link = await call('PATCH', `/admin/organizations/${b.data.id}`, ADMIN, { facultyId: 'SEED-FAC-IT' });
		assert.equal(link.status, 400); assert.equal(link.errors[0].code, 'FACULTY_LINK_TYPE');
		assert.equal((await call('POST', '/admin/organizations', MANAGER, { code: 'X', nameVi: 'x', type: 'club' })).status, 403);
		assert.equal((await call('DELETE', `/admin/organizations/${a.data.id}`, ADMIN)).data.outcome, 'deactivated', 'it has a child');
		assert.equal((await call('DELETE', `/admin/organizations/${b.data.id}`, ADMIN)).data.outcome, 'deleted');
		assert.equal((await call('GET', '/admin/organizations?limit=50', ADMIN, undefined, { 'Accept-Language': 'vi' })).data.items
			.find((o: any) => o.code === 'CTSV').name, 'Phòng Công tác Sinh viên');
	});

	await t.test('lookups and the student own terms', async () => {
		const locations = await call('GET', '/lookups/locations', MCS_STUDENT);
		assert.equal(locations.status, 200);
		const nvc = locations.data.find((c: any) => c.code === 'NVC');
		assert.ok(nvc.mapUrl.startsWith('https://www.google.com/maps/'));
		assert.ok(nvc.buildings.some((b: any) => b.rooms.some((r: any) => r.code === 'A01')));
		assert.ok((await call('GET', '/lookups/programs', MANAGER)).data.some((p: any) => p.code === 'TT'));
		assert.ok((await call('GET', '/lookups/organizations', MANAGER)).data.some((o: any) => o.code === 'CTSV'));
		const mine = await call('GET', '/lookups/my-terms?academicYear=2026-2027', IT_STUDENT);
		assert.equal(mine.status, 200);
		assert.equal(mine.data.calendarCode, 'DA_CNTT_2627');
		assert.deepEqual(mine.data.terms.map((x: any) => x.code), ['HK1', 'HK2', 'HK3']);
		assert.equal((await call('GET', '/lookups/my-terms?academicYear=2025-2026', IT_STUDENT)).data.reason, 'NO_CALENDAR', 'inactive DA_CNTT_2526');
		assert.equal((await call('GET', '/lookups/my-terms', MANAGER)).status, 403);
		assert.equal((await call('GET', '/lookups/locations?campusId=abc', MCS_STUDENT)).status, 400);
	});

	await t.test('activity detail: scoringTerm per student; discovery campus and term filters', async () => {
		const { rows: [activity] } = await owner.query(`SELECT a.activity_id, min(s.starts_at) AS first FROM "Activity" a JOIN "ActivitySchedule" s USING (activity_id)
			WHERE a.status = 'published' GROUP BY a.activity_id ORDER BY min(s.starts_at) LIMIT 1`);
		const data = await ReferenceDataRepository.readResolutionData(owner);
		for (const student of [IT_STUDENT, MCS_STUDENT]) {
			const { rows: [ctx] } = await owner.query(`SELECT program_id::text AS p, faculty_id AS f FROM "Student" WHERE user_id = $1`, [student]);
			const expected = resolveScoringTerm(data, vnDay(activity.first), { programId: ctx.p, facultyId: ctx.f });
			const detail = await call('GET', `/activities/${activity.activity_id}`, student);
			assert.equal(detail.status, 200);
			assert.equal(detail.data.scoringTerm?.code ?? null, expected.term?.term.code ?? null, student);
			assert.equal(detail.data.scoringTerm?.calendarCode ?? null, expected.term?.calendar.code ?? null, student);
			assert.equal(detail.data.scoringTermReason, expected.reason, student);
			assert.ok('scoringSemester' in detail.data, 'scoringSemester is unchanged');
			assert.deepEqual(detail.data.eligiblePrograms, []);
		}
		const nvc = await id(`SELECT campus_id::text AS id FROM "Campus" WHERE code = 'NVC'`);
		const atNvc = await call('GET', `/activities?campusId=${nvc}&limit=50`, MCS_STUDENT);
		assert.equal(atNvc.status, 200);
		const expected = (await owner.query(`SELECT count(DISTINCT s.activity_id)::int AS n FROM "ActivitySchedule" s JOIN "Room" r USING (room_id)
			JOIN "Building" b USING (building_id) JOIN "Activity" a USING (activity_id) WHERE b.campus_id = $1 AND a.status IN ('published','ongoing','completed')`, [Number(nvc)])).rows[0].n;
		assert.equal(atNvc.data.items.length, Math.min(expected, 50));
		assert.equal((await call('GET', '/activities?campusId=999999', MCS_STUDENT)).status, 400);
		const hk1 = await id(`SELECT t.term_id::text AS id FROM "Term" t JOIN "TermCalendar" c USING (calendar_id) WHERE c.code = 'DA_2627' AND t.code = 'HK1'`);
		assert.equal((await call('GET', `/activities?termId=${hk1}`, MCS_STUDENT)).status, 200);
	});

	await t.test('manager form: a session in a room stores the composed label; programs in eligibility', async () => {
		const room = await id(`SELECT r.room_id::text AS id FROM "Room" r JOIN "Building" b USING (building_id) JOIN "Campus" c USING (campus_id) WHERE c.code = 'NVC' AND r.code = 'A01'`);
		const tt = await id(`SELECT program_id::text AS id FROM "Program" WHERE code = 'TT'`);
		const orgs = await call('GET', '/manager/organizations', MANAGER);
		const organizationId = orgs.data.items[0].organizationId;
		const created = await call('POST', '/manager/activities', MANAGER, {
			title: `Room test ${suffix}`, organizationId,
			eligibility: { enrollmentYears: [], facultyIds: [], programIds: [tt] },
			sessions: [{ startsAt: '2026-10-05T01:00:00.000Z', endsAt: '2026-10-05T03:00:00.000Z', accessMode: 'offline', roomId: room }]
		});
		assert.equal(created.status, 201, JSON.stringify(created.errors));
		const session = created.data.sessions[0];
		assert.equal(session.roomId, room);
		assert.equal(session.location, 'Phòng A01 · Tòa nhà A · Cơ sở Nguyễn Văn Cừ');
		assert.equal(session.room.campusCode, 'NVC');
		assert.deepEqual(created.data.eligibility.programIds, [tt]);
		const badRoom = await call('POST', '/manager/activities', MANAGER, { title: 'x', organizationId, sessions: [{ startsAt: '2026-10-05T01:00:00.000Z', endsAt: '2026-10-05T03:00:00.000Z', accessMode: 'offline', roomId: '999999' }] });
		assert.equal(badRoom.status, 400);
		await owner.query(`DELETE FROM "ActivityEligibleProgram" WHERE activity_id = $1`, [created.data.activityId]);
	});
});
