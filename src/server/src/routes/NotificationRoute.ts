import { Router } from 'express';
import ValidatorMiddleware from '../middleware/ValidatorMiddleware.ts';
import { HTTPMethod } from '../enums/HTTPMethod.ts';
import type { NotificationController } from '../controllers/NotificationController.ts';

export function createNotificationRoute(controller: NotificationController): Router {
	const router = Router();
	const inboxGuard = [
		ValidatorMiddleware.validateAccessToken
	];

	router.all('/', ValidatorMiddleware.validateMethod([HTTPMethod.GET]), ...inboxGuard, controller.list);
	router.all('/unread-count', ValidatorMiddleware.validateMethod([HTTPMethod.GET]), ...inboxGuard, controller.unreadCount);
	router.all('/:notificationId/read',
		ValidatorMiddleware.validateMethod([HTTPMethod.PATCH]), ...inboxGuard, controller.markRead);
	router.all('/:notificationId/delivery/retry',
		ValidatorMiddleware.validateMethod([HTTPMethod.POST]), ...inboxGuard, controller.retry);
	return router;
}
