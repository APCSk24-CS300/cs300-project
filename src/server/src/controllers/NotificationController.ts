import type { Request, Response } from 'express';
import type { NotificationService } from '../services/NotificationService.ts';
import { generate200Response } from '../helper/generate200Response.ts';
import { generate400Response } from '../helper/generate400Response.ts';
import { generate404Response } from '../helper/generate404Response.ts';
import { generate503Response } from '../helper/generate503Response.ts';
import { ServiceResponse } from '../types/ServiceResponse.ts';

function userId(res: Response): string {
	return String((res.locals.user as { sub?: unknown } | undefined)?.sub);
}

function guarded(res: Response, kind: string, work: () => Promise<void>): Promise<void> {
	return work().catch(error => {
		console.error(`[NOTIFICATION] ${new Date().toISOString()} user=${userId(res)} kind=${kind}_failed`, error);
		const response = generate503Response('Notifications are temporarily unavailable, please try again later');
		return void res.status(response.statusCode).json(response.get());
	});
}

export class NotificationController {
	private readonly service: NotificationService;

	constructor(service: NotificationService) {
		this.service = service;
	}

	getPreferences = (_req: Request, res: Response): Promise<void> => guarded(res, 'preferences_get', async () => {
		const response = generate200Response(await this.service.getPreferences(userId(res)));
		void res.status(response.statusCode).json(response.get());
	});

	updatePreferences = (req: Request, res: Response): Promise<void> => guarded(res, 'preferences_update', async () => {
		const result = await this.service.updatePreferences(userId(res), req.body);
		if ('kind' in result) {
			const response = generate400Response(result.message);
			response.payload = { ...response.payload, data: { code: result.code } };
			return void res.status(response.statusCode).json(response.get());
		}
		const response = generate200Response(result);
		void res.status(response.statusCode).json(response.get());
	});

	list = (req: Request, res: Response): Promise<void> => guarded(res, 'list', async () => {
		const page = Math.max(1, Number(req.query.page ?? 1) || 1);
		const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 20) || 20));
		const unreadOnly = req.query.unreadOnly === 'true';
		const data = await this.service.list(userId(res), page, limit, unreadOnly);
		const response = generate200Response({
			items: data.items,
			pagination: {
				page: data.page,
				limit: data.limit,
				totalItems: data.total,
				totalPages: Math.max(1, Math.ceil(data.total / data.limit))
			},
			unreadCount: data.unreadCount
		});
		void res.status(response.statusCode).json(response.get());
	});

	unreadCount = (_req: Request, res: Response): Promise<void> => guarded(res, 'unread_count', async () => {
		const unreadCount = await this.service.unreadCount(userId(res));
		const response = generate200Response({ unreadCount });
		void res.status(response.statusCode).json(response.get());
	});

	markRead = (req: Request, res: Response): Promise<void> => guarded(res, 'mark_read', async () => {
		const result = await this.service.markRead(userId(res), String(req.params.notificationId));
		if ('kind' in result) {
			const response = generate404Response('This notification does not exist');
			return void res.status(response.statusCode).json(response.get());
		}
		const response = generate200Response(result);
		void res.status(response.statusCode).json(response.get());
	});

	target = (req: Request, res: Response): Promise<void> => guarded(res, 'target', async () => {
		const role = res.locals.notificationRole as 'student' | 'manager';
		const result = await this.service.resolveNotificationTarget(userId(res), role, String(req.params.notificationId));
		if ('kind' in result) {
			const response = generate404Response('This notification does not exist');
			return void res.status(response.statusCode).json(response.get());
		}
		const response = generate200Response(result);
		void res.status(response.statusCode).json(response.get());
	});

	retry = (req: Request, res: Response): Promise<void> => guarded(res, 'retry', async () => {
		const result = await this.service.retryEmail(userId(res), String(req.params.notificationId));
		if ('kind' in result) {
			if (result.kind === 'not_found') {
				const response = generate404Response('This notification does not exist');
				return void res.status(response.statusCode).json(response.get());
			}
			const response = new ServiceResponse();
			response.success = false;
			response.statusCode = 409;
			response.payload = { message: result.kind === 'delivery_sent'
				? 'Email delivery is already sent'
				: result.kind === 'delivery_in_progress'
					? 'Email delivery is already in progress'
					: 'Email delivery retry limit has been reached' };
			return void res.status(response.statusCode).json(response.get());
		}
		const response = generate200Response(result);
		void res.status(response.statusCode).json(response.get());
	});
}
