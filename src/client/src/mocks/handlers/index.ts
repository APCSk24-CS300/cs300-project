import { adminUserHandlers } from "@/mocks/handlers/admin-users";
import { aiHandlers } from "@/mocks/handlers/ai";
import { adminAuditHandlers } from "@/mocks/handlers/admin-audit";
import { adminConfigHandlers } from "@/mocks/handlers/admin-config";
import { adminReportHandlers } from "@/mocks/handlers/admin-reports";
import { adminLookupHandlers } from "@/mocks/handlers/admin-lookups";
import { adminMembershipHandlers } from "@/mocks/handlers/admin-memberships";
import { managerActivityHandlers } from "@/mocks/handlers/manager-activities";
import { managerAttachmentHandlers } from "@/mocks/handlers/manager-attachments";
import { managerHistoryHandlers } from "@/mocks/handlers/manager-history";
import { managerImportHandlers } from "@/mocks/handlers/manager-imports";
import { managerAnnouncementHandlers } from "@/mocks/handlers/manager-announcements";
import { managerReportHandlers } from "@/mocks/handlers/manager-reports";
import { adminImportHandlers } from "@/mocks/handlers/admin-imports";
import { adminPermissionHandlers } from "@/mocks/handlers/admin-permissions";
import { adminRoleHandlers } from "@/mocks/handlers/admin-roles";
import { adminUserWriteHandlers } from "@/mocks/handlers/admin-users-write";
import { authHandlers } from "@/mocks/handlers/auth";
import { calendarHandlers } from "@/mocks/handlers/calendar";
import { activityDiscoveryHandlers } from "@/mocks/handlers/activity-discovery";
import { hubHandlers } from "@/mocks/handlers/hub";
import { profileHandlers } from "@/mocks/handlers/profile";
import { referenceHandlers } from "@/mocks/handlers/reference";
import { registrationHandlers } from "@/mocks/handlers/registrations";
import { notificationHandlers } from "@/mocks/handlers/notifications";
import { notificationPreferenceHandlers } from "@/mocks/handlers/notification-preferences";

/** One handler set for the browser worker (mock mode) and Vitest (msw/node). */
export const handlers = [
  ...authHandlers,
  ...calendarHandlers,
  ...activityDiscoveryHandlers,
  ...profileHandlers,
  ...adminUserHandlers,
  ...adminUserWriteHandlers,
  ...adminRoleHandlers,
  ...adminPermissionHandlers,
  ...adminAuditHandlers,
  ...adminImportHandlers,
  ...adminConfigHandlers,
  ...adminReportHandlers,
  ...adminLookupHandlers,
  ...adminMembershipHandlers,
  ...registrationHandlers,
  ...managerActivityHandlers,
  ...managerAttachmentHandlers,
  ...managerHistoryHandlers,
  ...managerImportHandlers,
  ...managerAnnouncementHandlers,
  ...managerReportHandlers,
  ...referenceHandlers,
  ...hubHandlers,
  ...aiHandlers,
  ...notificationPreferenceHandlers,
  ...notificationHandlers,
];
