import { Router } from 'express';
import type { RequestHandler } from 'express';
import type { CalendarController } from '../controllers/CalendarController.ts';
import ValidatorMiddleware from '../middleware/ValidatorMiddleware.ts';
import { HTTPMethod } from '../enums/HTTPMethod.ts';

export interface CalendarRouteMiddleware {
	requireStudent: RequestHandler
}

/** The authenticated student's read-only calendar, mounted at /api/v1/calendar. */
export function createCalendarRoute(controller: CalendarController, mw: CalendarRouteMiddleware): Router {
	const router = Router();
	router.all('/', ValidatorMiddleware.validateMethod([HTTPMethod.GET]), ValidatorMiddleware.validateContractAccessToken,
		mw.requireStudent, controller.getCalendar);
	return router;
}
