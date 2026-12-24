import { adminUserHandlers } from "@/mocks/handlers/admin-users";
import { aiHandlers } from "@/mocks/handlers/ai";
import { adminAuditHandlers } from "@/mocks/handlers/admin-audit";
import { adminAiFlagHandlers } from "@/mocks/handlers/admin-ai-flags";
import { adminAiHandlers } from "@/mocks/handlers/admin-ai";
import { adminAiKnowledgeHandlers } from "@/mocks/handlers/admin-ai-knowledge";
import { adminConfigHandlers } from "@/mocks/handlers/admin-config";
import { adminReportHandlers } from "@/mocks/handlers/admin-reports";
import { adminLookupHandlers } from "@/mocks/handlers/admin-lookups";
import { referenceDataHandlers } from "@/mocks/handlers/reference-data";
import { adminMembershipHandlers } from "@/mocks/handlers/admin-memberships";
import { managerActivityHandlers } from "@/mocks/handlers/manager-activities";
import { managerAttachmentHandlers } from "@/mocks/handlers/manager-attachments";
import { managerHistoryHandlers } from "@/mocks/handlers/manager-history";
import { managerImportHandlers } from "@/mocks/handlers/manager-imports";
import { managerAnnouncementHandlers } from "@/mocks/handlers/manager-announcements";
import { managerReportHandlers } from "@/mocks/handlers/manager-reports";
import { managerTrainingSectionHandlers } from "@/mocks/handlers/manager-training-sections";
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
import { requestRecognitionHandlers, requestStudentHandlers } from "@/mocks/requestRecognitionHandlers";
import { notificationPreferenceHandlers } from "@/mocks/handlers/notification-preferences";

import { function7AttendanceHandlers } from "@/mocks/handlers/function7-attendance";
import { function7AttendanceListHandlers } from "@/mocks/handlers/function7-attendance-lists";
import { function7VerificationHandlers } from "@/mocks/handlers/function7-verification";
import { function7HistoryHandlers } from "@/mocks/handlers/function7-history";
import { function7NonActivityHandlers } from "@/mocks/handlers/function7-non-activity";
import { function7TrainingScoresHandlers } from "@/mocks/handlers/function7-training-scores";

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
  ...adminAiFlagHandlers,
  ...adminAiHandlers,
  ...adminAiKnowledgeHandlers,
  ...adminImportHandlers,
  ...adminConfigHandlers,
  ...adminReportHandlers,
  ...adminLookupHandlers,
  ...referenceDataHandlers,
  ...adminMembershipHandlers,
  ...registrationHandlers,
  ...managerActivityHandlers,
  ...function7AttendanceHandlers,
  ...function7AttendanceListHandlers,
  ...function7VerificationHandlers,
  ...function7HistoryHandlers,
  ...function7NonActivityHandlers,
  ...function7TrainingScoresHandlers,
  ...managerAttachmentHandlers,
  ...managerHistoryHandlers,
  ...managerImportHandlers,
  ...managerAnnouncementHandlers,
  ...managerReportHandlers,
  ...managerTrainingSectionHandlers,
  ...referenceHandlers,
  ...hubHandlers,
  ...aiHandlers,
  ...notificationPreferenceHandlers,
  ...notificationHandlers,
  ...requestRecognitionHandlers,
  ...requestStudentHandlers,
];
