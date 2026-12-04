import { Router } from 'express';
import type { Request, Response, NextFunction, RequestHandler } from 'express';
import type { RegistrationController } from '../controllers/RegistrationController.ts';
import ValidatorMiddleware from '../middleware/ValidatorMiddleware.ts';
import { HTTPMethod } from '../enums/HTTPMethod.ts';

export interface RegistrationRouteMiddleware {
	requirePermission: (permissionCode: string) => RequestHandler
}

/** Existing permissions (src/db/seed_lookups_and_junctions.sql): students register, managers review. */
export const REGISTRATION_CREATE = 'registration.create';
export const REGISTRATION_REVIEW = 'registration.review';

/** Checks Content-Type only for methods that carry a JSON body. */
function jsonBodyFor(methods: string[]): RequestHandler {
	return (req: Request, res: Response, next: NextFunction) =>
		methods.includes(req.method) ? ValidatorMiddleware.validateContentType(req, res, next) : next();
}

/**
 * Student activity routes, mounted at /api/v1/activities. Check order: method, token, permission,
 * content type (POST), controller. src/specs/006-activity-registration/contracts/registration-api.md
 */
export function createActivityRegistrationRoute(controller: RegistrationController, mw: RegistrationRouteMiddleware): Router {
	const router: Router = Router();
	const guard = [ValidatorMiddleware.validateAccessToken, mw.requirePermission(REGISTRATION_CREATE)];

	// Declared before '/:activityId' so "open" is never read as an activity id.
	router.all('/open', ValidatorMiddleware.validateMethod([HTTPMethod.GET]), ...guard, controller.listOpen);
	// Activity descriptions are public. When a caller is signed in, the optional token adds their
	// own registration and Follow state to the response; mutations below remain permission guarded.
	router.all('/:activityId', ValidatorMiddleware.validateMethod([HTTPMethod.GET]), ValidatorMiddleware.validateOptionalAccessToken, controller.getActivity);
	router.all('/:activityId/registrations',
		ValidatorMiddleware.validateMethod([HTTPMethod.POST]), ...guard, jsonBodyFor([HTTPMethod.POST]), controller.register);

	return router;
}

/** The student's own registrations, mounted at /api/v1/registrations. */
export function createMyRegistrationsRoute(controller: RegistrationController, mw: RegistrationRouteMiddleware): Router {
	const router: Router = Router();
	const guard = [ValidatorMiddleware.validateAccessToken, mw.requirePermission(REGISTRATION_CREATE)];

	router.all('/me', ValidatorMiddleware.validateMethod([HTTPMethod.GET]), ...guard, controller.listMine);
	router.all('/:registrationId',
		ValidatorMiddleware.validateMethod([HTTPMethod.GET, HTTPMethod.DELETE]), ...guard,
		(req: Request, res: Response) => req.method === HTTPMethod.DELETE ? controller.leaveWaitlist(req, res) : controller.getMine(req, res));
	// No body: cancellation needs nothing but the id.
	router.all('/:registrationId/cancel', ValidatorMiddleware.validateMethod([HTTPMethod.POST]), ...guard, controller.cancelMine);

	return router;
}

/** Registration management for Activity Managers, mounted at /api/v1/manager. Assignment is checked by the service. */
export function createManagerRegistrationRoute(controller: RegistrationController, mw: RegistrationRouteMiddleware): Router {
	const router: Router = Router();
	const guard = [ValidatorMiddleware.validateAccessToken, mw.requirePermission(REGISTRATION_REVIEW)];

	router.all('/registrations/activities', ValidatorMiddleware.validateMethod([HTTPMethod.GET]), ...guard, controller.listManaged);
	router.all('/activities/:activityId/registrations',
		ValidatorMiddleware.validateMethod([HTTPMethod.GET]), ...guard, controller.listForManager);
	router.all('/registrations/:registrationId/cancel',
		ValidatorMiddleware.validateMethod([HTTPMethod.POST]), ...guard, jsonBodyFor([HTTPMethod.POST]), controller.cancelByManager);

	return router;
}
