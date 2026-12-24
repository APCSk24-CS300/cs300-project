import type { NextFunction, Request, Response } from 'express';
import { generate429Response } from '../../helper/generate429Response.ts';

/**
 * One question in flight per user (design 7.5 layer B, contracts/ai-chat-api.md step 2, T036). A second question
 * sent before the first is answered gets 429 with `data.reason = "in_flight"` and is not logged. Kept in server
 * memory, like the per-minute limiter.
 */
export class InFlightGuard {
	private readonly busy = new Set<string>();

	/** True when the user had nothing in flight; the caller must call `leave` once done. */
	tryEnter(userId: string): boolean {
		if (this.busy.has(userId)) return false;
		this.busy.add(userId);
		return true;
	}

	leave(userId: string): void {
		this.busy.delete(userId);
	}

	inFlight(userId: string): boolean {
		return this.busy.has(userId);
	}

	/**
	 * Express middleware. Put it after the token check (it keys on `res.locals.user.sub`). The slot is released when
	 * the response finishes or the connection closes, whichever comes first.
	 */
	middleware() {
		return (_req: Request, res: Response, next: NextFunction): void => {
			const userId = (res.locals.user as { sub?: string } | undefined)?.sub;
			if (!userId) return next();
			if (!this.tryEnter(userId)) {
				const response = generate429Response(2, 'Your previous question is still being answered');
				response.payload.data = { reason: 'in_flight' };
				return void res.status(429).set('Retry-After', '2').json(response.get());
			}
			let released = false;
			const release = () => {
				if (released) return;
				released = true;
				this.leave(userId);
			};
			res.on('finish', release);
			res.on('close', release);
			next();
		};
	}
}
