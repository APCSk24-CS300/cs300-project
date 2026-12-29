import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import jwt from 'jsonwebtoken';
import type { Pool } from 'pg';
import { FacultyAuthority } from '../../src/services/FacultyAuthority.ts';
import { RecognitionFilingService, recognitionInput, recognitionReferencesFromCurrentPolicy } from '../../src/services/RecognitionFilingService.ts';
import { RequestAssignmentService } from '../../src/services/RequestAssignmentService.ts';
import { RequestEvidenceService } from '../../src/services/RequestEvidenceService.ts';
import { isInternalRecognitionSubject } from '../../src/services/RecognitionApproval.ts';
import { readBoundDeclarativeTrainingPolicy } from '../../src/repositories/TrainingPolicyRepository.ts';
import { PDF } from '../helpers/fileBytes.ts';

type Fixture = { student: string; office: string; category: string; semester: string; secondSemester: string; policyKey: string };

export async function verifyRecognitionContexts(owner: Pool, runtime: Pool, fixture: Fixture) {
	const { student, office, category, semester, secondSemester, policyKey } = fixture;
	const key = randomUUID();
	const type = 'external_recognition';
	const assignment = new RequestAssignmentService(runtime, new FacultyAuthority(office).routing, { pollSeconds: 30, maxBackoffSeconds: 300 });
	const custody = new RequestEvidenceService(runtime, undefined, true);
	const service = (references = recognitionReferencesFromCurrentPolicy) => new RecognitionFilingService(runtime, {
		references, verifySubject: async (db, _actor, input) => await isInternalRecognitionSubject(db, input.subject) ? 'internal' : 'eligible',
	}, key, (db, head) => assignment.routeInitial(db, head));
	const filing = service();
	const options = async (scope = filing) => {
		const result = await scope.options(student, { type, semesterId: semester, categoryCode: category });
		assert.ok(result.contextToken);
		return result.contextToken;
	};
	const form = async (token: string) => {
		const draftKey = randomUUID();
		const pdf = await custody.stage(student, { operation: 'create', draftKey }, 'upload-' + draftKey,
			{ fileName: 'r7b-regression.pdf', declaredMime: 'application/pdf', bytes: PDF() });
		return { type, draftKey, contextToken: token, uploadHandles: [pdf.original.handle], categoryCode: category,
			subject: 'R7B synthetic external academic contest', description: 'Isolated filing context regression' };
	};
	const stale = { status: 412, code: 'PRECONDITION_FAILED' };

	await test('R7B D4 receipt yields a bounded signed filing context', async () => {
		const bound = await readBoundDeclarativeTrainingPolicy(runtime, semester, 'school-wide');
		assert.equal(bound.kind, 'resolved');
		assert.ok(JSON.stringify(bound.binding).length > 4096, 'Fixture must contain a large production receipt');
		const token = await options();
		assert.ok(token.length <= 4096);
		assert.equal(recognitionInput(await form(token)).contextToken, token);
		const decoded = jwt.verify(token, key, { algorithms: ['HS256'], audience: 'requests:external-recognition', subject: student });
		assert.ok(typeof decoded === 'object' && decoded.semester === semester && /^[a-f0-9]{64}$/.test(decoded.revision));
	});

	await test('R7B unchanged D4 binding and categories accept a previously issued context and preserve custody', async () => {
		const token = await options();
		const body = await form(token);
		const result = await filing.submit(student, body.draftKey, { ...body, proposedRule: { policyKey, ruleKey: '5.3.team-or-award' } });
		assert.equal(result.current.status, 'pending_review');
		const { rows: [{ evidence }] } = await owner.query(`SELECT e.evidence_id::text AS evidence
			FROM "ManagedRequest" r JOIN "ManagedRequestRevisionEvidence" e USING(request_id)
			WHERE 'm-'||r.request_id::text=$1`, [result.current.requestId]);
		const file = await custody.readManaged(student, { requestId: result.current.requestId, evidenceId: evidence, bytes: true });
		assert.ok(file.payload?.equals(PDF()));
	});

	await test('R7B changed sealed binding and active category set each reject a stale context', async () => {
		const token = await options();
		// A separate genuine seal supplies the changed revision because published seals are immutable.
		// Keep the selected semester and same categories to isolate the binding revision check.
		const changedBinding = service(async (db, actor) => {
			const changed = await recognitionReferencesFromCurrentPolicy(db, actor, secondSemester);
			const original = await recognitionReferencesFromCurrentPolicy(db, actor, semester);
			assert.ok(changed && original);
			assert.deepEqual(changed.categories, original.categories);
			assert.notEqual(changed.revision, original.revision);
			return { ...original, revision: changed.revision };
		});
		const binding = await form(token);
		await assert.rejects(changedBinding.submit(student, binding.draftKey, binding), stale);

		const categoryChange = await form(token);
		await owner.query(`INSERT INTO "ActivityCategory"(category_id,name,is_active) VALUES (847299,'R7B synthetic regression category',true)`);
		try {
			await assert.rejects(filing.submit(student, categoryChange.draftKey, categoryChange), stale);
		} finally {
			await owner.query('DELETE FROM "ActivityCategory" WHERE category_id=847299 AND name=$1', ['R7B synthetic regression category']);
		}
	});

	await test('R7B tampered and expired signed contexts reject new filing', async () => {
		const token = await options();
		const [header, payload, signature] = token.split('.');
		const changed = (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1);
		const tampered = await form([header, payload, changed].join('.'));
		await assert.rejects(filing.submit(student, tampered.draftKey, tampered), stale);
		const decoded = jwt.decode(token);
		assert.ok(typeof decoded === 'object' && decoded);
		const expired = jwt.sign({ semester, revision: decoded.revision }, key, {
			algorithm: 'HS256', audience: 'requests:external-recognition', subject: student, expiresIn: -30,
		});
		const body = await form(expired);
		await assert.rejects(filing.submit(student, body.draftKey, body), stale);
	});

	await test('R7B legacy small filing revision retains its existing signed-context and filing behavior', async () => {
		const legacyRevision = JSON.stringify(['legacy-v1', { policyKey: 'legacy-fixture', category }]);
		const legacy = service(async db => {
			const refs = await recognitionReferencesFromCurrentPolicy(db, student, semester);
			assert.ok(refs);
			return { ...refs, revision: legacyRevision, rules: [] };
		});
		const token = await options(legacy);
		const decoded = jwt.verify(token, key, { algorithms: ['HS256'], audience: 'requests:external-recognition', subject: student });
		assert.ok(typeof decoded === 'object' && decoded.revision === legacyRevision);
		const body = await form(token);
		const result = await legacy.submit(student, body.draftKey, body);
		assert.equal(result.current.status, 'pending_review');
	});
}
