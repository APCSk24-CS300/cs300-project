/** Evidence-driven preview; never modifies immutable legacy TrainingScore awards. */
export interface PolicyRule {
 id: string; section: string; points: number | null; description: string; unit: string;
 group?: string; scope?: string; maxOccurrences?: number; maxPoints?: number; manual?: boolean;
 minimum?: number; maximumExclusive?: number; strictMinimum?: boolean; measurement?: string;
 requires?: string; excludesSection?: string; zeroCategory?: boolean; evidence?: string;
}
export interface TrainingPolicy { id: string; categoryCaps: number[]; rules: PolicyRule[]; ambiguities: string[] }
export interface VerifiedEvidence {
 ruleId: string; occurrence: string; evidenceRef: string; verified: boolean;
 measurement?: number; reviewedPoints?: number;
}
export interface AssessmentContext {
 discipline?: 'none' | 'reprimand' | 'warning'; disability?: boolean;
 suspended?: boolean; expelled?: boolean;
}
export function scoreTrainingPolicy(policy: TrainingPolicy, evidence: VerifiedEvidence[], context: AssessmentContext = {}) {
 if (context.suspended || context.expelled) return { preview: true, assessed: false, coreTotal: null, incentives: null, classification: null, categories: [], warnings: ['Not assessed during suspension or after expulsion'] };
 const rules = new Map(policy.rules.map(r => [r.id, r]));
 const seen = new Set<string>(), groups = new Map<string,string>(), counts = new Map<string,number>();
 const totals = policy.categoryCaps.map(() => 0), zero = new Set<number>();
 const accepted = evidence.filter(e => e.verified);
 for (const e of accepted) {
  const r = rules.get(e.ruleId);
  if (!r || !e.occurrence.trim() || !e.evidenceRef.trim()) throw new Error('Unknown rule or missing verified evidence reference');
  const key = r.id + ':' + e.occurrence;
  if (seen.has(key)) throw new Error('Duplicate evidence for the same rule and occurrence');
  seen.add(key);
  const count = (counts.get(r.id) ?? 0) + 1; counts.set(r.id, count);
  // Unspecified frequencies are reviewed once per semester, never silently multiplied.
  if ((r.unit === 'assessment' || r.unit === 'semester') && count > 1) throw new Error('Repeated assessment with unspecified/semester frequency');
  if (r.group) {
   const k = r.group + ':' + (r.scope === 'semester' ? 'semester' : e.occurrence);
   const prior = groups.get(k);
   // Different recorded violations can coexist; compliance can never coexist with them.
   if (prior && prior !== r.id && r.group !== 'university-violations') throw new Error('Mutually exclusive or unresolved cumulative outcomes');
   groups.set(k, r.id);
  }
  if (r.requires && !accepted.some(x => x.ruleId === r.requires && x.occurrence === e.occurrence)) throw new Error('Additional award requires verified underlying activity');
  if (r.excludesSection && accepted.some(x => rules.get(x.ruleId)?.section === r.excludesSection)) throw new Error('Officer cannot receive excluded class contribution award');
  if (r.measurement) {
   const n = e.measurement;
   if (n === undefined || !Number.isFinite(n) || n > 10 || n < r.minimum! || (r.strictMinimum && n === r.minimum) || n >= r.maximumExclusive!) throw new Error('Measurement does not meet the selected policy band');
  }
  let points = r.points;
  if (r.manual) {
   if (e.reviewedPoints === undefined || !Number.isFinite(e.reviewedPoints) || e.reviewedPoints < 0 || e.reviewedPoints > r.maxPoints!) throw new Error('Survey requires a reviewed semester total within its cap');
   points = e.reviewedPoints;
  } else if (e.reviewedPoints !== undefined) throw new Error('Cannot override a fixed policy award');
  // An occurrence means the same underlying real-world activity/fact, across sections.
  // Only explicitly additional awards can combine for one occurrence.
  for (const other of accepted) {
   if (other === e || other.occurrence !== e.occurrence || other.ruleId === e.ruleId) continue;
   const otherRule = rules.get(other.ruleId);
   if (r.requires !== other.ruleId && otherRule?.requires !== r.id) throw new Error('No supported cumulative rule for the same occurrence');
  }
  const category = Number(r.section.split('.')[0]) - 1;
  if (r.zeroCategory) zero.add(category);
  if (!r.maxOccurrences || count <= r.maxOccurrences) totals[category] += points ?? 0;
 }
 if (accepted.some(e=>e.ruleId==='2.1.compliance') && accepted.some(e=>e.ruleId==='2.1.reprimand'||e.ruleId==='2.1.warning')) throw new Error('No-violation award conflicts with recorded university violations');
 const categories = totals.map((raw,i)=>({category:i+1,raw,points:zero.has(i)?0:Math.max(0,Math.min(policy.categoryCaps[i],raw)),overridden:zero.has(i)}));
 const coreTotal = categories.slice(0,5).reduce((sum,c)=>sum+c.points,0);
 const incentives = categories[5].points;
 // Preserve the source's stated integer ranges; do not invent rounding for fractional gaps.
 let rank: number | null = coreTotal >=90 ? 5 : coreTotal>=80&&coreTotal<=89 ? 4 : coreTotal>=65&&coreTotal<=79 ? 3 : coreTotal>=50&&coreTotal<=64 ? 2 : coreTotal>=35&&coreTotal<=49 ? 1 : coreTotal<35 ? 0 : null;
 const warnings = [...policy.ambiguities];
 if (rank !== null) {
  if (context.discipline==='reprimand') rank=Math.min(rank,3);
  if (context.discipline==='warning') rank=Math.min(rank,2);
  if (context.disability && context.discipline && context.discipline!=='none') {rank=null;warnings.push('Disability floor and disciplinary ceiling require official resolution');}
  else if (context.disability) rank=Math.max(rank,3);
 }
 return {preview:true,assessed:true,coreTotal,incentives,classification:rank===null?null:['Poor','Weak','Average','Fairly good','Good','Excellent'][rank],categories,warnings};
}

/** No credit weighting or rounding is specified by the policy. */
export function meanAssessedScores(scores: readonly (number | null)[]): number | null {
 const assessed=scores.filter((x): x is number => x!==null);
 if (assessed.some(x=>!Number.isFinite(x)||x<0||x>100)) throw new Error('Invalid assessed score');
 return assessed.length ? assessed.reduce((sum,x)=>sum+x,0)/assessed.length : null;
}
