// Content is data (ai-chatbot-design 5.1): text from users, managers or the knowledge base goes inside named tags, and
// anything that could open or close a tag inside that text is escaped, so it cannot end the block and pose as instructions.

/** Escapes `&`, `<` and `>` so the text cannot open or close a prompt tag. */
export function escapeTags(text: string): string {
	return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** `<name attr="v">escaped text</name>`; attribute values are escaped too (quotes included). */
export function tagged(name: string, text: string, attrs: Record<string, string> = {}): string {
	const a = Object.entries(attrs).map(([k, v]) => ` ${k}="${escapeTags(v).replace(/"/g, '&quot;')}"`).join('');
	return `<${name}${a}>${escapeTags(text)}</${name}>`;
}

/**
 * Plain one-paragraph text for something the model wrote that the UI shows (a reason): no markup, no code fences, no links,
 * one line, at most `max` characters cut at a word.
 */
export function plainReason(text: unknown, max: number): string {
	if (typeof text !== 'string') return '';
	let s = text.replace(/```[\s\S]*?```/g, ' ').replace(/<[^>]*>/g, ' ').replace(/https?:\/\/\S+/g, ' ')
		.replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim();
	if (s.length > max) {
		const cut = s.slice(0, max - 1);
		const space = cut.lastIndexOf(' ');
		s = `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
	}
	return s;
}
