import express from 'express';
import type { AddressInfo } from 'node:net';
import { once } from 'node:events';
import type { Pool } from 'pg';
import jwt from 'jsonwebtoken';
import type { TrainingEvidenceReviewService } from '../../src/services/TrainingEvidenceReview.ts';
import type { OwnedTrainingPolicyScoreService } from '../../src/services/OwnedTrainingPolicyScore.ts';
import type { ActivityPolicySource } from '../../src/services/Function7Policy.ts';
import type { ParticipationVerificationService } from '../../src/services/ParticipationVerificationService.ts';
import type { ActivityScoringClosure } from '../../src/services/ActivityScoringClosure.ts';
import type { ActivityPolicyPublisher } from '../../src/services/ActivityPolicyPublisher.ts';
import { TrainingPolicyTextRepository } from '../../src/repositories/TrainingPolicyTextRepository.ts';

process.env.JWT_SECRET ??= 'function7-local-contract-test';
const { AdminAccessRepository } = await import('../../src/repositories/AdminAccessRepository.ts');
const { createRequireAccess } = await import('../../src/middleware/RequireAdminAccess.ts');
const { AttendanceService } = await import('../../src/services/AttendanceService.ts');
const { ParticipationReviewService } = await import('../../src/services/ParticipationReviewService.ts');
const { ManagerAttendanceController } = await import('../../src/controllers/ManagerAttendanceController.ts');
const { ParticipationReviewController } = await import('../../src/controllers/ParticipationReviewController.ts');
const { AttendanceListController } = await import('../../src/controllers/AttendanceListController.ts');
const { AttendanceListService } = await import('../../src/services/AttendanceListService.ts');
const { createAttendanceListRoute, createManagerAttendanceRoute } = await import('../../src/routes/ManagerAttendanceRoute.ts');
const { createManagerParticipationReviewRoute } = await import('../../src/routes/ManagerParticipationReviewRoute.ts');
const { StudentParticipationController } = await import('../../src/controllers/StudentParticipationController.ts');
const { createStudentParticipationRoute } = await import('../../src/routes/StudentParticipationRoute.ts');
const { createTrainingEvidenceRoute } = await import('../../src/routes/TrainingEvidenceRoute.ts');
const { createStudentTrainingPolicyScoreRoute } = await import('../../src/routes/StudentTrainingPolicyScoreRoute.ts');
const { assertFileResponse, assertMatchesContract } = await import('./openapiContract.ts');

export function mountFunction7Http(app: ReturnType<typeof express>, pool: Pool, clock?: () => Date,
	policySource?: ActivityPolicySource, verification?: ParticipationVerificationService,
	evidence?: TrainingEvidenceReviewService, owned?: OwnedTrainingPolicyScoreService, publication?: ActivityPolicyPublisher, closure?: ActivityScoringClosure) {
	const access = createRequireAccess(new AdminAccessRepository(pool));
	if (evidence) app.use('/api/v1/manager',createTrainingEvidenceRoute(evidence,access,closure));
	if (owned) app.use('/api/v1',createStudentTrainingPolicyScoreRoute(owned,access,new TrainingPolicyTextRepository(pool)));
	const limits = { maxBytes: 2_097_152, maxRows: 5000, maxColumns: 20 };
	const attendance = new ManagerAttendanceController(new AttendanceService(pool, 30));
	app.use('/api/v1/manager', createManagerAttendanceRoute(attendance, access));
	app.use('/api/v1/manager', createAttendanceListRoute(new AttendanceListController(new AttendanceListService(pool, 30, clock), limits), access));
	app.use('/api/v1/manager', createManagerParticipationReviewRoute(
		new ParticipationReviewController(new ParticipationReviewService(pool, clock, policySource, verification)), access, verification, publication));
	app.use('/api/v1', createStudentParticipationRoute(new StudentParticipationController(pool, clock), access));
}

export async function function7Http(pool: Pool, clock?: () => Date, policySource?: ActivityPolicySource,
	verification?: ParticipationVerificationService,
	evidence?: TrainingEvidenceReviewService, owned?: OwnedTrainingPolicyScoreService, publication?: ActivityPolicyPublisher, closure?: ActivityScoringClosure) {
	const app = express();
	mountFunction7Http(app, pool, clock, policySource, verification,evidence,owned,publication,closure);
	const server = app.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
	return {
		async pdf(path: string, actor = 'f7-manager') {
			const response = await fetch(base + path, { headers: { Accept: 'application/pdf',
				Authorization: `Bearer ${jwt.sign({ sub: actor }, process.env.JWT_SECRET!)}` } });
			const bytes = Buffer.from(await response.arrayBuffer());
			assertFileResponse(response, bytes, 'pdf');
			return { bytes, headers: response.headers };
		},
		async call(method: string, path: string, code: number, options: { actor?: string | null; data?: unknown; etag?: string; headers?: HeadersInit } = {}) {
			const actor = options.actor === undefined ? 'f7-manager' : options.actor;
			const headers = new Headers(options.headers);
			if (actor) headers.set('Authorization', `Bearer ${jwt.sign({ sub: actor }, process.env.JWT_SECRET!)}`);
			if (options.etag) headers.set('If-Match', options.etag);
			const multipart = options.data instanceof FormData;
			if (options.data !== undefined && !multipart) headers.set('Content-Type', 'application/json');
			const response = await fetch(base + path, { method, headers, body: multipart ? options.data as FormData : JSON.stringify(options.data) });
			const body = await response.json();
			if (response.status !== code) throw new Error(`${method} ${path}: expected ${code}, got ${response.status} ${JSON.stringify(body)}`);
			assertMatchesContract(method, path, code, body);
			return { headers: response.headers, body, etag: response.headers.get('ETag') ?? undefined };
		},
		close: () => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())),
	};
}
