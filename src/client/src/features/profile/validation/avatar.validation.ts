import { msg } from "@/i18n/message";

export const MAX_AVATAR_BYTES = 10 * 1024 * 1024;
/** Client feedback only; the API independently checks actual file contents. */
export function getAvatarError(file: Pick<File, 'size' | 'type'>): string | null {
 if (!['image/jpeg', 'image/png'].includes(file.type)) return msg("validation.avatarType");
 if (!file.size || file.size > MAX_AVATAR_BYTES) return msg("validation.avatarSize");
 return null;
}
