# AI assistant for manager training-score reports

This feature adds aggregate-only assistance to the **Training-score distribution** area of Manager Reports.

## What managers can do

- Review score coverage counts and see that confirmed zero scores are included in the scored group.
- Compare the current report with a non-overlapping period of up to 366 days. The selected organization or activity scope is reused. The table shows count changes and percentage-point changes, with coverage shares based on the full cohort and band shares based on scored students.
- Start a comparison with the immediately preceding period of the same length, and see the largest score-band share increase and decrease called out below the table.
- Download the comparison data as CSV with separate count, share and percentage-point columns for spreadsheet use.
- See review prompts for incomplete, unavailable, missing or not-assessed records, plus a consistency check between the scored count and score-band total.
- Ask the AI to explain coverage, search the official training-score policy, or draft a short shareable summary. Copy it or download it as a UTF-8 text file.
- Ask follow-up questions with the current report and, after it loads, the comparison report in context. Copy the generated summary from the report panel.

The comparison shows counts for each report period. Its cohorts can differ, so a change does not track individual students. The AI receives aggregate report values without student identifiers and cannot change scores, evidence, attendance or policy. Its explanations are advisory; the report remains the source for official counts.

## Files changed

| File | Purpose |
| --- | --- |
| `src/client/src/features/manager-reports/model/training-score-insights.ts` | Validates comparison periods, compares aggregate counts and shares, checks score-band totals, and builds a spreadsheet-safe comparison CSV. |
| `src/client/src/features/manager-reports/components/ManagerTrainingScoreAssistant.tsx` | Renders coverage explanations, comparisons, review prompts, AI Q&A, policy prompts, and copy/download actions for summaries and comparison data. |
| `src/client/src/features/manager-reports/components/ManagerReportsView.tsx` | Places the assistant under the score distribution report and passes the active scope and period. |
| `src/client/src/features/manager-reports/hooks/useManagerReport.ts` | Loads the comparison through the existing scoped manager-report flow. |
| `src/client/src/features/assistant/components/ChatComposer.tsx` | Supports a caller-provided message cap when report context is added to the AI request. |
| `src/client/src/messages/en.json` | English labels and AI prompts for the report assistant. |
| `src/client/src/messages/vi.json` | Vietnamese labels and AI prompts for the report assistant. |
| `docs/guides/manager-ai-training-score-assistant.md` | Describes the feature, request flow, limits and changed files. |
| `src/server/src/ai/AIGateway.ts` | Selects the verified manager prompt for manager sessions. |
| `src/server/src/ai/prompt/systemPrompt.ts` | Defines manager guidance, limits claims to supplied aggregate values and official policy results, and bumps the logged prompt version. |

## Request flow

The manager report endpoint first applies its existing permission and scope checks. The browser sends the aggregate fields from the report to the existing AI chat endpoint when the manager asks a question. A comparison report is fetched through the same report endpoint with the same scope and a different period. Policy questions use the existing `search_policy` tool. No new score mutation endpoint is added.
