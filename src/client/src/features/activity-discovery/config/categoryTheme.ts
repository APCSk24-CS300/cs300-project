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
}

const THEMES: Record<CategoryKey, CategoryTheme> = {
	community: {
		cover: 'bg-linear-135 from-cat-community-from to-cat-community-to',
		tile: 'bg-linear-135 from-cat-community-from to-cat-community-to',
		ink: 'text-cat-community-ink', dot: 'bg-cat-community-from',
		icon: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z',
	},
	leadership: {
		cover: 'bg-linear-135 from-cat-leadership-from to-cat-community-to',
		tile: 'bg-linear-135 from-cat-leadership-from to-cat-community-to',
		ink: 'text-cat-leadership-ink', dot: 'bg-cat-leadership-from',
		icon: 'm12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.9Z',
	},
	academic: {
		cover: 'bg-linear-135 from-cat-academic-from to-cat-academic-to',
		tile: 'bg-linear-135 from-cat-academic-tile-from to-cat-academic-tile-to',
		ink: 'text-cat-academic-ink', dot: 'bg-cat-academic-from',
		icon: 'M3 9l9-5 9 5-9 5-9-5ZM7 12.5V16c0 1.4 2.2 3 5 3s5-1.6 5-3v-3.5',
	},
	other: {
		cover: 'bg-linear-135 from-cat-community-to to-cat-other-to',
		tile: 'bg-linear-135 from-cat-community-to to-cat-other-to',
		ink: 'text-cat-other-ink', dot: 'bg-cat-community-to',
		icon: 'M4 5h16v14H4zM4 10h16M9 5v14',
	},
};

/** Past and closed items lose their category colour. */
export const GRAY_FILL = 'bg-linear-135 from-cat-gray-from to-cat-gray-to';

const BY_NAME: Record<string, CategoryKey> = {
	'community service': 'community',
	'leadership and personal development': 'leadership',
	'academic workshop': 'academic',
};

export const categoryTheme = (category: string): CategoryTheme => THEMES[BY_NAME[category.trim().toLowerCase()] ?? 'other'];
