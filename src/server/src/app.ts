import { createTrainingPolicyRoute } from './routes/TrainingPolicyRoute.ts';
import { TrainingPolicyRepository } from './repositories/TrainingPolicyRepository.ts';
import { createSessionRoute } from './routes/SessionRoute.ts';
import { createAvatarRoute } from './routes/AvatarRoute.ts';
import { AvatarService } from './services/AvatarService.ts';
import { AvatarFileStorage } from './services/AvatarFileStorage.ts';
import { AvatarRepository } from './repositories/AvatarRepository.ts';
// libs
import express from 'express';
import bodyParser from 'body-parser';
import { createRequestFilingRoute } from './routes/RequestFilingRoute.ts';
import { createStudentRequestRoute } from './routes/StudentRequestRoute.ts';
import { createRequestEvidenceRoute } from './routes/RequestEvidenceRoute.ts';
import type { RecognitionFilingService } from './services/RecognitionFilingService.ts';
import type { StudentRequestReadService } from './services/StudentRequestReadService.ts';
import type { RequestEvidenceService } from './services/RequestEvidenceService.ts';
import type { AppealFilingService } from './services/AppealFilingService.ts';
import type { StudentRequestMutationService } from './services/StudentRequestMutationService.ts';
import { createRequestStaffRoutes, type RequestStaff } from './routes/RequestStaffRoute.ts';
import morgan from 'morgan';

// modules
import config from './config/config.ts';
import { GeminiClient } from './clients/GeminiClient.ts';
import type { LLMClient } from './clients/LLMClient.ts';
import { AIService } from './services/AIService.ts';
import { AIController } from './controllers/AIController.ts';
import { HistorySigner } from './ai/history/HistorySigner.ts';
import { createRateLimiter } from './middleware/RateLimitMiddleware.ts';
import { createLoadIdentity } from './middleware/LoadIdentity.ts';
import { createRequirePermission } from './middleware/RequirePermission.ts';
import { AIGateway } from './ai/AIGateway.ts';
import { DecisionClassifier } from './ai/guards/TopicClassifier.ts';
import type { InputClassifier } from './ai/guards/TopicClassifier.ts';
import { AISettings } from './ai/settings/AISettings.ts';
import type { SettingsSource } from './repositories/AiSettingsRepository.ts';
import { UsageLogger } from './ai/logging/UsageLogger.ts';
import type { IdentityStore } from './repositories/IdentityRepository.ts';
import { IdentityRepository } from './repositories/IdentityRepository.ts';
import { AiSettingsRepository } from './repositories/AiSettingsRepository.ts';
import { AiRequestLogRepository } from './repositories/AiRequestLogRepository.ts';
import type { RequestLogStore } from './repositories/AiRequestLogRepository.ts';
import { ProfileRepository } from './repositories/ProfileRepository.ts';
import InMemoryAuthRepository from './repositories/AuthRepository.ts';
import { AuthService as PasswordAuthService } from './services/AuthService.ts';
import { PasswordCredentialRepository } from './repositories/PasswordCredentialRepository.ts';
import type { PasswordCredentialStore } from './repositories/AuthRepository.ts';
import { ProfileService } from './services/ProfileService.ts';
import { ProfileController } from './controllers/ProfileController.ts';
import { PasswordController } from './controllers/PasswordController.ts';
import DbConnection from './connections/db.ts';
import { getAiPool } from './connections/aiDb.ts';
import { ToolRegistry } from './ai/tools/ToolRegistry.ts';
import { AiToolViewsRepository } from './repositories/AiToolViewsRepository.ts';
import type { ToolDataStore } from './repositories/AiToolViewsRepository.ts';
import type { ServiceLinkStore } from './types/ServiceLink.ts';
import { ServiceLinkRepository } from './repositories/ServiceLinkRepository.ts';
import { HubService } from './services/HubService.ts';
import { HubController } from './controllers/HubController.ts';
import type { RegistrationStore } from './types/Registration.ts';
import { RegistrationRepository } from './repositories/RegistrationRepository.ts';
import { RegistrationService } from './services/RegistrationService.ts';
import { RegistrationController } from './controllers/RegistrationController.ts';

// routes
import AuthRoute from './routes/AuthRoute.ts';
import { createAIRoute } from './routes/AIRoute.ts';
import { GeminiEmbeddingClient } from './clients/EmbeddingClient.ts';
import type { EmbeddingClient } from './clients/EmbeddingClient.ts';
import { AiKnowledgeRepository } from './repositories/AiKnowledgeRepository.ts';
import type { KnowledgeStore } from './repositories/AiKnowledgeRepository.ts';
import { Retriever, RetrieverPolicySearch } from './ai/retrieval/Retriever.ts';
import { SectionSuggester } from './ai/suggest/SectionSuggester.ts';
import { TrainingSectionRepository } from './repositories/TrainingSectionRepository.ts';
import type { TrainingSectionStore } from './repositories/TrainingSectionRepository.ts';
import { TrainingSectionController } from './controllers/TrainingSectionController.ts';
import { createManagerTrainingSectionsRoute } from './routes/ManagerTrainingSectionsRoute.ts';
import { createProfileRoute } from './routes/ProfileRoute.ts';
import { createSessionV1Route } from './routes/SessionV1Route.ts';
import { SessionController } from './controllers/SessionController.ts';
import { SessionService } from './services/SessionService.ts';
import { SessionRepository } from './repositories/SessionRepository.ts';
import { createHubRoute, createAdminServicesRoute } from './routes/HubRoute.ts';
import {
	createActivityRegistrationRoute, createMyRegistrationsRoute, createManagerRegistrationRoute
} from './routes/RegistrationRoute.ts';

// System Administration (specs/010-system-admin)
import { createRequireAdminAccess } from './middleware/RequireAdminAccess.ts';
import { AdminAccessRepository } from './repositories/AdminAccessRepository.ts';
import type { AdminAccessStore } from './repositories/AdminAccessRepository.ts';
import { AdminUserRepository } from './repositories/AdminUserRepository.ts';
import { AdminImportRepository } from './repositories/AdminImportRepository.ts';
import { AdminConfigRepository } from './repositories/AdminConfigRepository.ts';
import { AdminReportRepository } from './repositories/AdminReportRepository.ts';
import type { AdminReportStore } from './types/AdminReport.ts';
import { AdminReportService } from './services/AdminReportService.ts';
import { AdminReportController } from './controllers/AdminReportController.ts';
import { createAdminReportsRoute } from './routes/AdminReportsRoute.ts';
import { AdminLookupRepository } from './repositories/AdminLookupRepository.ts';
import type { AdminLookupStore } from './types/AdminLookup.ts';
import { AdminLookupService } from './services/AdminLookupService.ts';
import { AdminLookupController } from './controllers/AdminLookupController.ts';
import { createAdminOrganizationsRoute, createAdminSemestersRoute } from './routes/AdminLookupsRoute.ts';
import { AdminOrganizationMemberRepository } from './repositories/AdminOrganizationMemberRepository.ts';
import type { AdminOrganizationMemberStore } from './types/AdminOrganizationMember.ts';
import { AdminOrganizationMemberService } from './services/AdminOrganizationMemberService.ts';
import { AdminOrganizationMemberController } from './controllers/AdminOrganizationMemberController.ts';
import { createAdminOrganizationMembersRoute } from './routes/AdminOrganizationMembersRoute.ts';
import type { AdminConfigStore } from './types/AdminConfig.ts';
import { AdminConfigService } from './services/AdminConfigService.ts';
import { AdminConfigController } from './controllers/AdminConfigController.ts';
import { createAdminCategoriesRoute, createAdminCriteriaRoute } from './routes/AdminConfigRoute.ts';
import { ReferenceDataRepository } from './repositories/ReferenceDataRepository.ts';
import { ReferenceDataService } from './services/ReferenceDataService.ts';
import { ReferenceDataController } from './controllers/ReferenceDataController.ts';
import { createAdminOrganizationWritesRoute, createAdminReferenceDataRoute, createLookupsRoute } from './routes/ReferenceDataRoute.ts';
import type { ReferenceDataStore } from './types/ReferenceData.ts';
import type { AdminImportStore } from './types/AdminImport.ts';
import { AdminImportService } from './services/AdminImportService.ts';
import { AdminImportController } from './controllers/AdminImportController.ts';
import { createAdminImportsRoute } from './routes/AdminImportsRoute.ts';
import { DEFAULT_COLUMN_LIMIT } from './services/import/parsers.ts';
import { AdminRoleRepository, AdminAuditRepository } from './repositories/AdminRoleRepository.ts';
import type { AdminUserStore } from './types/AdminUser.ts';
import type { AdminAuditStore, AdminRoleStore } from './types/AdminRole.ts';
import { AdminUserService } from './services/AdminUserService.ts';
import { AdminRoleService, AdminAuditService } from './services/AdminRoleService.ts';
import { AdminUserController } from './controllers/AdminUserController.ts';
import { AdminRoleController, AdminAuditController } from './controllers/AdminRoleController.ts';
import { createAdminUsersRoute, createAdminFacultiesRoute } from './routes/AdminUsersRoute.ts';
import { AccountPermissionRepository } from './repositories/AccountPermissionRepository.ts';
import { AccountPermissionService } from './services/AccountPermissionService.ts';
import { AccountPermissionController } from './controllers/AccountPermissionController.ts';
import type { AccountPermissionStore } from './types/PermissionModel.ts';
import { createAdminRolesRoute, createAdminPermissionsRoute, createAdminAuditRoute } from './routes/AdminRolesRoute.ts';

// callbacks
import errorHandler from './middleware/errorHandler.ts';
import { rootCallback } from './middleware/rootCallback.ts';
import { healthCallback } from './middleware/healthCallback.ts';
import type { ActivityPublicStore, ManagerActivityStore, ManagerLookupStore } from './types/ManagerActivity.ts';
import { AttendanceService } from './services/AttendanceService.ts';
import { ParticipationReviewService } from './services/ParticipationReviewService.ts';
import { ManagerAttendanceController } from './controllers/ManagerAttendanceController.ts';
import { ParticipationReviewController } from './controllers/ParticipationReviewController.ts';
import { createTrainingEvidenceRoute } from './routes/TrainingEvidenceRoute.ts';
import type { FacultyAuthority } from './services/FacultyAuthority.ts';
import { TrainingEvidenceReviewService } from './services/TrainingEvidenceReview.ts';
import { reviewedEvidencePublication, TrainingAssessmentPublisher } from './services/TrainingAssessmentPublisher.ts';
import { AttendanceListService } from './services/AttendanceListService.ts';
import { AttendanceListController } from './controllers/AttendanceListController.ts';
import { createAttendanceListRoute, createManagerAttendanceRoute } from './routes/ManagerAttendanceRoute.ts';
import { createManagerParticipationReviewRoute } from './routes/ManagerParticipationReviewRoute.ts';
import { ActivityScoringClosure } from './services/ActivityScoringClosure.ts';
import { createStudentTrainingPolicyScoreRoute } from './routes/StudentTrainingPolicyScoreRoute.ts';
import { TrainingPolicyTextRepository } from './repositories/TrainingPolicyTextRepository.ts';
import { OwnedTrainingPolicyScoreService } from './services/OwnedTrainingPolicyScore.ts';
import { TrainingScoreSectionGaps } from './ai/tools/sectionGaps.ts';
import { readRequestScoringContext } from './services/RequestScoringContext.ts';
import { StudentParticipationController } from './controllers/StudentParticipationController.ts';
import { createStudentParticipationRoute } from './routes/StudentParticipationRoute.ts';
import { ManagerActivityRepository } from './repositories/ManagerActivityRepository.ts';
import { ManagerActivityService } from './services/ManagerActivityService.ts';
import { ManagerActivityController } from './controllers/ManagerActivityController.ts';
import { createManagerActivitiesRoute } from './routes/ManagerActivitiesRoute.ts';
import { ManagerLookupRepository } from './repositories/ManagerLookupRepository.ts';
import { ManagerLookupService } from './services/ManagerLookupService.ts';
import { ManagerLookupController } from './controllers/ManagerLookupController.ts';
import { createManagerCategoriesRoute, createManagerFacultiesRoute, createManagerOrganizationsRoute, createManagerSemestersRoute } from './routes/ManagerLookupsRoute.ts';
import { ActivityPublicRepository } from './repositories/ActivityPublicRepository.ts';
import { ActivityPublicService } from './services/ActivityPublicService.ts';
import { ActivityPublicController } from './controllers/ActivityPublicController.ts';
import { createActivityPublicRoute } from './routes/ActivityPublicRoute.ts';
import { ActivityAttachmentRepository } from './repositories/ActivityAttachmentRepository.ts';
import type { ActivityAttachmentStore } from './types/ActivityAttachment.ts';
import { ActivityAttachmentService } from './services/ActivityAttachmentService.ts';
import { ActivityAttachmentStorage } from './services/ActivityAttachmentStorage.ts';
import type { AttachmentFileStorage } from './services/ActivityAttachmentStorage.ts';
import { ManagerAttachmentController } from './controllers/ManagerAttachmentController.ts';
import { createManagerAttachmentsRoute } from './routes/ManagerAttachmentsRoute.ts';
import type { ManagerImportStore } from './types/ManagerActivity.ts';
import { ManagerImportRepository } from './repositories/ManagerImportRepository.ts';
import { ManagerImportService } from './services/ManagerImportService.ts';
import { ManagerImportController } from './controllers/ManagerImportController.ts';
import { createManagerImportRoute } from './routes/ManagerImportRoute.ts';
import { ManagerAnnouncementService } from './services/ManagerAnnouncementService.ts';
import { ManagerAnnouncementController } from './controllers/ManagerAnnouncementController.ts';
import { createManagerAnnouncementsRoute } from './routes/ManagerAnnouncementsRoute.ts';
import type { ManagerReportStore } from './types/ManagerReport.ts';
import { ManagerReportRepository } from './repositories/ManagerReportRepository.ts';
import { ManagerReportService } from './services/ManagerReportService.ts';
import { ManagerExportService } from './services/ManagerExportService.ts';
import { ManagerReportController } from './controllers/ManagerReportController.ts';
import { ManagerExportController } from './controllers/ManagerExportController.ts';
import { createManagerReportsRoute } from './routes/ManagerReportsRoute.ts';
import { createManagerExportRoute } from './routes/ManagerExportRoute.ts';
import { nonexistentRouteCallback } from './middleware/nonexistentRouteCallback.ts';
import { ActivityDiscoveryController } from './controllers/ActivityDiscoveryController.ts';
import { ActivityDiscoveryRepository } from './repositories/ActivityDiscoveryRepository.ts';
import { createActivityDiscoveryRoute } from './routes/ActivityDiscoveryRoute.ts';
import type { ActivityDiscoveryStore } from './types/ActivityDiscovery.ts';
import type { CalendarStore } from './types/Calendar.ts';
import { CalendarRepository } from './repositories/CalendarRepository.ts';
import { CalendarService } from './services/CalendarService.ts';
import { CalendarExportService } from './services/CalendarExportService.ts';
import { CalendarController } from './controllers/CalendarController.ts';
import { createCalendarRoute } from './routes/CalendarRoute.ts';
import { createRequireStudent } from './middleware/RequireStudent.ts';
import type { NotificationStore, NotificationPreferenceStore } from './types/Notification.ts';
import { NotificationPreferenceRepository } from './repositories/NotificationPreferenceRepository.ts';
import { NotificationRepository } from './repositories/NotificationRepository.ts';
import { NotificationService } from './services/NotificationService.ts';
import type { RequestNoticeAccess } from './services/RequestNotificationAccess.ts';
import { facultyAuthority, requestRuntime, trainingAdministration } from './connections/phaseC.ts';
import { createAdminTrainingAuthorityRoute, type TrainingAdministration } from './routes/AdminTrainingAuthorityRoute.ts';
import { FacultyAppealWindowService } from './services/FacultyAppealWindowService.ts';
import { ParticipationVerificationService } from './services/ParticipationVerificationService.ts';
import { ActivityPolicyPublisher } from './services/ActivityPolicyPublisher.ts';
import { normalActivityEligibility } from './services/ActivityEligibilityEvidence.ts';
import { ExternalEmailClient } from './clients/EmailClient.ts';
import { RegisteredReminderEmailClient } from './clients/RegisteredReminderEmailClient.ts';
import { NotificationController } from './controllers/NotificationController.ts';
import { createNotificationRoute } from './routes/NotificationRoute.ts';
import { randomBytes } from 'node:crypto';
import { promptCanary } from './ai/prompt/systemPrompt.ts';
import { ProjectLimiter } from './ai/limits/ProjectLimiter.ts';
import { RepeatCache } from './ai/limits/RepeatCache.ts';
import { InFlightGuard } from './ai/limits/InFlightGuard.ts';
import { createIpRateLimit } from './middleware/IpRateLimit.ts';
import { FlagService } from './ai/flags/FlagService.ts';
import type { AILimitStores } from './ai/AIGateway.ts';
import { AiFlagRepository } from './repositories/AiFlagRepository.ts';
import type { FlagStore } from './repositories/AiFlagRepository.ts';
import { AiUserQuotaRepository } from './repositories/AiUserQuotaRepository.ts';
import { AiUsageWindowRepository } from './repositories/AiUsageWindowRepository.ts';
import { AiFlagReviewerRepository } from './repositories/AiFlagReviewerRepository.ts';
import type { FlagReviewerStore } from './repositories/AiFlagReviewerRepository.ts';
import { AiFlagNotifier } from './services/AiFlagNotifier.ts';
import { AdminAiFlagRepository } from './repositories/AdminAiFlagRepository.ts';
import type { AdminAiFlagStore } from './repositories/AdminAiFlagRepository.ts';
import { AdminAiFlagService } from './services/AdminAiFlagService.ts';
import { AdminAiFlagController } from './controllers/AdminAiFlagController.ts';
import { AI_FLAGS_REVIEW, createAdminAiFlagsRoute } from './routes/AdminAiFlagsRoute.ts';
import { AdminAiRepository } from './repositories/AdminAiRepository.ts';
import type { AdminAiStore } from './repositories/AdminAiRepository.ts';
import { AdminAIService } from './services/AdminAIService.ts';
import { AdminAIController } from './controllers/AdminAIController.ts';
import { createAdminAIRoute } from './routes/AdminAIRoute.ts';
import { BudgetGuard } from './ai/limits/BudgetGuard.ts';
import { AdminAiKnowledgeService } from './services/AdminAiKnowledgeService.ts';
import { KnowledgeIndexer } from './ai/knowledge/KnowledgeIndexer.ts';
import { withTransaction, writeAudit } from './repositories/AdminAudit.ts';
import type { AuditEntry } from './repositories/AdminAudit.ts';

export interface AppOptions {
	llmClient?: LLMClient,        // tests pass a fake; production uses Gemini
	identityStore?: IdentityStore,       // tests pass fakes for these three;
	settingsSource?: SettingsSource,     // production reads PostgreSQL
	requestLogStore?: RequestLogStore,
	toolDataStore?: ToolDataStore,       // AI lookups; production reads the ai_*_v views as ai_gateway
	classifier?: InputClassifier,        // input check before the model; production calls the Gemini Decisions API
	embeddingClient?: EmbeddingClient,   // RAG (spec 019): tests pass a fake; production uses @google/genai
	knowledgeStore?: KnowledgeStore,     // RAG index; production reads and writes AiKnowledgeChunk as ai_gateway
	trainingSectionStore?: TrainingSectionStore, // section list of the activity form; production reads PostgreSQL
	serviceLinkStore?: ServiceLinkStore, // University Services Hub; production reads PostgreSQL
	passwordCredentialStore?: PasswordCredentialStore, // password change; production reads and writes PostgreSQL
	adminAccessStore?: AdminAccessStore, // System Administration: tests pass fakes, production reads PostgreSQL
	adminUserStore?: AdminUserStore,
	accountPermissionStore?: AccountPermissionStore,
	adminImportStore?: AdminImportStore,
	adminConfigStore?: AdminConfigStore,
	/** specs/020: admin reference data and lookups. */
	referenceDataStore?: ReferenceDataStore,
	adminReportStore?: AdminReportStore,
	adminLookupStore?: AdminLookupStore,
	adminOrganizationMemberStore?: AdminOrganizationMemberStore, // UC-29 membership assignment (spec 011)
	adminRoleStore?: AdminRoleStore,
	adminAuditStore?: AdminAuditStore,
	managerActivityStore?: ManagerActivityStore, // Activity Management (specs/011-activity-management)
	managerLookupStore?: ManagerLookupStore,
	activityPublicStore?: ActivityPublicStore,
	activityAttachmentStore?: ActivityAttachmentStore, // attachments of an activity (spec 011)
	attachmentFileStorage?: AttachmentFileStorage,
	managerImportStore?: ManagerImportStore,
	managerReportStore?: ManagerReportStore,
	registrationStore?: RegistrationStore, // Activity Registration; production reads PostgreSQL
	activityDiscoveryStore?: ActivityDiscoveryStore,
	calendarStore?: CalendarStore,
	notificationStore?: NotificationStore,
	requestNoticeAccess?: RequestNoticeAccess,
	ownedTrainingPolicyPool?: ConstructorParameters<typeof OwnedTrainingPolicyScoreService>[0],
	ownedContributionPopulation?: ConstructorParameters<typeof OwnedTrainingPolicyScoreService>[3],
	trainingEvidenceAuthority?: Pick<FacultyAuthority, 'scoreEvidence' | 'listScoringFaculties'>,
	trainingAdministration?: TrainingAdministration,
	/** Verified on the shared database pool before normal startup. */
	verifiedRestrictedRuntime?: boolean,
	/** Explicit controlled UC-22 connection. Absent in normal startup. */
	manualTrainingEvidencePool?: ConstructorParameters<typeof TrainingEvidenceReviewService>[0],
	requests?: { filing: RecognitionFilingService; ownerReads: StudentRequestReadService; evidence: RequestEvidenceService;
		appeals?: AppealFilingService; mutations?: StudentRequestMutationService; staff?: RequestStaff;
		ownedScorePool?: ConstructorParameters<typeof OwnedTrainingPolicyScoreService>[2] },
	notificationPreferenceStore?: NotificationPreferenceStore,
	aiLimits?: AILimitStores,            // AI pause and usage bars; production reads AiUserQuota, AiUsageWindow and AiRequestLog as ai_gateway
	aiFlagStore?: FlagStore,             // AI flags; production inserts into AiFlag as ai_gateway
	aiFlagReviewerStore?: FlagReviewerStore, // who to notify about a new AI flag; production reads PostgreSQL
	adminAiFlagStore?: AdminAiFlagStore, // AI flag review queue; production reads and reviews AiFlag as app_runtime
	/** Abuse limits of specs/005 design 7.5 (on in production; tests that pass a fake model turn them on here). */
	aiAbuseLimits?: { ipLimitPerMinute?: number, inFlight?: boolean, project?: ProjectLimiter, repeatCache?: RepeatCache, budget?: BudgetGuard },
	adminAiStore?: AdminAiStore,         // AI usage, settings and per-user limits for administrators; production uses app_runtime
	aiKnowledgeAudit?: (entry: AuditEntry) => Promise<void>, // audit rows of knowledge uploads; production writes AuditLog
	quiet?: boolean               // tests turn off request logging
}

// 10 prompts per user per minute (spec FR-011)
const PROMPT_LIMIT = 10;
const PROMPT_WINDOW_MS = 60_000;

/** Builds the Express app without starting it, so tests can start it on any port. */
export function createApp(options: AppOptions = {}) {
	const app = express();
	if (!options.quiet) app.use(morgan('dev'));
	const adminAccess = createRequireAdminAccess(options.adminAccessStore ?? new AdminAccessRepository(DbConnection.pool));
	const attendanceLimits = { maxBytes: config.admin.import.maxBytes, maxRows: config.admin.import.maxRows, maxColumns: DEFAULT_COLUMN_LIMIT };
	const attendance = new ManagerAttendanceController(new AttendanceService(DbConnection.pool, config.admin.import.ttlMinutes));
	const verification = options.verifiedRestrictedRuntime
		? new ParticipationVerificationService(DbConnection.pool,'approved_binding',normalActivityEligibility) : undefined;
	const review = new ParticipationReviewController(new ParticipationReviewService(DbConnection.pool,undefined,undefined,verification));
	const liveFaculty = options.trainingEvidenceAuthority ?? facultyAuthority;
	const scoringFaculty = liveFaculty?.scoreEvidence;
	const manualPool = options.manualTrainingEvidencePool ?? ((facultyAuthority || verification) && DbConnection.pool);
	app.use('/api/v1/manager', createTrainingEvidenceRoute(new TrainingEvidenceReviewService(manualPool ?? DbConnection.pool, {
		faculty: scoringFaculty,
		listFacultyIds: liveFaculty?.listScoringFaculties,
		...(manualPool && reviewedEvidencePublication()),
		...(manualPool && scoringFaculty && { assessment:new TrainingAssessmentPublisher(manualPool,scoringFaculty) }),
	}), adminAccess, verification && process.env.TRAINING_SCORE_ACTIVITY_CLOSURE_ENABLED === 'true'
		? new ActivityScoringClosure(DbConnection.pool) : undefined));
	app.use('/api/v1/manager', createManagerAttendanceRoute(attendance, adminAccess));
	app.use('/api/v1/manager', createAttendanceListRoute(
		new AttendanceListController(new AttendanceListService(DbConnection.pool, config.admin.import.ttlMinutes), attendanceLimits), adminAccess));
	app.use('/api/v1/manager', createManagerParticipationReviewRoute(review, adminAccess, verification,
		verification && new ActivityPolicyPublisher(DbConnection.pool)));
	const requests = options.requests ?? requestRuntime;
	const ownedTrainingScores = new OwnedTrainingPolicyScoreService(options.ownedTrainingPolicyPool ?? DbConnection.pool,
		readRequestScoringContext,requests?.ownedScorePool,options.ownedContributionPopulation);
	app.use('/api/v1', createStudentTrainingPolicyScoreRoute(ownedTrainingScores,adminAccess,
		new TrainingPolicyTextRepository(DbConnection.pool)));
	app.use('/api/v1', createStudentParticipationRoute(new StudentParticipationController(DbConnection.pool), adminAccess));
	app.use('/api/v1/requests', createRequestFilingRoute(requests?.filing, adminAccess, requests?.appeals));
	app.use('/api/v1/requests', createRequestEvidenceRoute(requests?.evidence, adminAccess, !requests?.mutations));
	app.use('/api/v1/requests', createStudentRequestRoute(requests?.ownerReads, adminAccess, requests?.mutations));
	const windows = facultyAuthority && new FacultyAppealWindowService(DbConnection.pool,facultyAuthority.windows);
	const staffRequests = createRequestStaffRoutes(adminAccess, { windows, ...requests?.staff });
	app.use('/api/v1/manager/appeals', staffRequests.review);
	app.use('/api/v1/manager/appeal-windows', staffRequests.windows);
	app.use('/api/v1/admin/training-authority',createAdminTrainingAuthorityRoute(adminAccess,
		options.trainingAdministration ?? trainingAdministration));
	// AI knowledge uploads take up to 200 KB of text, which JSON escaping can grow up to six times (control characters as
	// \u00XX); parsed here first, so the app-wide parser below leaves the body alone. The service still refuses > 200 KB.
	app.use('/api/v1/admin/ai/knowledge', bodyParser.json({ limit: '1300kb' }));
	// 256 KB: a rich document may be up to 100 KB of JSON (spec 011 D-046), the validator reports a bigger one as 400 TOO_LARGE.
	app.use(bodyParser.json({ limit: '256kb' }));

	const llm = options.llmClient ?? new GeminiClient(config.gemini);
	const production = !options.llmClient;
	const abuse = options.aiAbuseLimits ?? {};
	const identityStore = options.identityStore ?? new IdentityRepository(DbConnection.pool);
	const adminAiStore = options.adminAiStore ?? new AdminAiRepository(DbConnection.pool);
	const aiSettings = new AISettings(options.settingsSource ?? new AiSettingsRepository(getAiPool()));
	const requestLogRepository = options.requestLogStore ? null : new AiRequestLogRepository(getAiPool());
	const usageLogger = new UsageLogger(options.requestLogStore ?? requestLogRepository!);
	const notificationService = new NotificationService(
		options.notificationStore ?? new NotificationRepository(DbConnection.pool),
		new ExternalEmailClient(),
		options.notificationPreferenceStore ?? (options.notificationStore ? undefined : new NotificationPreferenceRepository(DbConnection.pool)),
		options.requestNoticeAccess ?? requestRuntime?.noticeAccess,
		new RegisteredReminderEmailClient()
	);
	// Flags and per-user limits (specs/005 FR-015 to FR-020, FR-032). Like the classifier, tests that pass a fake model
	// get neither unless they pass the stores too.
	const aiLimits: AILimitStores | undefined = options.aiLimits ?? (requestLogRepository && !options.llmClient
		? { quotas: new AiUserQuotaRepository(getAiPool()), usage: new AiUsageWindowRepository(getAiPool()), flagHistory: requestLogRepository }
		: undefined);
	const aiFlagStore = options.aiFlagStore ?? (!options.llmClient ? new AiFlagRepository(getAiPool()) : undefined);
	const aiFlags = aiFlagStore && new FlagService(aiFlagStore, {
		notifier: new AiFlagNotifier(options.aiFlagReviewerStore ?? new AiFlagReviewerRepository(DbConnection.pool), notificationService)
	});
	// Retrieval over the training policy (spec 019): one index and one query-embedding cache for the chat and the activity form.
	const knowledgeStore = options.knowledgeStore ?? new AiKnowledgeRepository(getAiPool());
	const embeddings = options.embeddingClient ?? new GeminiEmbeddingClient({
		apiKey: config.gemini.apiKey, backupApiKeys: config.gemini.backupApiKeys, model: config.ai.embeddingModel
	});
	const retriever = new Retriever(knowledgeStore, embeddings);
	// Tests that pass a fake model get no policy tool unless they pass an embedding client too (as with the classifier).
	const policySearch = !options.llmClient || options.embeddingClient ? new RetrieverPolicySearch(retriever) : undefined;
	const gateway = new AIGateway({
		llm,
		settings: aiSettings,
		logger: usageLogger,
		tools: new ToolRegistry(options.toolDataStore ?? new AiToolViewsRepository(getAiPool(), ownedTrainingScores), Date.now, policySearch,
			{ gaps: new TrainingScoreSectionGaps(DbConnection.pool, ownedTrainingScores) }),
		// Tests that pass a fake model get no classifier unless they pass one too.
		classifier: options.classifier
			?? (!options.llmClient && config.ai.classifierModel && config.ai.classifierModel !== 'off'
				? new DecisionClassifier({ apiKey: config.gemini.apiKey, backupApiKeys: config.gemini.backupApiKeys, model: config.ai.classifierModel })
				: undefined),
		flags: aiFlags,
		limits: aiLimits,
		// Per deployment: derived from the history secret (or random per process without one), never the secret itself.
		canary: promptCanary(config.ai.historySecret || randomBytes(16).toString('hex')),
		// Whole-project Gemini limits (design 7.5 layer A), re-seeded from AiRequestLog, and the 2-minute repeat cache.
		// Like the classifier, tests that pass a fake model get neither unless they pass them.
		project: abuse.project ?? (production ? new ProjectLimiter({ counter: requestLogRepository ?? undefined }) : undefined),
		repeatCache: abuse.repeatCache ?? (production ? new RepeatCache() : undefined),
		// Monthly budget stop and alert (FR-027): cost read as ai_gateway, the alert claimed and sent as app_runtime.
		budget: abuse.budget ?? (production && requestLogRepository ? new BudgetGuard({ costs: requestLogRepository, alerts: adminAiStore,
			notifications: notificationService, onError: err => console.error('[AI] budget check failed', err instanceof Error ? err.name : 'error') }) : undefined)
	});
	// One signer for both ends: the service signs each reply, the controller checks the history turns sent back.
	const historySigner = new HistorySigner(config.ai.historySecret);
	const aiController = new AIController(new AIService(gateway, historySigner), historySigner);
	const profileController = new ProfileController(new ProfileService(
		new ProfileRepository(DbConnection.pool),
		InMemoryAuthRepository
	));
	// Password change clears must_change_password (accounts created by an administrator), see PasswordCredentialRepository.
	const passwordController = new PasswordController(
		new PasswordAuthService(options.passwordCredentialStore ?? new PasswordCredentialRepository(DbConnection.pool))
	);
	const requirePermission = createRequirePermission(identityStore);
	const requireStudent = createRequireStudent(identityStore);
	const hubController = new HubController(
		new HubService(options.serviceLinkStore ?? new ServiceLinkRepository(DbConnection.pool))
	);
	const discoveryStore = options.activityDiscoveryStore ?? new ActivityDiscoveryRepository(DbConnection.pool);
	const activityPublicStore = options.activityPublicStore ?? new ActivityPublicRepository(DbConnection.pool);
    const registrationController = new RegistrationController(
        new RegistrationService(options.registrationStore ?? new RegistrationRepository(DbConnection.pool)),
		options.registrationStore && !options.activityDiscoveryStore ? undefined : discoveryStore,
		options.registrationStore && !options.activityPublicStore ? undefined : activityPublicStore
    );
    const calendarStore = options.calendarStore ?? new CalendarRepository(DbConnection.pool);
    const calendarController = new CalendarController(
        new CalendarService(calendarStore),
        calendarStore,
        new CalendarExportService()
    );

	const adminUserStore = options.adminUserStore ?? new AdminUserRepository(DbConnection.pool);
	const adminUserController = new AdminUserController(new AdminUserService(adminUserStore));
	const accountPermissionController = new AccountPermissionController(
		new AccountPermissionService(options.accountPermissionStore ?? new AccountPermissionRepository(DbConnection.pool)));
	const adminConfigRepository = options.adminConfigStore ? null : new AdminConfigRepository(DbConnection.pool);
	const adminConfigStore = options.adminConfigStore ?? adminConfigRepository!;
	const adminConfigController = new AdminConfigController(new AdminConfigService(adminConfigStore));
	const adminReportController = new AdminReportController(new AdminReportService(options.adminReportStore ?? new AdminReportRepository(DbConnection.pool)));
	const adminOrganizationMemberController = new AdminOrganizationMemberController(new AdminOrganizationMemberService(options.adminOrganizationMemberStore ?? new AdminOrganizationMemberRepository(DbConnection.pool)));
	const adminLookupController = new AdminLookupController(new AdminLookupService(options.adminLookupStore ?? new AdminLookupRepository(DbConnection.pool)));
	const importConfig = config.admin.import;
	const adminImportController = new AdminImportController(
		new AdminImportService(
			adminUserStore,
			options.adminImportStore ?? new AdminImportRepository(DbConnection.pool, adminUserStore as AdminUserRepository, adminConfigStore as AdminConfigRepository),
			{ limits: { maxBytes: importConfig.maxBytes, maxRows: importConfig.maxRows, maxColumns: DEFAULT_COLUMN_LIMIT }, ttlMinutes: importConfig.ttlMinutes },
			adminConfigStore
		),
		adminAccess.has,
		importConfig.maxBytes
	);
	const adminRoleController = new AdminRoleController(new AdminRoleService(options.adminRoleStore ?? new AdminRoleRepository(DbConnection.pool)));
	const adminAuditController = new AdminAuditController(new AdminAuditService(options.adminAuditStore ?? new AdminAuditRepository(DbConnection.pool)));

	// Activity Management for managers (specs/011-activity-management): same access chain, scope checked in the service
	const managerActivityRepository = options.managerActivityStore ? null : new ManagerActivityRepository(DbConnection.pool);
	const managerActivityStore = options.managerActivityStore ?? managerActivityRepository!;
	const managerActivityController = new ManagerActivityController(new ManagerActivityService(managerActivityStore));
	const managerAnnouncementController = new ManagerAnnouncementController(new ManagerAnnouncementService(managerActivityStore));
	const managerReportService = new ManagerReportService(options.managerReportStore ?? new ManagerReportRepository(DbConnection.pool), managerActivityStore);
	const managerReportController = new ManagerReportController(managerReportService);
	const managerExportController = new ManagerExportController(new ManagerExportService(managerReportService));
	const managerLookupController = new ManagerLookupController(new ManagerLookupService(options.managerLookupStore ?? new ManagerLookupRepository(DbConnection.pool)));
	const notificationController = new NotificationController(notificationService);
	const adminAiFlagController = new AdminAiFlagController(new AdminAiFlagService(options.adminAiFlagStore ?? new AdminAiFlagRepository(DbConnection.pool)));
	const managerImportStore = options.managerImportStore ?? new ManagerImportRepository(DbConnection.pool, (managerActivityRepository ?? new ManagerActivityRepository(DbConnection.pool)));
	const managerImportController = new ManagerImportController(
		new ManagerImportService(managerImportStore, { limits: { maxBytes: config.admin.import.maxBytes, maxRows: config.admin.import.maxRows, maxColumns: DEFAULT_COLUMN_LIMIT }, ttlMinutes: config.admin.import.ttlMinutes }),
		config.admin.import.maxBytes
	);
	const activityAttachmentService = new ActivityAttachmentService(
		managerActivityStore,
		options.activityAttachmentStore ?? new ActivityAttachmentRepository(DbConnection.pool),
		options.attachmentFileStorage ?? new ActivityAttachmentStorage(config.attachments.directory)
	);
	const managerAttachmentController = new ManagerAttachmentController(activityAttachmentService);
	const activityPublicController = new ActivityPublicController(new ActivityPublicService(activityPublicStore), activityAttachmentService);

	const trainingSectionController = new TrainingSectionController(
		options.trainingSectionStore ?? new TrainingSectionRepository(DbConnection.pool),
		new SectionSuggester({ llm, retriever, store: knowledgeStore, settings: aiSettings, logger: usageLogger })
	);

	// Versioned session API (openapi.yaml /auth/*); the legacy /api/auth routes below stay as they are.
	app.use('/api/v1/auth', createSessionV1Route(new SessionController(new SessionService(
		new SessionRepository(DbConnection.pool),
		new ProfileRepository(DbConnection.pool)
	))));
	app.use('/api/auth', createSessionRoute(DbConnection.pool));
	app.use('/api/auth', AuthRoute);
	// One router (and one rate limiter) on both paths: /api/v1/ai is the versioned base the web client's
	// /api/backend forwarder reaches (client specs/011 issue #6); /api/ai stays for existing callers.
	app.use(['/api/v1/ai', '/api/ai'], createAIRoute(aiController, {
		...(abuse.ipLimitPerMinute ?? (production ? config.ai.ipLimitPerMinute : undefined)
			? { ipLimit: createIpRateLimit(abuse.ipLimitPerMinute ?? config.ai.ipLimitPerMinute, { proxyHops: config.ai.trustedProxyHops }) } : {}),
		...(abuse.inFlight ?? production ? { inFlight: new InFlightGuard().middleware() } : {}),
		rateLimit: createRateLimiter(PROMPT_LIMIT, PROMPT_WINDOW_MS),
		loadIdentity: createLoadIdentity(identityStore),
		requirePermission
	}));
	app.use('/api/v1/profile/avatar', createAvatarRoute(new AvatarService(
		new AvatarRepository(DbConnection.pool),
		new AvatarFileStorage()
	)));
	app.use('/api/v1/profile', createProfileRoute(profileController, passwordController));
	// University Services Hub (specs/007-university-service-hub); versioned paths as in docs/api/openapi.yaml
	app.use('/api/v1/hub', createHubRoute(hubController, { requirePermission }));
	app.use('/api/v1/admin/services', createAdminServicesRoute(hubController, { requirePermission }));
	// System Administration (specs/010-system-admin): contract envelope, permission checked from the database per request
	app.use('/api/v1/admin/users', createAdminUsersRoute(adminUserController, adminAccess, accountPermissionController));
	app.use('/api/v1/admin/activity-categories', createAdminCategoriesRoute(adminConfigController, adminAccess));
	app.use('/api/v1/admin/score-criteria', createAdminCriteriaRoute(adminConfigController, adminAccess));
	app.use('/api/v1/admin/semesters', createAdminSemestersRoute(adminLookupController, adminAccess));
	const referenceDataController = new ReferenceDataController(new ReferenceDataService(options.referenceDataStore ?? new ReferenceDataRepository(DbConnection.pool)));
	app.use('/api/v1/admin/organizations', createAdminOrganizationsRoute(adminLookupController, adminAccess, referenceDataController.create('organization')));
	app.use('/api/v1/admin/organizations', createAdminOrganizationMembersRoute(adminOrganizationMemberController, adminAccess));
	app.use('/api/v1/admin/organizations', createAdminOrganizationWritesRoute(referenceDataController, adminAccess));
	app.use('/api/v1/admin', createAdminReferenceDataRoute(referenceDataController, adminAccess));
	app.use('/api/v1/lookups', createLookupsRoute(referenceDataController));
	app.use('/api/v1/admin/training-assessments', createTrainingPolicyRoute(new TrainingPolicyRepository(DbConnection.pool), adminAccess));
	app.use('/api/v1/admin/reports', createAdminReportsRoute(adminReportController, adminAccess));
	app.use('/api/v1/admin/imports', createAdminImportsRoute(adminImportController, adminAccess));
	app.use('/api/v1/admin/faculties', createAdminFacultiesRoute(adminUserController, adminAccess));
	app.use('/api/v1/admin/roles', createAdminRolesRoute(adminRoleController, adminAccess));
	app.use('/api/v1/admin/permissions', createAdminPermissionsRoute(adminRoleController, adminAccess));
	app.use('/api/v1/admin/audit-logs', createAdminAuditRoute(adminAuditController, adminAccess));
	app.use('/api/v1/admin/ai/flags', createAdminAiFlagsRoute(adminAiFlagController, adminAccess));
	app.use('/api/v1/admin/ai', createAdminAIRoute(new AdminAIController(new AdminAIService(adminAiStore),
		userId => adminAccess.has(userId, AI_FLAGS_REVIEW),
		new AdminAiKnowledgeService(knowledgeStore, new KnowledgeIndexer(knowledgeStore, embeddings),
			options.aiKnowledgeAudit ?? (entry => withTransaction(DbConnection.pool, client => writeAudit(client, entry))))), adminAccess));
	// Activity Management (specs/011-activity-management)
	app.use('/api/v1/manager/activities/:activityId/attachments', createManagerAttachmentsRoute(managerAttachmentController, adminAccess));
	app.use('/api/v1/manager/activities/:activityId/announcements', createManagerAnnouncementsRoute(managerAnnouncementController, adminAccess));
	app.use('/api/v1/manager/activities', createManagerActivitiesRoute(managerActivityController, adminAccess));
	app.use('/api/v1/manager/organizations', createManagerOrganizationsRoute(managerLookupController, adminAccess));
	app.use('/api/v1/manager/faculties', createManagerFacultiesRoute(managerLookupController, adminAccess));
	app.use('/api/v1/manager/categories', createManagerCategoriesRoute(managerLookupController, adminAccess));
	app.use('/api/v1/manager/semesters', createManagerSemestersRoute(managerLookupController, adminAccess));
	app.use('/api/v1/manager/training-sections', createManagerTrainingSectionsRoute(trainingSectionController, adminAccess));
	app.use('/api/v1/manager/imports', createManagerImportRoute(managerImportController, adminAccess));
	app.use('/api/v1/manager/reports', createManagerExportRoute(managerExportController, adminAccess));
	app.use('/api/v1/manager/reports', createManagerReportsRoute(managerReportController, adminAccess));
	// Discovery routes precede Registration so the catalog and follow paths have one owner.
	const activityPublicRoute = createActivityPublicRoute(activityPublicController, adminAccess);
	const preferInjectedPublicStore = options.activityPublicStore !== undefined && options.registrationStore === undefined;
	if (preferInjectedPublicStore) app.use('/api/v1/activities', activityPublicRoute);
	app.use('/api/v1/activities', createActivityDiscoveryRoute(
		new ActivityDiscoveryController(discoveryStore),
		{ requirePermission }
	));
	app.use('/api/v1/activities', createActivityRegistrationRoute(registrationController, { requirePermission }));
	if (!preferInjectedPublicStore) app.use('/api/v1/activities', activityPublicRoute);
	app.use('/api/v1/registrations', createMyRegistrationsRoute(registrationController, { requirePermission }));
	app.use('/api/v1/calendar', createCalendarRoute(calendarController, { requireStudent }));
	app.use('/api/v1/manager', createManagerRegistrationRoute(registrationController, { requirePermission }));
	app.use('/api/v1/notifications', createNotificationRoute(notificationController, identityStore));
	app.get('/', rootCallback);
	app.get('/health', healthCallback);
	app.use(nonexistentRouteCallback);
	app.use(errorHandler);

	return app;
}
