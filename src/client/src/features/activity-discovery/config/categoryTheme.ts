export type CategoryKey = 'community' | 'leadership' | 'academic' | 'other';

export interface CategoryTheme {
	/** Cover gradient (carries only white blocks with dark text). */
	cover: string;
	/** Darker tile for white text (list and phone rows). */
	tile: string;
	/** The category line above the title, and the dot on its chip. */
	ink: string;
	dot: string;
	/** Path of the decorative 24x24 outline icon. */
	icon: string;
	/** Dark gradient behind white text (activity detail hero and session date tiles): at least 4.5:1 everywhere. */
	hero: string;
	/** A selected category chip: a light tint of the category ink and a border in it (pair with `ink` for the words). */
	tint: string;
}

const THEMES: Record<CategoryKey, CategoryTheme> = {
	community: {
		cover: 'bg-linear-135 from-cat-community-from to-cat-community-to',
		tile: 'bg-linear-135 from-cat-community-from to-cat-community-to',
		ink: 'text-cat-community-ink', dot: 'bg-cat-community-from',
		icon: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z',
		hero: 'bg-linear-135 from-hero-community-from to-hero-community-to',
		tint: 'border-cat-community-ink bg-cat-community-ink/10',
	},
	leadership: {
		cover: 'bg-linear-135 from-cat-leadership-from to-cat-community-to',
		tile: 'bg-linear-135 from-cat-leadership-from to-cat-community-to',
		ink: 'text-cat-leadership-ink', dot: 'bg-cat-leadership-from',
		icon: 'm12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.9Z',
		hero: 'bg-linear-135 from-hero-leadership-from to-hero-leadership-to',
		tint: 'border-cat-leadership-ink bg-cat-leadership-ink/10',
	},
	academic: {
		cover: 'bg-linear-135 from-cat-academic-from to-cat-academic-to',
		tile: 'bg-linear-135 from-cat-academic-tile-from to-cat-academic-tile-to',
		ink: 'text-cat-academic-ink', dot: 'bg-cat-academic-from',
		icon: 'M3 9l9-5 9 5-9 5-9-5ZM7 12.5V16c0 1.4 2.2 3 5 3s5-1.6 5-3v-3.5',
		hero: 'bg-linear-135 from-hero-academic-from to-hero-academic-to',
		tint: 'border-cat-academic-ink bg-cat-academic-ink/10',
	},
	other: {
		cover: 'bg-linear-135 from-cat-community-to to-cat-other-to',
		tile: 'bg-linear-135 from-cat-community-to to-cat-other-to',
		ink: 'text-cat-other-ink', dot: 'bg-cat-community-to',
		icon: 'M4 5h16v14H4zM4 10h16M9 5v14',
		hero: 'bg-linear-135 from-hero-other-from to-hero-other-to',
		tint: 'border-cat-other-ink bg-cat-other-ink/10',
	},
};

/** Past and closed items lose their category colour. */
export const GRAY_FILL = 'bg-linear-135 from-cat-gray-from to-cat-gray-to';
/** The detail hero of a past or cancelled activity: desaturated slate, still 4.5:1 under white text. */
export const GRAY_HERO = 'bg-linear-135 from-hero-gray-from to-hero-gray-to';

const BY_NAME: Record<string, CategoryKey> = {
	'community service': 'community',
	'leadership and personal development': 'leadership',
	'academic workshop': 'academic',
};

export const categoryTheme = (category: string): CategoryTheme => THEMES[BY_NAME[category.trim().toLowerCase()] ?? 'other'];
