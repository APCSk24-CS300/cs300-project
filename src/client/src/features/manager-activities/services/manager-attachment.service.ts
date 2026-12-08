import { msg } from "@/i18n/message";
import { api, unwrap } from "@/libs/api-client";
import type { ActivityAttachment } from "@/features/manager-activities/types/manager-activities";
import type { ImageLoader } from "@/components/ui/RichTextView";

interface Envelope<T> {
  success: boolean;
  data: T;
}

export interface AttachmentLists {
  files: ActivityAttachment[];
  inlineImages: ActivityAttachment[];
}

/** The limits of D-050 and D-063, checked before a file is sent; the server checks them again. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_FILES = 10;
export const MAX_INLINE_IMAGES = 20;
export const ACCEPTED_TYPES = ["application/pdf", "image/png", "image/jpeg", "image/webp"] as const;
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

const base = (activityId: string) => `/manager/activities/${encodeURIComponent(activityId)}/attachments`;
const one = (activityId: string, attachmentId: string) => `${base(activityId)}/${encodeURIComponent(attachmentId)}`;

/** What is wrong with a file before it is sent, or null. The type check here is by declared type; the server decides from the file content. */
export function checkFile(file: File, inline: boolean): string | null {
  if (file.size === 0) return msg("managerActivities.files.empty");
  if (file.size > MAX_FILE_BYTES) return msg("managerActivities.files.tooLarge");
  const allowed: readonly string[] = inline ? IMAGE_TYPES : ACCEPTED_TYPES;
  if (!allowed.includes(file.type)) return inline ? msg("managerActivities.files.imageTypes") : msg("managerActivities.files.fileTypes");
  return null;
}

/** Files and inline images of an activity (UC-18, spec 007). Downloads go through the API client with the token (D-074). */
export const managerAttachmentService = {
  async list(activityId: string): Promise<AttachmentLists> {
    return unwrap(await api.get<Envelope<AttachmentLists>>(base(activityId)));
  },

  async upload(activityId: string, file: File, inline = false): Promise<ActivityAttachment> {
    const form = new FormData();
    form.append("file", file, file.name);
    if (inline) form.append("inline", "true");
    return unwrap(await api.post<Envelope<ActivityAttachment>>(base(activityId), form));
  },

  async remove(activityId: string, attachmentId: string): Promise<void> {
    await api.delete(one(activityId, attachmentId));
  },

  /** The bytes of a file or an inline image, as a Blob the caller turns into a URL and revokes (D-074). */
  download(activityId: string, attachmentId: string): Promise<Blob> {
    return api.blob(one(activityId, attachmentId));
  },

  /** An image loader for `RichTextView` on a manager page. Stable per activity, so the view does not reload its images on every render. */
  imageLoader(activityId: string): ImageLoader {
    return (attachmentId) => managerAttachmentService.download(activityId, attachmentId);
  },
};
