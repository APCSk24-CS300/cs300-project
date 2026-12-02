// What an uploaded file really is, decided from its first bytes and never from its name or the declared type (spec 007 D-050).

export type AttachmentMime = 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';

export const ATTACHMENT_MIMES: readonly AttachmentMime[] = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
export const IMAGE_MIMES: readonly AttachmentMime[] = ['image/png', 'image/jpeg', 'image/webp'];
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const startsWith = (bytes: Uint8Array, sig: number[], at = 0): boolean => bytes.length >= at + sig.length && sig.every((b, i) => bytes[at + i] === b);
const ascii = (text: string): number[] => [...text].map(c => c.charCodeAt(0));

/**
 * The type of a file from its signature: PDF (`%PDF-`), PNG (8-byte signature), JPEG (`FF D8 FF`) or WEBP (`RIFF`, four size bytes, `WEBP`).
 * Returns null for anything else, including a renamed executable.
 *
 * @example <caption>Usage</caption>
 * sniffMime(Buffer.from('%PDF-1.7 ...')); // 'application/pdf'
 */
export function sniffMime(bytes: Uint8Array): AttachmentMime | null {
	if (startsWith(bytes, ascii('%PDF-'))) return 'application/pdf';
	if (startsWith(bytes, PNG)) return 'image/png';
	if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
	if (startsWith(bytes, ascii('RIFF')) && startsWith(bytes, ascii('WEBP'), 8)) return 'image/webp';
	return null;
}

/** `Content-Disposition` for a download: an ASCII fallback name and the real name as RFC 5987 `filename*`. */
export function contentDisposition(fileName: string): string {
	const fallback = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\;]/g, '_').slice(0, 120) || 'file';
	const encoded = encodeURIComponent(fileName).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
	return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}
