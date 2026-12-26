import { useTranslations } from 'next-intl';

// The catalogue stores one name. Translate exact canonical seed labels only; custom categories stay as stored.
const seedLabels = {
	'Academic Workshop': 'academic',
	'Arts and Creativity': 'arts',
	'Career Development': 'career',
	'Community Service': 'community',
	'Cultural Event': 'culture',
	'Environmental Sustainability': 'environment',
	'Health and Wellbeing': 'health',
	'Leadership and Personal Development': 'leadership',
	'Sports and Recreation': 'sports',
	'Technology and Innovation': 'technology',
} as const;

export function useCategoryLabel() {
	const t = useTranslations('discovery.categoryNames');
	return (name: string): string => Object.hasOwn(seedLabels, name) ? t(seedLabels[name as keyof typeof seedLabels]) : name;
}
