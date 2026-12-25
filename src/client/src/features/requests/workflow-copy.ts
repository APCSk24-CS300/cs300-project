import en from "@/messages/en.json";
import vi from "@/messages/vi.json";
import { policyDisplay } from "@/features/participation-shared/policy-display";
import type { RequestSchemas } from "./requests-api";
export const workflowCopy = {
  en: en.requestWorkflow,
  vi: vi.requestWorkflow,
};
export const proofFactLabels:Record<keyof typeof workflowCopy,Record<string,string>> = {
  en: en.nonActivityScores.factLabels,
  vi: vi.nonActivityScores.factLabels,
};

export function appealSubjectLabel(locale: keyof typeof workflowCopy,
  subject: RequestSchemas["PolicySubjectOption"] | undefined, fallback: string): string {
  if (!subject?.display) return fallback;
  const label = policyDisplay(locale,subject.display,"label",fallback);
  return subject.subjectRef.startsWith("achievement:") ? `${workflowCopy[locale].missing} · ${label}` : label;
}
