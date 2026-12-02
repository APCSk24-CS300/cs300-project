import { api, unwrap } from "@/libs/api-client";
import type { RichDoc } from "@/libs/rich-document";
import type { ActivityAnnouncement, NotificationOutcome, Page } from "@/features/manager-activities/types/manager-activities";

interface Envelope<T> {
  success: boolean;
  data: T;
}
type ListData = { items: ActivityAnnouncement[]; pagination: { page: number; limit: number; totalItems: number; totalPages: number } };

const base = (activityId: string) => `/manager/activities/${encodeURIComponent(activityId)}/announcements`;

/** What publishing returns: the announcement, and whether the notices to its audience could be created (UC-19 A6). */
export interface PublishedAnnouncement {
  announcement: ActivityAnnouncement;
  notifications: NotificationOutcome;
}

/** Announcements of an activity (UC-19). They can be created and listed, not edited (D-004). */
export const managerAnnouncementService = {
  async list(activityId: string, page = 1, limit = 10): Promise<Page<ActivityAnnouncement>> {
    const data = unwrap(await api.get<Envelope<ListData>>(`${base(activityId)}?page=${page}&limit=${limit}`));
    return { items: data.items, ...data.pagination };
  },

  async publish(activityId: string, input: { title: string; message: string } | { title: string; bodyDoc: RichDoc }): Promise<PublishedAnnouncement> {
    return unwrap(await api.post<Envelope<PublishedAnnouncement>>(base(activityId), input));
  },

  /** Repeats the notice step; people who already have the notification are skipped, so a retry never notifies twice. */
  async retryNotifications(activityId: string, announcementId: string): Promise<NotificationOutcome> {
    return unwrap(await api.post<Envelope<NotificationOutcome>>(`${base(activityId)}/${encodeURIComponent(announcementId)}/notifications/retry`));
  },
};
