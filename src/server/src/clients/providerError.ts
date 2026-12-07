/**
 * Short, safe summary of a Google API error body, for the server log: only the machine-readable codes
 * (`error.status`, a string `error.code`, and `error.details[].reason`), never `error.message`, which can
 * echo the user's text. Lets a 400 say whether the key, the model, the region or the request was refused.
 * @param {Response} res - The failed response; its body is read here.
 * @returns {Promise<string>} For example <code>" [INVALID_ARGUMENT API_KEY_INVALID]"</code>, or <code>""</code> when the body has no codes.
 *
 * @example <caption>Usage</caption>
 * if (!res.ok) throw new LLMError('config', `Gemini returned HTTP ${res.status}${await providerErrorCodes(res)}`);
 */
export async function providerErrorCodes(res: Response): Promise<string> {
	const CODE = /^[A-Za-z_]{1,40}$/;
	try {
		const error = (await res.json())?.error;
		const codes = [error?.status, error?.code, ...(Array.isArray(error?.details) ? error.details.map((d: any) => d?.reason) : [])]
			.filter((c: unknown): c is string => typeof c === 'string' && CODE.test(c));
		return codes.length > 0 ? ` [${[...new Set(codes)].slice(0, 4).join(' ')}]` : '';
	} catch {
		return '';
	}
}
