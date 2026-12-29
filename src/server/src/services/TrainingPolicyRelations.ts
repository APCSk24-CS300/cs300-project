import type { DeclarativePolicyGroup, DeclarativePolicyRule, PolicyRelationship,
	ReportPolicyIssue } from './TrainingPolicyDeclarativeModel.ts';
import { comparePolicyText } from './TrainingPolicyJson.ts';

interface Endpoint {
	group: DeclarativePolicyGroup;
	rules: readonly DeclarativePolicyRule[];
}

function activityBearing({ group, rules }: Endpoint): boolean {
	return group.scope === 'occurrence' && rules.some(({ metadata: { scoring } }) =>
		scoring.allowedLanes.includes('base_activity') || scoring.allowedLanes.includes('reviewed_activity'));
}

function prunesMembership({ group, rules }: Endpoint): boolean {
	return group.limits?.maxOccurrences !== undefined ||
		rules.some(({ metadata }) => metadata.scoring.limits?.maxOccurrences !== undefined);
}

export function validatePolicyRelations(edges: readonly PolicyRelationship[], endpoints: ReadonlyMap<string, Endpoint>,
	report: ReportPolicyIssue): string[] {
	const pairs = new Map<string, PolicyRelationship[]>();
	const outgoing = new Map<string, Set<string>>();
	const incoming = new Map([...endpoints.keys()].map(key => [key, 0]));
	for (const [index, edge] of edges.entries()) {
		const path = '/definition/relationships/' + index;
		const { sourceGroup, targetGroup, op, scope } = edge;
		const source = endpoints.get(sourceGroup);
		const target = endpoints.get(targetGroup);
		if (!source) report('INVALID_REFERENCE', path + '/sourceGroup', 'Source group does not exist.');
		if (!target) report('INVALID_REFERENCE', path + '/targetGroup', 'Target group does not exist.');
		if (!source || !target) continue;
		if (source === target) {
			report('CONTRADICTORY_RELATION', path, 'A relationship must connect different groups.');
			continue;
		}
		if (prunesMembership(source) || prunesMembership(target)) {
			report('UNSUPPORTED_RELATION_SCOPE', path, 'A relationship endpoint cannot have a rule or group occurrence count limit.');
		}
		if (scope === 'same_occurrence' &&
			(source.group.scope !== 'occurrence' || target.group.scope !== 'occurrence' ||
				source.group.occurrenceKind !== target.group.occurrenceKind)) {
			report('UNSUPPORTED_RELATION_SCOPE', path + '/scope', 'Same occurrence requires matching declared occurrence kinds.');
		}
		if (scope === 'same_activity' && (!activityBearing(source) || !activityBearing(target))) {
			report('UNSUPPORTED_RELATION_SCOPE', path + '/scope', 'Same Activity requires Activity-bearing occurrence candidates at both endpoints.');
		}

		const pairKey = [sourceGroup, targetGroup].sort(comparePolicyText).join('|');
		const previous = pairs.get(pairKey) ?? [];
		// Same-pair scopes can intersect. A prerequisite and an explicit allowance
		// can coexist. Any other arbitration can hold or remove a required claim.
		if (previous.some(other => op === 'requires' ? other.op !== 'allow' : other.op !== 'requires' || op !== 'allow')) {
			report('CONTRADICTORY_RELATION', path, 'Duplicate or incompatible relationship for this group pair across potentially overlapping scopes.');
		}
		previous.push(edge);
		pairs.set(pairKey, previous);
		if (op === 'priority' || op === 'requires') {
			const [from, to] = op === 'priority' ? [sourceGroup, targetGroup] : [targetGroup, sourceGroup];
			const targets = outgoing.get(from) ?? new Set<string>();
			if (!targets.has(to)) incoming.set(to, incoming.get(to)! + 1);
			targets.add(to);
			outgoing.set(from, targets);
		}
	}

	const ready = [...incoming.keys()].filter(key => incoming.get(key) === 0).sort(comparePolicyText);
	const ordered: string[] = [];
	while (ready.length) {
		const key = ready.shift()!;
		ordered.push(key);
		for (const target of outgoing.get(key) ?? []) {
			const remaining = incoming.get(target)! - 1;
			incoming.set(target, remaining);
			if (remaining === 0) ready.push(target);
		}
		ready.sort(comparePolicyText);
	}
	if (ordered.length !== endpoints.size) {
		report('RELATION_CYCLE', '/definition/relationships', 'Priority and prerequisite relationships must form an acyclic graph.');
	}
	return ordered;
}
