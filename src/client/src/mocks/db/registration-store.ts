/**
 * Mock data for Activity Registration (src/specs/006-activity-registration). Activity Management (UC-18)
 * is not built, so the activities, sessions and manager assignments live here. Kept in its own storage
 * key next to the main mock store; seeded relative to "now" so windows and deadlines stay meaningful.
 *
 * Students: `user-001` (seeded student, faculty 120) plus display-only students who fill lists and seats.
 * Manager: `user-002` is assigned to every activity except ACT-M04.
 */

import type { RichDoc } from "@/libs/rich-document";

export type MockActivityStatus = "draft" | "published" | "ongoing" | "completed" | "cancelled";
export type MockRegistrationStatus = "confirmed" | "waitlisted" | "cancelled" | "pending_approval" | "rejected";

export interface MockSession {
  id: string;
  startsAt: string;
  endsAt: string;
  location: string;
  capacity: number | null;
}

export interface MockActivity {
  id: string;
  title: string;
  description: string;
  /** The description as written in the editor; without it the text is shown as paragraphs. */
  descriptionDoc?: RichDoc | null;
  eligibilityNotes: string | null;
  category: string;
  organization: string;
  status: MockActivityStatus;
  /** A cancelled activity stays readable to students only if it was published first. */
  wasPublished?: boolean;
  /** null: no seat limit (UC-18 A12). */
  capacity: number | null;
  registrationOpensAt: string;
  registrationClosesAt: string;
  waitlistEnabled: boolean;
  cancellationDeadline: string | null;
  minSessionsRequired: number | null;
  sessions: MockSession[];
  eligibleFacultyIds: string[];
  managerIds: string[];
}

export interface MockRegistration {
  id: string;
  activityId: string;
  userId: string;
  attemptNumber: number;
  status: MockRegistrationStatus;
  registeredAt: string;
  waitlistedAt: string | null;
  confirmedAt: string | null;
  queueSequence: number | null;
  sessionIds: string[];
  decidedBy: string | null;
}

/** Students that exist only for registration lists (not sign-in accounts). */
export interface MockStudentProfile {
  id: string;
  fullName: string;
  email: string;
  facultyId: string;
  enrollmentYear: number;
}

export interface MockRegistrationDb {
  version: 1;
  activities: MockActivity[];
  registrations: MockRegistration[];
  students: MockStudentProfile[];
  notifications: { userId: string; activityId: string; type: string; message: string }[];
  audit: { actorUserId: string; registrationId: string; action: string; reason: string }[];
  nextRegistrationId: number;
  nextQueueSequence: number;
}

export const REGISTRATION_DB_KEY = "myhcmus:mock-registrations:v1";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function iso(base: number, offsetMs: number): string {
  return new Date(base + offsetMs).toISOString();
}

/** Today at 08:00 UTC (15:00 in Ho Chi Minh City) plus whole days, so sessions start at tidy times. */
function dayAt(base: number, days: number, hourUtc: number): string {
  const d = new Date(base);
  d.setUTCHours(hourUtc, 0, 0, 0);
  return new Date(d.getTime() + days * DAY).toISOString();
}

/** An inline image of the seeded rich description; the registration mock serves it. */
export const MOCK_DESCRIPTION_IMAGE_ID = "9001";

/** A description using every part the editor can write: headings, lists, links, colours, alignment and an image (spec 007 D-046). */
const GREEN_CAMPUS_DOC: RichDoc = {
  type: "doc",
  content: [
    { type: "paragraph", content: [{ type: "text", text: "Help keep the Linh Trung campus clean. " }, { type: "text", text: "Gloves, bags and water are provided.", marks: [{ type: "bold" }] }] },
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "What we will do" }] },
    {
      type: "orderedList",
      content: [
        { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Meet at Gate A and pick up a kit." }] }] },
        { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Clean the paths around the lake " }, { type: "text", text: "in small teams", marks: [{ type: "italic" }] }, { type: "text", text: "." }] }] },
        { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Sort what we collect for recycling." }] }] },
      ],
    },
    { type: "image", attrs: { attachmentId: MOCK_DESCRIPTION_IMAGE_ID, alt: "Volunteers sorting recycling at Gate A" } },
    { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "Bring with you" }] },
    {
      type: "bulletList",
      content: [
        { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Your student card." }] }] },
        { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "A hat and comfortable shoes." }] }] },
      ],
    },
    { type: "paragraph", content: [{ type: "text", text: "Arrive 15 minutes early to sign in.", marks: [{ type: "textColor", attrs: { color: "red" } }] }] },
    { type: "paragraph", attrs: { textAlign: "center" }, content: [{ type: "text", text: "More on the " }, { type: "text", text: "university website", marks: [{ type: "link", attrs: { href: "https://www.hcmus.edu.vn" } }] }, { type: "text", text: "." }] },
  ],
};

function activity(partial: Partial<MockActivity> & Pick<MockActivity, "id" | "title" | "sessions">, base: number): MockActivity {
  return {
    description: "",
    eligibilityNotes: null,
    category: "Community Service",
    organization: "HCMUS Youth Union",
    status: "published",
    capacity: 40,
    registrationOpensAt: iso(base, -5 * DAY),
    registrationClosesAt: iso(base, 7 * DAY),
    waitlistEnabled: false,
    cancellationDeadline: null,
    minSessionsRequired: null,
    eligibleFacultyIds: [],
    managerIds: ["user-002"],
    ...partial,
  };
}

const FILLER_STUDENTS: MockStudentProfile[] = [
  { id: "stu-101", fullName: "Hoàng Gia Bảo", email: "bao.hg@example.invalid", facultyId: "120", enrollmentYear: 2023 },
  { id: "stu-102", fullName: "Lý Thanh Hà", email: "ha.lt@example.invalid", facultyId: "110", enrollmentYear: 2024 },
  { id: "stu-103", fullName: "Đỗ Minh Quân", email: "quan.dm@example.invalid", facultyId: "140", enrollmentYear: 2022 },
  { id: "stu-104", fullName: "Ngô Phương Linh", email: "linh.np@example.invalid", facultyId: "120", enrollmentYear: 2025 },
  { id: "stu-105", fullName: "Bùi Đức Trí", email: "tri.bd@example.invalid", facultyId: "280", enrollmentYear: 2024 },
];

export function createRegistrationSeed(now: number = Date.now()): MockRegistrationDb {
  const activities: MockActivity[] = [
    activity({
      id: "ACT-M01", title: "Green Campus Cleanup", capacity: 40,
      description: "Help keep the Linh Trung campus clean. Gloves, bags and water are provided.",
      descriptionDoc: GREEN_CAMPUS_DOC,
      sessions: [{ id: "101", startsAt: dayAt(now, 10, 1), endsAt: dayAt(now, 10, 4), location: "Linh Trung campus, Room A12 (meet at Gate A)", capacity: null }],
    }, now),
    activity({
      id: "ACT-M02", title: "Intro to Machine Learning Workshop", category: "Academic Workshop",
      organization: "Faculty of Information Technology", capacity: 60, minSessionsRequired: 2,
      description: "Three hands-on evenings. Attend at least two to qualify for training-score credit.",
      sessions: [
        { id: "201", startsAt: dayAt(now, 12, 11), endsAt: dayAt(now, 12, 13), location: "Nguyen Van Cu campus, Room B32", capacity: 30 },
        { id: "202", startsAt: dayAt(now, 13, 11), endsAt: dayAt(now, 13, 13), location: "Nguyen Van Cu campus, Room B32", capacity: 30 },
        { id: "203", startsAt: dayAt(now, 14, 11), endsAt: dayAt(now, 14, 13), location: "Nguyen Van Cu campus, Room F02", capacity: 2 },
      ],
    }, now),
    activity({
      id: "ACT-M03", title: "Blood Donation Day", capacity: 3, waitlistEnabled: true,
      organization: "Student Volunteer Network",
      description: "Donate blood with the Ho Chi Minh City Blood Transfusion Center.",
      sessions: [{ id: "301", startsAt: dayAt(now, 9, 1), endsAt: dayAt(now, 9, 5), location: "Nguyen Van Cu campus, Hội trường I", capacity: null }],
    }, now),
    activity({
      id: "ACT-M04", title: "Mathematics Olympiad Prep", category: "Academic Workshop",
      organization: "Faculty of Mathematics and Computer Science", eligibleFacultyIds: ["110"],
      eligibilityNotes: "Open to students of the Mathematics field only.", managerIds: [],
      description: "Problem-solving sessions for the national student Olympiad.",
      sessions: [{ id: "401", startsAt: dayAt(now, 15, 2), endsAt: dayAt(now, 15, 5), location: "Linh Trung campus, Room E21", capacity: null }],
    }, now),
    activity({
      id: "ACT-M05", title: "Career Fair 2027", category: "Career",
      registrationOpensAt: iso(now, 3 * DAY), registrationClosesAt: iso(now, 20 * DAY),
      description: "Meet more than 50 employers. Registration opens soon.",
      sessions: [{ id: "501", startsAt: dayAt(now, 25, 1), endsAt: dayAt(now, 25, 9), location: "Linh Trung campus, Room C20 (Sports Hall)", capacity: null }],
    }, now),
    activity({
      id: "ACT-M06", title: "Hackathon Night", category: "Competition", organization: "Faculty of Information Technology",
      description: "Build something in one evening. Overlaps with the English Speaking Club session.",
      sessions: [{ id: "601", startsAt: dayAt(now, 20, 12), endsAt: dayAt(now, 20, 16), location: "Linh Trung campus, Room F11 (Innovation Lab)", capacity: null }],
    }, now),
    activity({
      id: "ACT-M07", title: "English Speaking Club", category: "Skills",
      description: "Practise speaking English with friendly peers.",
      sessions: [{ id: "701", startsAt: dayAt(now, 20, 11), endsAt: dayAt(now, 20, 13), location: "Nguyen Van Cu campus, Room D30 (Library)", capacity: null }],
    }, now),
    activity({
      id: "ACT-M08", title: "Volunteer Teaching Trip", capacity: 2, waitlistEnabled: true,
      organization: "Student Volunteer Network",
      description: "Teach basic computer skills at a rural school in Long An.",
      sessions: [{ id: "801", startsAt: dayAt(now, 18, 0), endsAt: dayAt(now, 18, 10), location: "Nguyen Van Cu campus, Room A05 (departure)", capacity: null }],
    }, now),
    activity({
      id: "ACT-M09", title: "Orientation Week Support", registrationOpensAt: iso(now, -10 * DAY), registrationClosesAt: iso(now, -1 * DAY),
      description: "Guide new students around campus.",
      sessions: [{ id: "901", startsAt: dayAt(now, 1, 1), endsAt: dayAt(now, 1, 5), location: "Nguyen Van Cu campus, Room G10", capacity: null }],
    }, now),
    activity({
      id: "ACT-M10", title: "Ngày hội Nhiếp ảnh", status: "completed", category: "Arts",
      registrationOpensAt: iso(now, -40 * DAY), registrationClosesAt: iso(now, -30 * DAY),
      description: "Campus life through your lens.",
      sessions: [{ id: "1001", startsAt: dayAt(now, -25, 1), endsAt: dayAt(now, -25, 4), location: "Nguyen Van Cu campus, Room C15 (Gallery Hall)", capacity: null }],
    }, now),
    activity({
      id: "ACT-M11", title: "Peer Mentoring Circle", category: "Leadership and Personal Development",
      organization: "Student Affairs Office", capacity: 25,
      description: "Small-group mentoring with senior students. The organizers review each request.",
      sessions: [{ id: "1201", startsAt: dayAt(now, 16, 1), endsAt: dayAt(now, 16, 3), location: "Nguyen Van Cu campus, Room I24", capacity: null }],
    }, now),
    activity({
      id: "ACT-M12", title: "Open Library Night", capacity: null,
      organization: "Central Library",
      description: "Late opening of the library with study tables, quiet rooms and board games. Come and go as you like.",
      sessions: [{ id: "1301", startsAt: dayAt(now, 22, 11), endsAt: dayAt(now, 22, 14), location: "Linh Trung campus, Central Library", capacity: null }],
    }, now),
    activity({
      id: "ACT-M13", title: "Startup Talk Series", category: "Career",
      organization: "Faculty of Information Technology",
      description: "Founders share what they learned. The schedule will be announced soon.",
      sessions: [],
    }, now),
    activity({
      id: "ACT-M14", title: "Lunar New Year Fair", status: "cancelled", wasPublished: true,
      organization: "HCMUS Youth Union",
      description: "Food stalls and traditional games before the Tết holiday. This year's fair has been cancelled.",
      sessions: [{ id: "1401", startsAt: dayAt(now, 27, 1), endsAt: dayAt(now, 27, 9), location: "Linh Trung campus, Main Square", capacity: null }],
    }, now),
    activity({
      id: "ACT-M15", title: "Debate Skills Workshop", category: "Leadership and Personal Development", capacity: 6,
      organization: "Academic Skills Club",
      description: "Learn to build an argument and answer under time pressure.",
      sessions: [{ id: "1501", startsAt: dayAt(now, 24, 2), endsAt: dayAt(now, 24, 4), location: "Nguyen Van Cu campus, Room E05", capacity: null }],
    }, now),
    activity({ id: "act-001", title: "HỘI THẢO ĐỊNH HƯỚNG KIẾN THỨC VÀ KỸ NĂNG THIẾT KẾ VI MẠCH NĂM 2026", category: "Technology and Innovation", organization: "Faculty of Information Technology", description: "Explore integrated circuit design, the skills needed to enter the field, and student project opportunities.", sessions: [{ id: "1101", startsAt: dayAt(now, 10, 1), endsAt: dayAt(now, 10, 4), location: "Nguyen Van Cu campus, Room B32", capacity: null }] }, now),
    activity({ id: "act-002", title: "CAMPUS VOLUNTEER DAY 2026", organization: "Student Volunteer Network", description: "Join fellow students for a day of campus service and community projects.", sessions: [{ id: "1102", startsAt: dayAt(now, 11, 1), endsAt: dayAt(now, 11, 5), location: "Linh Trung campus, Room A12", capacity: null }] }, now),
    activity({ id: "act-003", title: "THÔNG BÁO CUỘC THI SÁNG TẠO VIDEO NGẮN VỀ HCMUS NĂM 2026", category: "Arts and Creativity", organization: "Photography Club", description: "Create a short video that shares your view of HCMUS student life.", sessions: [{ id: "1103", startsAt: dayAt(now, 12, 1), endsAt: dayAt(now, 12, 4), location: "Online", capacity: null }] }, now),
    activity({ id: "act-004", title: "WORKSHOP KỸ NĂNG THUYẾT TRÌNH", category: "Leadership and Personal Development", organization: "Academic Skills Club", description: "Practice presentation planning, slide design, and confident public speaking.", sessions: [{ id: "1104", startsAt: dayAt(now, 13, 6), endsAt: dayAt(now, 13, 9), location: "Linh Trung campus, Room D03", capacity: null }] }, now),
    activity({ id: "act-005", title: "STUDENT RESEARCH SHOWCASE", category: "Academic Workshop", organization: "Academic Skills Club", description: "Explore student research projects and meet the teams behind them.", sessions: [{ id: "1105", startsAt: dayAt(now, 14, 1), endsAt: dayAt(now, 14, 8), location: "Nguyen Van Cu campus, Hội trường I", capacity: null }] }, now),
  ];

  const registrations: MockRegistration[] = [];
  let nextId = 1;
  let nextQueue = 1;
  const add = (activityId: string, userId: string, status: MockRegistrationStatus, daysAgo: number, sessionIds?: string[]) => {
    const act = activities.find((a) => a.id === activityId)!;
    const at = iso(now, -daysAgo * DAY);
    registrations.push({
      id: String(nextId++), activityId, userId, attemptNumber: 1, status, registeredAt: at,
      waitlistedAt: status === "waitlisted" ? at : null,
      confirmedAt: status === "confirmed" ? at : null,
      queueSequence: status === "waitlisted" ? nextQueue++ : null,
      sessionIds: sessionIds ?? (status === "cancelled" ? [] : act.sessions.map((s) => s.id)),
      decidedBy: null,
    });
  };

  for (const s of FILLER_STUDENTS) add("ACT-M01", s.id, "confirmed", 3);
  add("ACT-M02", "stu-101", "confirmed", 2, ["201", "203"]);
  add("ACT-M02", "stu-104", "confirmed", 2, ["202", "203"]);
  add("ACT-M03", "stu-101", "confirmed", 4);
  add("ACT-M03", "stu-102", "confirmed", 4);
  add("ACT-M03", "stu-103", "confirmed", 3);
  add("ACT-M03", "stu-105", "waitlisted", 2);
  add("ACT-M07", "user-001", "confirmed", 2);
  add("ACT-M08", "stu-102", "confirmed", 5);
  add("ACT-M08", "stu-104", "confirmed", 5);
  add("ACT-M08", "stu-103", "waitlisted", 3);
  add("ACT-M08", "user-001", "waitlisted", 1);
  add("ACT-M09", "user-001", "confirmed", 6);
  add("ACT-M09", "stu-105", "cancelled", 6);
  add("ACT-M10", "user-001", "cancelled", 35);
  add("ACT-M11", "user-001", "pending_approval", 1);
  for (const s of FILLER_STUDENTS) add("ACT-M15", s.id, "confirmed", 2);

  return {
    version: 1,
    activities,
    registrations,
    students: FILLER_STUDENTS.map((s) => ({ ...s })),
    notifications: [],
    audit: [],
    nextRegistrationId: nextId,
    nextQueueSequence: nextQueue,
  };
}

let memory: MockRegistrationDb | null = null;

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readRegistrationDb(): MockRegistrationDb {
  const store = storage();
  if (store) {
    try {
      const raw = store.getItem(REGISTRATION_DB_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as MockRegistrationDb;
        if (parsed && parsed.version === 1 && Array.isArray(parsed.activities)) {
          const existing = new Set(parsed.activities.map((activity) => activity.id));
          const missing = createRegistrationSeed().activities.filter((activity) => activity.id.startsWith("act-") && !existing.has(activity.id));
          if (missing.length) {
            parsed.activities.push(...missing);
            writeRegistrationDb(parsed);
          }
          return parsed;
        }
      }
    } catch {
      // corrupted: re-seed below
    }
  } else if (memory) {
    return memory;
  }
  const seed = createRegistrationSeed();
  writeRegistrationDb(seed);
  return seed;
}

export function writeRegistrationDb(db: MockRegistrationDb): void {
  const store = storage();
  if (!store) {
    memory = db;
    return;
  }
  try {
    store.setItem(REGISTRATION_DB_KEY, JSON.stringify(db));
  } catch {
    memory = db;
  }
}

export function updateRegistrationDb<T>(mutate: (db: MockRegistrationDb) => T): T {
  const db = readRegistrationDb();
  const result = mutate(db);
  writeRegistrationDb(db);
  return result;
}

/** Fresh seed (tests, dev tools). */
export function resetRegistrationDb(now?: number): void {
  memory = null;
  writeRegistrationDb(createRegistrationSeed(now));
}
