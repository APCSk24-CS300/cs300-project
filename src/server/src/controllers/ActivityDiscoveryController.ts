import type { Request, Response } from 'express';
import type { ActivityDiscoveryStore } from '../types/ActivityDiscovery.ts';
import { ActivityDiscoveryService } from '../services/ActivityDiscoveryService.ts';
import { InvalidDiscoveryFilter, validateActivityDiscoveryQuery } from '../helper/validateActivityDiscoveryQuery.ts';
import { generate409Response } from '../helper/generate409Response.ts';
import { generate200Response } from '../helper/generate200Response.ts';
import { generate400Response } from '../helper/generate400Response.ts';
import { generate404Response } from '../helper/generate404Response.ts';
import { generate503Response } from '../helper/generate503Response.ts';

const send = (res: Response, response: { statusCode: number; get(): unknown }) => { res.status(response.statusCode).json(response.get()); };
const userId = (res: Response) => String((res.locals.user as { sub?: unknown } | undefined)?.sub ?? '');
const failed = (res: Response, kind: string, error: unknown) => {
	console.error(`[ACTIVITY_DISCOVERY] ${new Date().toISOString()} user=${userId(res)} kind=${kind}_failed`, error);
	send(res, generate503Response('Activity discovery is temporarily unavailable, please try again later'));
};

/** HTTP adapter for Activity Discovery. Registration behavior remains in the Registration feature. */
export class ActivityDiscoveryController {
	private readonly store: ActivityDiscoveryStore;
    private readonly service: ActivityDiscoveryService;
	constructor(store: ActivityDiscoveryStore) { this.store = store; this.service = new ActivityDiscoveryService(store); }

	landing = async (_req: Request, res: Response): Promise<void> => {
		try {
			const all = await this.store.list('', {});
			const homepage = all.filter((activity) => activity.id.startsWith('act-'));
			const selected = (homepage.length ? homepage : all).filter((activity) => activity.startsAt && activity.endsAt).slice(0, 5);
			const images: Record<string, string> = {
				'act-001': '/images/landing/highlight-activities.png',
				'act-002': '/images/landing/highlight-journey.png',
				'act-003': '/images/landing/activity-placeholder.png',
				'act-005': '/images/landing/highlight-campus.png'
			};
			const cards = selected.map((activity) => ({
				id: activity.id, title: activity.title, image_url: images[activity.id] ?? null,
				categories: [activity.category], start_time: activity.startsAt!, end_time: activity.endsAt!,
				location: activity.location,
				registration_status: activity.registrationState === 'full' ? 'closed' : activity.registrationState
			}));
			res.status(200).json({ data: { featured: cards.slice(0, 2), upcoming: cards.slice(2) } });
		} catch (error) { failed(res, 'landing', error); }
	};

	list = async (req: Request, res: Response): Promise<void> => {
		try {
            const parsed = validateActivityDiscoveryQuery(req.query as Record<string,unknown>);
            if (!parsed.ok) return send(res,generate400Response('Invalid activity search',parsed.errors));

			const { page, limit } = parsed.paging;
			// One extra row tells whether another page exists without a second COUNT query.
			const rows = await this.store.list(userId(res), parsed.value, undefined, { offset: (page - 1) * limit, limit: limit + 1 });
			const scoreCriteria=page===1?await this.store.publishedScoreCriteria?.():undefined;
			send(res, generate200Response({items:rows.slice(0, limit),filters:parsed.value,pagination:{page,limit,hasMore:rows.length > limit},...(scoreCriteria!==undefined?{scoreCriteria}:{})}));
		} catch (error) { if (error instanceof InvalidDiscoveryFilter) return send(res,generate400Response('Invalid activity search',[{field:error.field,code:'UNKNOWN_FILTER_VALUE',message:error.message}])); failed(res, 'list', error); }
	};

	followed = async (_req: Request, res: Response): Promise<void> => {
		try { send(res, generate200Response(await this.store.listFollowed(userId(res)))); }
		catch (error) { failed(res, 'followed', error); }
	};

	get = async (req: Request, res: Response): Promise<void> => {
		try {
			const id = req.params.activityId;
			if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(id)) return send(res, generate404Response('This activity does not exist or is no longer available'));
			const activity = await this.store.get(userId(res), id);
			if (!activity) return send(res, generate404Response('This activity does not exist or is no longer available'));
			send(res, generate200Response(activity));
		} catch (error) { failed(res, 'get', error); }
	};

    setFollow = (followed:boolean) => async (req:Request,res:Response):Promise<void> => {
        try {
            const id=req.params.activityId;
            if (typeof id!=='string' || !/^[A-Za-z0-9_-]{1,80}$/.test(id)) return send(res,generate404Response('Activity not found'));
            if (followed) {
                const outcome=await this.service.follow(userId(res),id);
                if (outcome==='not_found') return send(res,generate404Response('Activity not found'));
                if (outcome==='closed') return send(res,generate409Response('Registration for this activity is closed',[{field:'activity',code:'FOLLOW_CLOSED',message:'This activity can no longer be followed'}]));
            } else await this.service.unfollow(userId(res),id);
            send(res,generate200Response({activityId:id,isFollowed:followed}));
        } catch(error) { failed(res,followed?'follow':'unfollow',error); }
    };
}
