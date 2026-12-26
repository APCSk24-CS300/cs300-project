import type { EvidenceGroup, EvidenceInput, EvidenceValue, EvidenceProof, ProofBinding, ProofFact } from "./non-activity-score-api";

/** Keep structured proof references consistent with TrainingEvidenceProof.ref. */
export function validProofReference(value: string | undefined): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 200 &&
    value.trim() === value && !/[\p{Cc}\p{Cf}\uD800-\uDFFF]/u.test(value);
}

export type Entry = {
  studentNumber: string; groupKey: string; occurrenceRef?: string; sourceReference: string; occurrenceCode?: string; choice: string; points: string;
  status: "" | Extract<EvidenceValue,{ kind:"status" }>["status"];
  action: EvidenceInput["action"]; recordId?: string; expectedRevision?: number; reason: string;
  sourceRevision?:string; proofOccurrence?:string; achievement?:string; occurredOn?:string;
  eligible?:string; facts?:Record<string,string>;
};

export function toInput(entry: Entry, group?: EvidenceGroup, binding?:ProofBinding, activityId?:string): EvidenceInput | undefined {
  const { studentNumber,groupKey,action,recordId,expectedRevision,reason,occurrenceRef,sourceReference,choice,points,status }=entry;
  if (binding) {
    if (!studentNumber.trim() || !group || !reason.trim() || action!=="record" && (!recordId || !expectedRevision)) return;
    const base = { studentNumber:studentNumber.trim(),groupKey,action,reason:reason.trim(),
      ...(action!=="record" && { recordId,expectedRevision }) };
    if (action === "revoke") return base;
    const rule = groupKey === "2.2" ? group.rules[0] : group.rules.find(item=>item.ruleKey===choice.slice(5));
    const sourceId = sourceReference.trim(), sourceRevision = entry.sourceRevision?.trim();
    if (!rule || !validProofReference(sourceId) || !validProofReference(sourceRevision)) return;
    const achievement = entry.achievement?.trim();
    if (groupKey === "5.2" && !validProofReference(achievement)) return;
    if (group.occurrenceKind && achievement && !validProofReference(achievement)) return;
    const occurrence = group.occurrenceKind === "activity" && activityId ? activityId : entry.proofOccurrence?.trim();
    if (group.occurrenceKind && (!validProofReference(occurrence) || !activityId && !entry.occurredOn)) return;
    const unit:EvidenceProof["unit"] = group.occurrenceKind && occurrence ?
      { kind:"occurrence",occurrenceKind:group.occurrenceKind,occurrenceRef:occurrence } : { kind:"semester" };
    const facts:Record<string,ProofFact> = {};
    for (const fact of rule.proofFacts ?? []) {
      const raw = entry.facts?.[fact.id]?.trim();
      if (!raw || raw === "unknown" || raw === "non_applicable" || raw === "conflict") {
        facts[fact.id] = { status:raw === "non_applicable" || raw === "conflict" ? raw : "unknown" };
      } else {
        facts[fact.id] = { status:"verified",value:fact.type === "integer" ? Number(raw) : fact.type === "boolean" ? raw === "true" : raw };
      }
    }
    return { ...base,policyProof:{ ...binding,ruleKey:rule.ruleKey,unit,facts,
      source:{ kind:"manager_review",evidenceId:sourceId,revision:sourceRevision },
      eligible:entry.eligible === "true" ? true : entry.eligible === "false" ? false : null,
      ...(group.occurrenceKind && achievement && { achievementRef:achievement }),
      ...(entry.occurredOn && { occurredAt:entry.occurredOn + "T00:00:00+07:00" }),
    } };
  }
  const needsSource=group?.identity==="occurrence" && action==="record" && !occurrenceRef;
  const needsReason=action!=="record" || needsSource || group?.identity==="activity_group" || group?.requiresVerificationBasis;
  if (!studentNumber.trim() || !group || needsSource && !sourceReference.trim() || needsReason && !reason.trim() ||
    action!=="record" && (!recordId || !expectedRevision)) return;
  let value: EvidenceValue | undefined;
  const whole = /^-?\d+$/.test(points.trim()) && Number.isSafeInteger(Number(points));
  if (choice.startsWith("rule:")) {
    const rule=group.rules.find(item=>item.ruleKey === choice.slice(5));
    if (!rule || rule.fixedPoints === null && !whole) return;
    value={ kind:"rule",ruleKey:rule.ruleKey,...(rule.fixedPoints === null && { points:Number(points) }) };
  } else if (choice === "points" && whole) value={ kind:"points",points:Number(points) };
  else if (choice === "measurement" && group.measurement && /^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(points.trim())) {
    const measurement=Number(points);
    if (measurement<group.measurement.minimum || measurement>group.measurement.maximum) return;
    value={ kind:"measurement",measurement };
  }
  else if (choice === "unknown") value={ kind:"unknown" };
  else if (choice === "status" && status) value={ kind:"status",status };
  if (action !== "revoke" && !value) return;
  return { studentNumber:studentNumber.trim(),groupKey,action,
    ...(needsSource && { sourceReference:sourceReference.trim() }),
    ...(action==="record" && group.identity==="occurrence" && occurrenceRef && { occurrenceRef }),
    ...(action !== "record" && { recordId,expectedRevision }),
    ...(needsReason && { reason:reason.trim() }),
    ...(action !== "revoke" && { value }) };
}
