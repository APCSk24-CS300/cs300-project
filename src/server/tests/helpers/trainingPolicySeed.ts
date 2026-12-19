import { readFileSync } from 'node:fs';
import type { PolicyMetadata } from '../../src/services/TrainingPolicyInterpretation.ts';

export const hostedPolicySql = readFileSync(new URL(
	'../../../supabase/migrations/20261205180400_training_policy_sections.sql', import.meta.url), 'utf8');

export function trainingPolicySeed(): PolicyMetadata {
	const definition = JSON.parse(hostedPolicySql.match(/INSERT INTO "TrainingPolicy".*VALUES \('[^']+','(.*)'::jsonb\)/)![1]);
	const sections = Array.from(hostedPolicySql.matchAll(/INSERT INTO "TrainingPolicySection".*VALUES \('[^']+','([^']+)',(\d+)\)/g),
		([, sectionKey, category]) => ({ sectionKey, category: Number(category) }));
	const rules = Array.from(hostedPolicySql.matchAll(/INSERT INTO "TrainingPolicyRule".*VALUES \('[^']+','([^']+)','([^']+)','(.*)'::jsonb\)/g),
		([, ruleKey, sectionKey, value]) => ({ ruleKey, sectionKey, metadata: JSON.parse(value) }));
	return { definition, sections, rules };
}
