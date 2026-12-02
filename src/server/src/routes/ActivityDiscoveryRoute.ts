import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { ActivityDiscoveryController } from '../controllers/ActivityDiscoveryController.ts';
import ValidatorMiddleware from '../middleware/ValidatorMiddleware.ts';
import { HTTPMethod } from '../enums/HTTPMethod.ts';

export const ACTIVITY_DISCOVERY_PERMISSION = 'activity.discovery.read';
const FOLLOW_PERMISSION = 'registration.create';
export interface ActivityDiscoveryRouteMiddleware { requirePermission: (code: string) => RequestHandler }

/** Mounted at /api/v1/activities. The detail route is shared with Activity Registration at integration. */
export function createActivityDiscoveryRoute(controller: ActivityDiscoveryController, mw: ActivityDiscoveryRouteMiddleware): Router {
	const router = Router();
	const auth = [ValidatorMiddleware.validateAccessToken, mw.requirePermission(ACTIVITY_DISCOVERY_PERMISSION)];
    const student = [ValidatorMiddleware.validateAccessToken, mw.requirePermission(FOLLOW_PERMISSION)];
	router.all('/landing', ValidatorMiddleware.validateMethod([HTTPMethod.GET]), controller.landing);
	router.all('/', ValidatorMiddleware.validateMethod([HTTPMethod.GET]), ...auth, controller.list);
	router.all('/me/followed', ValidatorMiddleware.validateMethod([HTTPMethod.GET]), ...student, controller.followed);
	router.all('/:activityId/follow', ValidatorMiddleware.validateMethod([HTTPMethod.POST, HTTPMethod.DELETE]), ...student,
		(req, res) => req.method === HTTPMethod.POST ? controller.setFollow(true)(req, res) : controller.setFollow(false)(req, res));
	return router;
}
