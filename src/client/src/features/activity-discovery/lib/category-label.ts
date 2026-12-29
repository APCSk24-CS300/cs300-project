import { useTranslations } from 'next-intl';

// The catalogue stores one name. Translate exact canonical seed labels only; custom categories stay as stored.
const seedLabels: Record<string, 'academic' | 'arts' | 'career' | 'community' | 'culture' | 'environment' | 'health' | 'leadership' | 'sports' | 'technology'> = {
	'academic workshop': 'academic',
	'arts and creativity': 'arts',
	'career development': 'career',
	'community service': 'community',
	'cultural event': 'culture',
	'environmental sustainability': 'environment',
	'health and wellbeing': 'health',
	'leadership and personal development': 'leadership',
	'sports and recreation': 'sports',
	'technology and innovation': 'technology',
};

export function useCategoryLabel() {
	const t = useTranslations('discovery.categoryNames');
	return (name: string): string => {
		const key = seedLabels[name.trim().toLowerCase()];
		return key ? t(key) : name;
	};
}
