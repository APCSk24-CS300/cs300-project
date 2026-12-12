import { api, unwrap } from "@/libs/api-client";

type Envelope<T> = { success: true; data: T };
type Semester = { semesterId: string; academicYear: string; name: string; startsOn: string; endsOn: string };
type ParticipationItem = { outcome: "pending_verification" | "overdue" | "verified" | "not_eligible" | null };
type Page<T> = { items: T[]; pagination: { totalItems: number } };
type Score = { state: "authoritative" | "no_records" | "configuration_unavailable" | "integrity_exception"; total: string | null };

/** UC-32 dashboard adapter for the UC-21–24 student read endpoints from functional group 7. */
export const studentOverviewService = {
  async getVerifiedParticipationCount(academicYear: string): Promise<number> {
    const query = new URLSearchParams({ page: "1", limit: "100", semesterId: academicYear });
    const response = unwrap(await api.get<Envelope<Page<ParticipationItem>>>(`/participation/me?${query}`));
    return response.items.filter((item) => item.outcome === "verified").length;
  },
  async getTrainingScore(): Promise<{ total: string | null; state: Score["state"] } | null> {
    const semesters = unwrap(await api.get<Envelope<{ items: Semester[] }>>("/training-scores/me/semesters")).items;
    const semester = [...semesters].sort((a, b) => b.startsOn.localeCompare(a.startsOn))[0];
    if (!semester) return null;
    const query = new URLSearchParams({ semesterId: semester.semesterId, page: "1", limit: "100" });
    const score = unwrap(await api.get<Envelope<Score>>(`/training-scores/me?${query}`));
    return { total: score.state === "authoritative" || score.state === "no_records" ? score.total : null, state: score.state };
  },
};
