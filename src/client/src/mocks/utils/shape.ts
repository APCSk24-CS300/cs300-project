import type { MockDb, MockUser } from "@/mocks/db/types";
import { getApiBaseUrl } from "@/libs/api-client";
import { effectiveCodes } from "@/mocks/db/permissions";

/** Builds contract-shaped payloads (openapi.yaml + gap fields) from mock records. */

export function apiUrl(path: string): string {
  return `${getApiBaseUrl()}${path}`;
}

function facultyOf(db: MockDb, user: MockUser) {
  const faculty = db.faculties.find((f) => f.id === user.facultyId);
  return faculty ? { id: faculty.id, code: faculty.code, name: faculty.name } : null;
}

/** What the account may do now (specs/008-permission-model). */
export function permissionsOf(db: MockDb, user: MockUser): string[] {
  return effectiveCodes(db, user);
}

/** `Profile` + gap fields `role: null` (GAP-O) and `mustChangePassword` (GAP-M). */
export function toProfile(db: MockDb, user: MockUser) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phoneNumber: user.phoneNumber,
    avatarUrl: user.avatarUrl ?? null,
    academicInfo:
      user.role === "student"
        ? {
            studentNumber: user.studentNumber,
            faculty: facultyOf(db, user),
            major: null,
            enrollmentYear: null,
          }
        : null,
    role: user.role,
    interests: [],
    status: user.status,
    mustChangePassword: user.mustChangePassword,
  };
}

/** `AdminUser`. `permissions` only in single-user responses. */
export function toAdminUser(db: MockDb, user: MockUser, withPermissions: boolean) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phoneNumber: user.phoneNumber,
    status: user.status,
    studentNumber: user.studentNumber,
    faculty: facultyOf(db, user),
    role: user.role,
    ...(withPermissions ? { permissions: permissionsOf(db, user) } : {}),
    createdAt: user.createdAt,
    version: user.version,
  };
}
