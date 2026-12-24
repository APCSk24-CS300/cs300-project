import type { NextFunction, Request, Response } from 'express';
import { isIP } from 'node:net';
import { generate429Response } from '../helper/generate429Response.ts';

/**
 * Per-IP limit on the AI routes (design 7.5 layer A, contracts/ai-chat-api.md shared checks, T039): 30 requests per
 * minute per client address by default. Kept in server memory.
 *
 * Behind the web client's /api/backend forwarder every request comes from the forwarder's address, so counting the
 * socket address would put all users in one bucket. The client address is therefore read from `X-Forwarded-For`, but
 * only when the request comes from a trusted proxy (by default loopback and private networks, where the forwarder
 * and a reverse proxy run); the rightmost address that is not a trusted proxy is the client. A request that reaches
 * the server directly from a public address cannot choose its bucket with a forged header.
 */

export const DEFAULT_IP_LIMIT = 30;
const WINDOW_MS = 60_000;

/** Loopback, private (RFC 1918), CGNAT, link-local and unique-local IPv6 addresses. */
export function isPrivateAddress(raw: string): boolean {
	const ip = raw.startsWith('::ffff:') ? raw.slice(7) : raw;
	if (isIP(ip) === 4) {
		const [a, b] = ip.split('.').map(Number) as [number, number];
		return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
			|| (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254);
	}
	if (isIP(ip) === 6) {
		const lower = ip.toLowerCase();
		return lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:');
	}
	return false;
}

const normalize = (ip: string) => (ip.startsWith('::ffff:') ? ip.slice(7) : ip).trim();

/**
 * The client address of a request: the socket address, or, when that is a trusted proxy, the rightmost
 * `X-Forwarded-For` entry that is not a trusted proxy.
 */
/**
 * `proxyHops` is the number of public proxies the deployment puts in front of this server after the client, for example
 * 1 when the Next.js forwarder runs on a public host (its egress address is then the last public hop, and without this
 * every user behind it would share one limit). Their entries are skipped from the right; the default 0 trusts none.
 */
export function clientAddress(req: Pick<Request, 'socket' | 'headers'>, trusted: (ip: string) => boolean = isPrivateAddress,
	proxyHops = 0): string {
	const peer = normalize(req.socket?.remoteAddress ?? 'unknown');
	if (!trusted(peer)) return peer;
	const header = req.headers['x-forwarded-for'];
	const chain = (Array.isArray(header) ? header.join(',') : header ?? '').split(',').map(normalize).filter(ip => isIP(ip) !== 0);
	let skip = proxyHops;
	for (let i = chain.length - 1; i >= 0; i--) {
		if (trusted(chain[i]!)) continue;
		if (skip > 0 && i > 0) { skip--; continue; }
		return chain[i]!;
	}
	// Every hop is trusted (for example a local browser behind the dev forwarder): the first one is the client.
	return chain[0] ?? peer;
}

export function createIpRateLimit(limit: number = DEFAULT_IP_LIMIT,
	options: { now?: () => number, trusted?: (ip: string) => boolean, proxyHops?: number } = {}) {
	const now = options.now ?? Date.now;
	const entries = new Map<string, { windowStart: number, count: number }>();
	return (req: Request, res: Response, next: NextFunction): void => {
		const key = clientAddress(req, options.trusted, options.proxyHops ?? 0);
		const t = now();
		for (const [k, e] of entries) if (t - e.windowStart >= WINDOW_MS) entries.delete(k);
		const entry = entries.get(key);
		if (!entry) {
			entries.set(key, { windowStart: t, count: 1 });
			return next();
		}
		if (entry.count < limit) {
			entry.count++;
			return next();
		}
		const retryAfter = Math.max(1, Math.ceil((entry.windowStart + WINDOW_MS - t) / 1000));
		const response = generate429Response(retryAfter, `Too many requests from this address, please try again in ${retryAfter} seconds`);
		response.payload.data = { reason: 'ip_limit' };
		return void res.status(429).set('Retry-After', String(retryAfter)).json(response.get());
	};
}
