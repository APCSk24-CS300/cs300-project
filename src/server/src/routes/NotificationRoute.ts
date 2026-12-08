import { Router } from 'express';
import ValidatorMiddleware from '../middleware/ValidatorMiddleware.ts';
import { HTTPMethod } from '../enums/HTTPMethod.ts';
import type { NotificationController } from '../controllers/NotificationController.ts';
import type { IdentityStore } from '../repositories/IdentityRepository.ts';
import { ServiceResponse } from '../types/ServiceResponse.ts';

export function createNotificationRoute(controller: NotificationController, identity: Pick<IdentityStore, 'getRoles'>): Router {
	const router = Router();
	const recipientRole = async (_req: import('express').Request, res: import('express').Response, next: import('express').NextFunction) => {
		const sub = (res.locals.user as { sub?: unknown } | undefined)?.sub;
		if (typeof sub !== 'string') return forbidden(res);
		try {
			const roles = await identity.getRoles(sub);
			if (roles.includes('student') || roles.includes('manager')) {
				res.locals.notificationRole = roles.includes('student') ? 'student' : 'manager';
				return next();
			}
			return forbidden(res);
		} catch {
			const response = new ServiceResponse();
			response.success = false;
			response.statusCode = 503;
			response.payload = { message: 'The service is temporarily unavailable, please try again later' };
			return void res.status(503).json(response.get());
		}
	};
	const inboxGuard = [ValidatorMiddleware.validateAccessToken, recipientRole];

	router.all('/', ValidatorMiddleware.validateMethod([HTTPMethod.GET]), ...inboxGuard, controller.list);
	router.all('/preferences',
		ValidatorMiddleware.validateMethod([HTTPMethod.GET, HTTPMethod.PATCH]), ...inboxGuard,
		(req, res, next) => (req.method === 'PATCH' ? controller.updatePreferences(req, res) : controller.getPreferences(req, res)).catch(next));
	router.all('/unread-count', ValidatorMiddleware.validateMethod([HTTPMethod.GET]), ...inboxGuard, controller.unreadCount);
	router.all('/:notificationId/read',
		ValidatorMiddleware.validateMethod([HTTPMethod.PATCH]), ...inboxGuard, controller.markRead);
	router.all('/:notificationId/target',
		(_req,res,next) => { res.set('Cache-Control','private, no-store'); next(); },
		ValidatorMiddleware.validateMethod([HTTPMethod.GET]), ...inboxGuard, controller.target);
	router.all('/:notificationId/delivery/retry',
		ValidatorMiddleware.validateMethod([HTTPMethod.POST]), ...inboxGuard, controller.retry);
	return router;
}

function forbidden(res: import('express').Response): void {
	const response = new ServiceResponse();
	response.success = false;
	response.statusCode = 403;
	response.payload = { message: 'You do not have permission to do this' };
	void res.status(403).json(response.get());
}
