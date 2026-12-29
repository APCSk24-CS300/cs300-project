import { requiredOfficialBaseDigest } from './OfficialBase.ts';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import type { ErrorObject, ValidateFunction } from 'ajv/dist/2020.js';
import { declarativePolicyCanonicalization, declarativePolicySchema, type DeclarativePolicyInterpretation,
	type DeclarativePolicyPackage, type DeclarativeRuleCapability, type Immutable, type PolicyCompilation,
	type PolicyRelationship, type PolicyValidationCode, type PolicyValidationIssue } from './TrainingPolicyDeclarativeModel.ts';
import { canonicalPolicyJson, comparePolicyText, maxTrainingPolicyBytes, orderTrainingPolicyDocument, pointer,
	readTrainingPolicyJson } from './TrainingPolicyJson.ts';
import { validatePolicySemantics } from './TrainingPolicySemantics.ts';

let validator: ValidateFunction<DeclarativePolicyPackage> | undefined;

function schemaValidator(): ValidateFunction<DeclarativePolicyPackage> {
	if (!validator) {
		const require = createRequire(import.meta.url);
		const Ajv2020 = require('ajv/dist/2020.js') as typeof import('ajv/dist/2020.js').default;
		const schema = require('./training-policy-schema-1.json');
		validator = new Ajv2020({ allErrors: true, useDefaults: true, ownProperties: true, strictRequired: false, strict: true })
			.compile<DeclarativePolicyPackage>(schema);
	}
	return validator;
}

const operationField = /\/(?:op|calculation|scope|occurrenceKind|outcome|eligibility|baseEligibility|confirmation|aggregation|allowedLanes(?:\/\d+)?)$/;

function schemaIssue(error: ErrorObject): PolicyValidationIssue | undefined {
	const { keyword, instancePath, schemaPath, params } = error;
	if (keyword === 'if' || keyword === 'anyOf' || keyword === 'oneOf') return;
	let path = instancePath;
	let message = 'Value ' + (error.message ?? 'violates the policy schema') + '.';
	if (keyword === 'required') {
		path = pointer(path, params.missingProperty as string);
		message = 'Required property is missing.';
	} else if (keyword === 'additionalProperties') {
		path = pointer(path, params.additionalProperty as string);
		message = 'Unknown property. Use only fields defined by the policy schema.';
	}
	let code: PolicyValidationCode = 'SCHEMA_VIOLATION';
	if ((keyword === 'const' || keyword === 'enum') && /\/(?:schemaVersion|evaluator)$/.test(path)) {
		code = 'UNSUPPORTED_PROFILE';
		message = 'Use a supported schema version and evaluator.';
	} else if ((keyword === 'const' || keyword === 'enum') && operationField.test(path)) {
		code = 'UNSUPPORTED_OPERATION';
		message = 'Use an operation, scope or lane supported by this profile.';
	} else if (path.startsWith('/definition/localization')) {
		code = 'LOCALIZATION_INCOMPLETE';
	} else if (schemaPath.startsWith('#/$defs/decimal/') || path.includes('/measurement/')) {
		code = 'INVALID_MEASUREMENT';
	} else if (schemaPath.startsWith('#/$defs/predicate/') || schemaPath.startsWith('#/$defs/assessmentPredicate/')) {
		code = 'INVALID_PREDICATE';
	} else if (schemaPath.startsWith('#/$defs/limits/') || /\/(?:cap|points)$/.test(path)) {
		code = 'INVALID_AMOUNT';
	}
	if (schemaPath.startsWith('#/$defs/assessmentPredicate/') && keyword === 'enum') {
		message = 'Use a registered term assessment context fact.';
	}
	return { code, path, message };
}

function invalid(issues: PolicyValidationIssue[]): PolicyCompilation {
	const unique = new Map(issues.map(issue => [canonicalPolicyJson(issue), issue]));
	return {
		status: 'invalid',
		issues: [...unique.values()].sort((a, b) => comparePolicyText(a.path, b.path) ||
			comparePolicyText(a.code, b.code) || comparePolicyText(a.message, b.message)),
	};
}

function record<K extends string | number, T>(entries: Iterable<readonly [K, T]>): Partial<Record<K, T>> {
	const index: Partial<Record<K, T>> = Object.create(null);
	for (const [key, value] of entries) index[key] = value;
	return index;
}

function freeze<T>(value: T): T {
	if (value && typeof value === 'object' && !Object.isFrozen(value)) {
		Object.freeze(value);
		for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(value))) {
			if ('value' in descriptor) freeze(descriptor.value);
		}
	}
	return value;
}

/** Compile proposed metadata. No approval, live evidence, calendar or writer authority is consulted. */
export function compileTrainingPolicy(bytes: Uint8Array, expectedSchemaVersion: string = declarativePolicySchema): PolicyCompilation {
	if (expectedSchemaVersion !== declarativePolicySchema) {
		return invalid([{ code: 'UNSUPPORTED_PROFILE', path: '/definition/schemaVersion', message: 'Requested schema version is unsupported.' }]);
	}
	const parsed = readTrainingPolicyJson(bytes);
	if ('issue' in parsed) return invalid([parsed.issue]);
	const bounded = orderTrainingPolicyDocument(parsed.value);
	if (bounded) return invalid([bounded]);
	const validate = schemaValidator();
	if (!validate(parsed.value)) {
		const issues = (validate.errors ?? []).map(schemaIssue).filter(issue => issue !== undefined);
		return invalid(issues.length ? issues : [{ code: 'SCHEMA_VIOLATION', path: '', message: 'Document violates the policy schema.' }]);
	}

	const document: DeclarativePolicyPackage = parsed.value;
	const issues: PolicyValidationIssue[] = [];
	const { directedOrder, sectionIndex } = validatePolicySemantics(document, (code, path, message) =>
		issues.push({ code, path, message }));
	if (issues.length) return invalid(issues);

	const { definition } = document;
	const groups = record(definition.groups.map(group => [group.key, group] as const));
	const rulesByGroup = record<string, DeclarativeRuleCapability[]>(definition.groups.map(group => [group.key, []]));
	const rules = record(document.rules.map(rule => {
		const group = groups[rule.metadata.scoring.group]!;
		const baseProjection = !rule.metadata.scoring.allowedLanes.includes('base_activity') ? 'none' :
			group.scope === 'occurrence' ? 'native_occurrence' : 'semester_assessment';
		const capability: DeclarativeRuleCapability = { rule, group, category: sectionIndex.get(rule.sectionKey)!.category, baseProjection };
		rulesByGroup[group.key]!.push(capability);
		return [rule.ruleKey, capability] as const;
	}));
	const byGroup = record<string, PolicyRelationship[]>(definition.groups.map(group => [group.key, []]));
	for (const edge of definition.relationships) {
		byGroup[edge.sourceGroup]!.push(edge);
		byGroup[edge.targetGroup]!.push(edge);
	}
	const canonicalBytes = Buffer.from(canonicalPolicyJson(document), 'utf8');
	if (canonicalBytes.length > maxTrainingPolicyBytes) {
		return invalid([{ code: 'INVALID_DOCUMENT', path: '', message: 'Canonical package exceeds 1 MiB.' }]);
	}
	const digest = createHash('sha256').update(canonicalBytes).digest('hex');
	const requiredDigest = requiredOfficialBaseDigest(definition.id);
	if (requiredDigest && digest !== requiredDigest) {
		return invalid([{ code:'INVALID_DOCUMENT', path:'/definition/id', message:'B1 requires the exact official participation package.' }]);
	}
	const interpretation: DeclarativePolicyInterpretation = {
		policyKey: definition.id,
		revision: definition.evaluator,
		packageDigest: digest,
		categoriesById: record(definition.categories.map(category => [category.category, category] as const)),
		groups, rules, rulesByGroup,
		assessment: definition.assessment,
		compatibility: { defaultOverlap: 'review', byGroup, directedOrder },
	};
	return freeze({
		status: 'valid',
		canonicalization: declarativePolicyCanonicalization,
		canonicalPackage: document as Immutable<DeclarativePolicyPackage>,
		get canonicalBytes() { return Uint8Array.from(canonicalBytes); },
		digest,
		policyKey: definition.id,
		schemaVersion: definition.schemaVersion,
		evaluator: definition.evaluator,
		scope: { populationRef: definition.populationRef, effectiveFromSemesterId: definition.effectiveFromSemesterId },
		interpretation,
		warnings: [],
	});
}
