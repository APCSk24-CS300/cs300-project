import { api, unwrap } from "@/libs/api-client";
import { isMockDataSource } from "@/libs/service-mode";
import type { components } from "@/types/openapi.gen";

export type VerificationReceipt = components["schemas"]["VerifyReceipt"];
const reviewPath = (activityId: string) => `/manager/activities/${encodeURIComponent(activityId)}/participation-review`;

export async function getParticipationReview(activityId: string, page: number) {
  return unwrap(await api.get<{ data: components["schemas"]["ParticipationReview"] }>(`${reviewPath(activityId)}?page=${page}`));
}

export async function verifyMockParticipation(activityId: string, revision: string) {
  if (!isMockDataSource()) throw new Error("Mock verification is unavailable");
  return unwrap(await api.post<{ data: VerificationReceipt }>(`${reviewPath(activityId)}/verify`, {}, {
    headers: { "If-Match": `"${revision}"` },
  }));
}

export async function getMockVerificationReceipt(activityId: string, verificationId: string, page: number) {
  if (!isMockDataSource()) throw new Error("Mock verification receipts are unavailable");
  const path = `${reviewPath(activityId)}/verifications/${encodeURIComponent(verificationId)}?page=${page}`;
  return unwrap(await api.get<{ data: VerificationReceipt }>(path));
}
