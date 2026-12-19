import { api, unwrap } from "@/libs/api-client";
import type {
  TrainingSectionList, TrainingSectionSuggestionRequest, TrainingSectionSuggestionResult,
} from "@/features/manager-activities/types/manager-activities";

interface Envelope<T> {
  success: boolean;
  data: T;
}

/**
 * Training policy sections for the activity form (spec 010-rag-section-suggestions): the list for the picker and the AI suggestions
 * for a description that is typed but not saved. Errors come back as `ApiError`: 429 carries `retryAfterSeconds`, 503 means the
 * assistant is switched off or unavailable, and the picker still works without it.
 */
export const trainingSectionService = {
  async list(): Promise<TrainingSectionList> {
    return unwrap(await api.get<Envelope<TrainingSectionList>>("/manager/training-sections"));
  },

  async suggest(input: TrainingSectionSuggestionRequest): Promise<TrainingSectionSuggestionResult> {
    return unwrap((await api.request<Envelope<TrainingSectionSuggestionResult>>("/manager/training-sections/suggestions", "POST", { body: input })).data);
  },
};
