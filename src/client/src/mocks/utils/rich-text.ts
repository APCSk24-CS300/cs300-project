// Mirrors src/server/src/helper/richText.ts.
export interface FieldError { field: string, code: string, message: string }
import { textToDoc, validateRichDocument } from '@/mocks/utils/rich-document';
import type { RichOptions } from '@/mocks/utils/rich-document';

/**
 * Reads a rich field from a request body that may carry the plain text (`description`, `message`) or the document (`descriptionDoc`,
 * `bodyDoc`), never both (D-046). On success `input[textKey]` holds the plain text and `input[docKey]` the document, so the code after this
 * step sees both whichever form the caller sent; a plain text alone becomes paragraphs. A refused document is reported once per issue as
 * `<docKey>.<path>` and nothing is changed in the body. Returns the field errors (empty when fine).
 *
 * @param {Record<string, unknown>} input - The request body; changed in place.
 * @param {'description' | 'message'} textKey - The plain-text key.
 * @param {'descriptionDoc' | 'bodyDoc'} docKey - The document key.
 * @param {RichOptions} options - The inline images the document may use.
 * @param {boolean} nullable - True for a description (it may be cleared), false for a message (it must not be blank).
 *
 * @example <caption>Usage</caption>
 * const errors = readRichField(body, 'description', 'descriptionDoc', { imageIds }, true);
 */
export function readRichField(input: Record<string, unknown>, textKey: string, docKey: string, options: RichOptions, nullable: boolean): FieldError[] {
	const hasDoc = input[docKey] !== undefined;
	const hasText = input[textKey] !== undefined;
	if (hasDoc && hasText) return [{ field: docKey, code: 'CONFLICT', message: `Send ${docKey} or ${textKey}, not both` }];
	if (hasDoc) {
		if (input[docKey] === null) {
			if (!nullable) return [{ field: docKey, code: 'REQUIRED', message: 'Enter the message' }];
			input[textKey] = null;
			return [];
		}
		const out = validateRichDocument(input[docKey], options);
		if (!out.ok) return out.issues.map(i => ({ field: i.path ? `${docKey}.${i.path}` : docKey, code: i.code, message: i.message }));
		input[docKey] = out.doc;
		input[textKey] = out.plainText === '' && nullable ? null : out.plainText;
		return [];
	}
	if (hasText && typeof input[textKey] === 'string') {
		const text = (input[textKey] as string).trim();
		input[docKey] = text === '' ? null : textToDoc(text);
	} else if (hasText && input[textKey] === null) {
		input[docKey] = null;
	}
	return [];
}
