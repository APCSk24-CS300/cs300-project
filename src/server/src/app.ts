import { createSessionRoute } from './routes/SessionRoute.ts';
import { createAvatarRoute } from './routes/AvatarRoute.ts';
import { AvatarService } from './services/AvatarService.ts';
import { AvatarFileStorage } from './services/AvatarFileStorage.ts';
import { AvatarRepository } from './repositories/AvatarRepository.ts';
// libs
import express from 'express';
import bodyParser from 'body-parser';
import morgan from 'morgan';

// modules
import config from './config/config.ts';
import { GeminiClient } from './clients/GeminiClient.ts';
import type { LLMClient } from './clients/LLMClient.ts';
import { AIService } from './services/AIService.ts';
import { AIController } from './controllers/AIController.ts';
import { createRateLimiter } from './middleware/RateLimitMiddleware.ts';
import { createLoadIdentity } from './middleware/LoadIdentity.ts';
import { createRequirePermission } from './middleware/RequirePermission.ts';
import { AIGateway } from './ai/AIGateway.ts';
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
import AuthService from './services/AuthService.ts';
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
import { createProfileRoute } from './routes/ProfileRoute.ts';
import { createSessionV1Route } from './routes/SessionV1Route.ts';
import { SessionController } from './controllers/SessionController.ts';
import { SessionService } from './services/SessionService.ts';
import { SessionRepository } from './repositories/SessionRepository.ts';
import { createHubRoute, createAdminServicesRoute } from './routes/HubRoute.ts';
import {
	createActivityRegistrationRoute, createMyRegistrationsRoute, createManagerRegistrationRoute
} from './routes/RegistrationRoute.ts';

// callbacks
import errorHandler from './middleware/errorHandler.ts';
import { rootCallback } from './middleware/rootCallback.ts';
import { healthCallback } from './middleware/healthCallback.ts';
import { nonexistentRouteCallback } from './middleware/nonexistentRouteCallback.ts';
import { ActivityDiscoveryController } from './controllers/ActivityDiscoveryController.ts';
import { ActivityDiscoveryRepository } from './repositories/ActivityDiscoveryRepository.ts';
import { createActivityDiscoveryRoute } from './routes/ActivityDiscoveryRoute.ts';
import type { ActivityDiscoveryStore } from './types/ActivityDiscovery.ts';

export interface AppOptions {
	llmClient?: LLMClient,        // tests pass a fake; production uses Gemini
	identityStore?: IdentityStore,       // tests pass fakes for these three;
	settingsSource?: SettingsSource,     // production reads PostgreSQL
	requestLogStore?: RequestLogStore,
	toolDataStore?: ToolDataStore,       // AI lookups; production reads the ai_*_v views as ai_gateway
	serviceLinkStore?: ServiceLinkStore, // University Services Hub; production reads PostgreSQL
	registrationStore?: RegistrationStore, // Activity Registration; production reads PostgreSQL
	activityDiscoveryStore?: ActivityDiscoveryStore,
	quiet?: boolean               // tests turn off request logging
}

// 10 prompts per user per minute (spec FR-011)
const PROMPT_LIMIT = 10;
const PROMPT_WINDOW_MS = 60_000;

/** Builds the Express app without starting it, so tests can start it on any port. */
export function createApp(options: AppOptions = {}) {
	const app = express();
	app.use(bodyParser.json());
	if (!options.quiet) app.use(morgan('dev'));

	const llm = options.llmClient ?? new GeminiClient(config.gemini);
	const identityStore = options.identityStore ?? new IdentityRepository(DbConnection.pool);
	const gateway = new AIGateway({
		llm,
		settings: new AISettings(options.settingsSource ?? new AiSettingsRepository(getAiPool())),
		logger: new UsageLogger(options.requestLogStore ?? new AiRequestLogRepository(getAiPool())),
		tools: new ToolRegistry(options.toolDataStore ?? new AiToolViewsRepository(getAiPool()))
	});
	const aiController = new AIController(new AIService(gateway));
	const profileController = new ProfileController(new ProfileService(
		new ProfileRepository(DbConnection.pool),
		InMemoryAuthRepository
	));
	const passwordController = new PasswordController(
		AuthService
	);
	const requirePermission = createRequirePermission(identityStore);
	const hubController = new HubController(
		new HubService(options.serviceLinkStore ?? new ServiceLinkRepository(DbConnection.pool))
	);
	const discoveryStore = options.activityDiscoveryStore ?? new ActivityDiscoveryRepository(DbConnection.pool);
    const registrationController = new RegistrationController(
        new RegistrationService(options.registrationStore ?? new RegistrationRepository(DbConnection.pool)), options.registrationStore && !options.activityDiscoveryStore ? undefined : discoveryStore
    );

	// Versioned session API (openapi.yaml /auth/*); the legacy /api/auth routes below stay as they are.
	app.use('/api/v1/auth', createSessionV1Route(new SessionController(new SessionService(
		new SessionRepository(DbConnection.pool),
		new ProfileRepository(DbConnection.pool)
	))));
	app.use('/api/auth', createSessionRoute(DbConnection.pool));
	app.use('/api/auth', AuthRoute);
	// One router (and one rate limiter) on both paths: /api/v1/ai is the versioned base the web client's
	// /api/backend forwarder reaches (client specs/007 issue #6); /api/ai stays for existing callers.
	app.use(['/api/v1/ai', '/api/ai'], createAIRoute(aiController, {
		rateLimit: createRateLimiter(PROMPT_LIMIT, PROMPT_WINDOW_MS),
		loadIdentity: createLoadIdentity(identityStore),
		requirePermission
	}));
	app.use('/api/v1/profile/avatar', createAvatarRoute(new AvatarService(
		new AvatarRepository(DbConnection.pool),
		new AvatarFileStorage()
	)));
	app.use('/api/v1/profile', createProfileRoute(profileController, passwordController));
	// University Services Hub (specs/004-university-service-hub); versioned paths as in docs/api/openapi.yaml
	app.use('/api/v1/hub', createHubRoute(hubController, { requirePermission }));
	app.use('/api/v1/admin/services', createAdminServicesRoute(hubController, { requirePermission }));
	// Discovery routes precede Registration so the catalog and follow paths have one owner.
	app.use('/api/v1/activities', createActivityDiscoveryRoute(
		new ActivityDiscoveryController(discoveryStore),
		{ requirePermission }
	));
	app.use('/api/v1/activities', createActivityRegistrationRoute(registrationController, { requirePermission }));
	app.use('/api/v1/registrations', createMyRegistrationsRoute(registrationController, { requirePermission }));
	app.use('/api/v1/manager', createManagerRegistrationRoute(registrationController, { requirePermission }));
	app.get('/', rootCallback);
	app.get('/health', healthCallback);
	app.use(nonexistentRouteCallback);
	app.use(errorHandler);

	return app;
}
