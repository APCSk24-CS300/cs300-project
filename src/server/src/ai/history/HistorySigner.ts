import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Signs the assistant's replies so the client can send them back as history without being able to
 * forge them (specs/003 research R6, contracts/ai-chat-api.md). The server stores no chats, so this
 * signature is the only proof that an `assistant` turn in `history` is a reply this server gave to
 * this user. HMAC-SHA256 over the user id and the exact reply text, base64url.
 *
 * The request id is not part of the MAC (unlike the first draft of R6): the contract's history turn
 * carries only `role`, `text` and `signature`, so the verifier could not rebuild it.
 */
export class HistorySigner {
	private readonly key: Buffer;

	/**
	 * @param {string | undefined} secret - <code>AI_HISTORY_SECRET</code>. Without one, a random key is made for this
	 * process: signatures still cannot be forged, but conversations started before a restart can no longer continue.
	 */
	constructor(secret: string | undefined) {
		if (secret && secret.length > 0) {
			this.key = Buffer.from(secret, 'utf8');
		} else {
			console.warn('[AI] AI_HISTORY_SECRET is not set: using a random key, so chats end when the server restarts');
			this.key = randomBytes(32);
		}
	}

	/** The signature of one assistant reply given to <code>userId</code>. */
	sign(userId: string, text: string): string {
		return createHmac('sha256', this.key).update(`v1\n${userId}\n${text}`, 'utf8').digest('base64url');
	}

	/** True only when <code>signature</code> is this server's signature of <code>text</code> for <code>userId</code>. Constant time. */
	verify(userId: string, text: string, signature: unknown): boolean {
		if (typeof signature !== 'string' || signature.length === 0 || signature.length > 100) return false;
		const expected = Buffer.from(this.sign(userId, text), 'utf8');
		const given = Buffer.from(signature, 'utf8');
		return given.length === expected.length && timingSafeEqual(given, expected);
	}
}
