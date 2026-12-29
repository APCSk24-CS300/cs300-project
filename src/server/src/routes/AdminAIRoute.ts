import { Router } from 'express';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import type { AdminAIController } from '../controllers/AdminAIController.ts';
import { HTTPMethod } from '../enums/HTTPMethod.ts';

export const AI_USAGE_READ = 'ai.usage.read';
export const AI_SETTINGS_MANAGE = 'ai.settings.manage';
export const AI_KNOWLEDGE_MANAGE = 'ai.knowledge.manage';

/**
 * AI usage, request metadata, settings and per-user limits, mounted at /api/v1/admin/ai (specs/003 T048,
 * contracts/ai-admin-api.md). The flag queue has its own router at /api/v1/admin/ai/flags.
 */
export function createAdminAIRoute(controller: AdminAIController, access: AdminAccess): Router {
	const router: Router = Router();
	const usage = access.permission(AI_USAGE_READ);
	const settings = access.permission(AI_SETTINGS_MANAGE);
	const get = access.method([HTTPMethod.GET]);
	const getPut = access.method([HTTPMethod.GET, HTTPMethod.PUT]);

	router.all('/usage/summary', get, ...usage, controller.summary);
	router.all('/usage/series', get, ...usage, controller.series);
	router.all('/usage/top-users', get, ...usage, controller.topUsers);
	router.all('/requests', get, ...usage, controller.requests);
	router.all('/requests/:requestId', get, ...usage, controller.request);
	router.all('/settings', getPut, ...settings, access.json([HTTPMethod.PUT]),
		(req, res) => (req.method === HTTPMethod.PUT ? controller.updateSettings(req, res) : controller.settings(req, res)));
	router.all('/users/:userId/quota', getPut, ...settings, access.json([HTTPMethod.PUT]),
		(req, res) => (req.method === HTTPMethod.PUT ? controller.updateQuota(req, res) : controller.quota(req, res)));
	const knowledge = access.permission(AI_KNOWLEDGE_MANAGE);
	router.all('/knowledge', access.method([HTTPMethod.GET, HTTPMethod.POST]), ...knowledge, access.json([HTTPMethod.POST]),
		(req, res) => (req.method === HTTPMethod.POST ? controller.uploadKnowledge(req, res) : controller.knowledge(req, res)));
	router.all('/knowledge/:sourceType/:sourceId', access.method([HTTPMethod.DELETE]), ...knowledge, access.json([HTTPMethod.DELETE]),
		controller.removeKnowledge);

	return router;
}
