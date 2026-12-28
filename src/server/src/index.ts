// libs
import { createApp } from './app.ts';
import config from './config/config.ts';
import { closeAiPool } from './connections/aiDb.ts';
import { runPolicyIndex } from './ai/knowledge/runIndex.ts';
import DbConnection from './connections/db.ts';
import { ExternalEmailClient } from './clients/EmailClient.ts';
import { RegisteredReminderEmailClient } from './clients/RegisteredReminderEmailClient.ts';
import { NotificationRepository } from './repositories/NotificationRepository.ts';
import { NotificationService } from './services/NotificationService.ts';
import { startNotificationDeliveryWorker } from './jobs/notificationDeliveryWorker.ts';
import { NotificationPreferenceRepository } from './repositories/NotificationPreferenceRepository.ts';
import { startNotificationReminderJob, startRuntimeParticipationNotices } from './jobs/notificationReminders.ts';
import { startRequestEvidenceCleanup } from './jobs/requestEvidenceCleanup.ts';
import { closePhaseCConnections, requestRuntime, verifyRestrictedRuntime } from './connections/phaseC.ts';
import { startRequestAssignmentWorker } from './services/RequestAssignmentService.ts';
import { startActivityCompletion } from './jobs/activityCompletion.ts';
import { startTrainingScoreLifecycle } from './services/TrainingScoreLifecycle.ts';
import { startAiMaintenance } from './jobs/aiMaintenance.ts';
import { AdminAiFlagRepository } from './repositories/AdminAiFlagRepository.ts';

// this will be added when i make the database
// import DbConnection from './connections/DbConnection.ts';

const verifiedRestrictedRuntime = await verifyRestrictedRuntime();
const app = createApp({ verifiedRestrictedRuntime });
const stopRequestEvidenceCleanup = verifiedRestrictedRuntime ? startRequestEvidenceCleanup(DbConnection.pool) : undefined;
const stopActivityCompletion = verifiedRestrictedRuntime && process.env.ACTIVITY_COMPLETION_ENABLED === 'true'
	? startActivityCompletion(DbConnection.pool) : undefined;
const stopTrainingScoreLifecycle = verifiedRestrictedRuntime && process.env.TRAINING_SCORE_LIFECYCLE_ENABLED === 'true'
	? startTrainingScoreLifecycle(DbConnection.pool, 30_000, process.env.TRAINING_SCORE_FINALIZATION_ENABLED === 'true') : undefined;
const stopRequestAssignment = requestRuntime && startRequestAssignmentWorker(requestRuntime.assignment,30_000,50,
	error => console.error('[REQUESTS] Assignment worker failed',error instanceof Error ? error.name : 'unknown'));
const activityEmailClient = new RegisteredReminderEmailClient();
const externalEmailClient = new ExternalEmailClient();
if (!activityEmailClient.available() && !externalEmailClient.available()) {
	console.warn('[NOTIFICATION] Activity email delivery is disabled because no email provider is configured');
}
const notificationService = new NotificationService(
	new NotificationRepository(DbConnection.pool), externalEmailClient,
	new NotificationPreferenceRepository(DbConnection.pool), requestRuntime?.noticeAccess,
	activityEmailClient
);
const stopNotificationDeliveryWorker = startNotificationDeliveryWorker(notificationService);
// Deletes AI flags older than 30 days (specs/005 FR-032), now and every 24 hours.
const stopAiMaintenance = startAiMaintenance(new AdminAiFlagRepository(DbConnection.pool));
const stopNotificationReminderJob = startNotificationReminderJob(notificationService, config.notifications.reminderSweepMs);
const stopParticipationNotices = await startRuntimeParticipationNotices(DbConnection.pool, verifiedRestrictedRuntime);


// port magic
const server = app.listen(config.server.port, () => {
	console.log(`Server is running at http://localhost:${config.server.port}`);
	// Index the training policy and the student handbook for the AI in the background (spec 019). Unchanged sections cost nothing; AI_INDEX_ON_START=false skips it.
	if (process.env.AI_INDEX_ON_START !== 'false') void runPolicyIndex();
});


// graceful shutdown
let shuttingDown = false;
async function shutdown() {
	if (shuttingDown) return;
	shuttingDown = true;
	const noticeDrain = stopParticipationNotices?.();
	stopNotificationDeliveryWorker();
	stopNotificationReminderJob();
	stopAiMaintenance();
	stopRequestEvidenceCleanup?.();
	stopActivityCompletion?.();
	stopTrainingScoreLifecycle?.();
	stopRequestAssignment?.();
	server.close(async (err) => {
		if (err) {
			console.log(`Graceful shutdown failed. The server is fucked`);
		}

		await noticeDrain;
		await closeAiPool();
		await closePhaseCConnections();
	});
}

process.on('SIGTERM', async () => {
	console.log('Server ending now. Good night');
	await shutdown();
});
process.on('SIGINT', async () => {
	console.log('Server ending now. Good night');
	await shutdown();
});
