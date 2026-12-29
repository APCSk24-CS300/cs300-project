import type { BoundEvidencePolicy } from './TrainingEvidenceProof.ts';
import type { PolicyDisplayText } from '../repositories/TrainingPolicyTextRepository.ts';

type Compiled = BoundEvidencePolicy['compiled'];
type Kind = Compiled['canonicalPackage']['definition']['localization'][number]['kind'];

/** Presentation only: use the already admitted package, not an unrelated legacy text table. */
export function compiledDisplay(compiled: Compiled, kind: Kind, key: string): PolicyDisplayText | undefined {
 const item=compiled.canonicalPackage.definition.localization.find(row=>row.kind===kind&&row.key===key);
 if (!item) return undefined;
 return {vi:{label:item.vi.label,description:item.vi.description??null},en:{label:item.en.label,description:item.en.description??null}};
}
export function criterionMetadata(compiled: Compiled, sectionKey: string): {criterionCode?:string;criterionDisplay?:PolicyDisplayText;categoryDisplay?:PolicyDisplayText} {
 const section=compiled.canonicalPackage.sections.find(row=>row.sectionKey===sectionKey);
 if (!section) return {};
 return {criterionCode:section.sectionKey,criterionDisplay:compiledDisplay(compiled,'section',section.sectionKey),
  categoryDisplay:compiledDisplay(compiled,'category',String(section.category))};
}
