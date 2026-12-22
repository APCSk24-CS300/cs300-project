import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Signs the assistant's replies so the client can send them back as history without being able to
 * forge them (specs/003 research R6, contracts/ai-chat-api.md). The server stores no chats, so this
 * signature is the only proof that an `assistant` turn in `history` is a reply this server gave to
 * this user. HMAC-SHA256 over the user id and the exact reply text, base64url.
 *
 * The request id is not part of the MAC (unlike the first draft of R6): the contract's history turn
 * carries only `role`, `text`, `signature` and `activity_ids`, so the verifier could not rebuild it.
 *
 * `activity_ids` are the activities shown under the reply (proposal first, then cards), in order. When present they are
 * part of the MAC (format v2), so a follow-up such as "register me for the first one" can refer to them without the
 * client being able to swap in other ids. The server still looks each one up again before using it.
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

	/** The signature of one assistant reply given to <code>userId</code>, with the activities shown under it. */
	sign(userId: string, text: string, activityIds: readonly string[] = []): string {
		const payload = activityIds.length > 0 ? `v2\n${userId}\n${activityIds.join(',')}\n${text}` : `v1\n${userId}\n${text}`;
		return createHmac('sha256', this.key).update(payload, 'utf8').digest('base64url');
	}

	/** True only when <code>signature</code> is this server's signature of <code>text</code> and <code>activityIds</code> for <code>userId</code>. Constant time. */
	verify(userId: string, text: string, signature: unknown, activityIds: readonly string[] = []): boolean {
		if (typeof signature !== 'string' || signature.length === 0 || signature.length > 100) return false;
		const expected = Buffer.from(this.sign(userId, text, activityIds), 'utf8');
		const given = Buffer.from(signature, 'utf8');
		return given.length === expected.length && timingSafeEqual(given, expected);
	}
}
