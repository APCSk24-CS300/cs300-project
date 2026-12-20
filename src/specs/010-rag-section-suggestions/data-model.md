# Data model: Training policy RAG

Migration `src/db/migrations/012_ai_policy_knowledge.sql` (Supabase copy `20261207090000_ai_policy_knowledge.sql`).

## TrainingPolicySectionText (new)

| Column | Type | Rule |
|---|---|---|
| policy_key, section_key | text | PK, FK to `TrainingPolicySection` |
| title | text | not blank |
| summary | text | not blank; paraphrase of `docs/assets/training-score-policy.md` |
| keywords | text | Vietnamese search words, may be empty |

The migration stops if a section has no text.

## ai_training_section_v (new view)

`policy_key, section_key, category, title, summary, keywords, rules jsonb[{rule_key, description, points, unit}]`. Granted `SELECT` to `ai_gateway`. No evidence, no person.

Since migration 041 the view follows the handbook policy (`hcmus-1028-2020-handbook-v1`): it lists the sections of policies with display text in `TrainingPolicyLocalizedText` (migration 038), with the English label and description as `title` and `summary`, the Vietnamese ones as `keywords`, each rule's English description, points and unit, and a new last column `category_title`. The older policy's `TrainingPolicySectionText` is no longer read. Re-run the knowledge index after the migration; it deactivates the old policy's chunks.

## AiKnowledgeChunk (existing, spec 003)

Policy chunks: `source_type = 'scoring_policy'`, `source_id = '<policy>:<section>'`, `chunk_index = 0`, `audience = 'public'`, `trust = 'official'`, `content_hash = sha256(content)`. `ai_gateway` gains `INSERT, UPDATE` (Ai* table, design 6.4) and RLS policies where RLS is on.

## Activity (existing columns of migration 010)

`training_policy_key`, `training_section_key`, `section_classification` (`unclassified | proposed | confirmed`), `section_classification_reason`. A manager's choice writes `proposed` and the reason; clearing writes NULLs and `unclassified` (the table check requires both together). The section describes the activity and awards no points: scoring follows the organizer's published rule in `ActivityTrainingPolicy` (Phase D1, R26). The assistant's ranking uses that rule's section first, then a `confirmed` section only, and only when it belongs to the policy published for the activity's semester (migrations 039 and 042).
