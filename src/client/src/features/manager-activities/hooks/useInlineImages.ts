"use client";

import { useCallback, useMemo, useState } from "react";
import type { ImageLoader } from "@/components/ui/RichTextView";
import { checkFile, managerAttachmentService, MAX_INLINE_IMAGES } from "@/features/manager-activities/services/manager-attachment.service";

/**
 * What the rich-text editor and view of one activity need for images (spec 007 D-048, D-063, D-074): the loader that fetches an image with the
 * token, the upload of a new inline image (checked before it is sent), and the running count against the cap of 20. Without an activity (the
 * create form) there is nothing to attach to, so no upload function is returned.
 */
export function useInlineImages(activityId: string | undefined, initialCount: number) {
  const [count, setCount] = useState(initialCount);
  const loadImage = useMemo<ImageLoader | undefined>(() => (activityId ? managerAttachmentService.imageLoader(activityId) : undefined), [activityId]);
  const upload = useCallback(
    async (file: File) => {
      if (!activityId) throw new Error("Save the draft first, then add images.");
      const reason = checkFile(file, true);
      if (reason) throw new Error(reason);
      const saved = await managerAttachmentService.upload(activityId, file, true);
      setCount((n) => n + 1);
      return { attachmentId: saved.attachmentId, alt: file.name.replace(/\.[^.]+$/, "").slice(0, 200) };
    },
    [activityId],
  );
  return { loadImage, onUploadImage: activityId ? upload : undefined, imageCount: count, maxImages: MAX_INLINE_IMAGES };
}
