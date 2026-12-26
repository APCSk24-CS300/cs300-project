// Port of the body validation of src/server/src/services/ReferenceDataService.ts (field specs and readBody) for the MSW handlers.
import { isDay } from "@/mocks/utils/reference-calendar";
import type { FieldError } from "@/mocks/utils/reference-calendar";

export type Values = Record<string, unknown>;
export const ORGANIZATION_TYPES = ['club', 'faculty', 'department', 'student_affairs_office', 'office', 'union', 'association', 'center', 'external'] as const;

type Rule = (value: unknown) => string | null;
interface FieldSpec { rule: Rule, required?: boolean, nullable?: boolean }
type Spec = Record<string, FieldSpec>;

const text = (max: number): Rule => v => (typeof v === 'string' && v.trim() !== '' && v.length <= max ? null : `Enter 1 to ${max} characters`);
const pattern = (re: RegExp, message: string): Rule => v => (typeof v === 'string' && re.test(v) ? null : message);
const oneOf = (values: readonly string[]): Rule => v => (typeof v === 'string' && values.includes(v) ? null : `Use one of ${values.join(', ')}`);
const bool: Rule = v => (typeof v === 'boolean' ? null : 'Use true or false');
const id: Rule = v => (typeof v === 'string' && /^[1-9][0-9]{0,8}$/.test(v) ? null : 'Choose an item from the list');
const day: Rule = v => (isDay(v) ? null : 'Use a date YYYY-MM-DD');
const intRange = (min: number, max: number): Rule => v => (Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? null : `Use a whole number from ${min} to ${max}`);
const numRange = (min: number, max: number): Rule => v => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? null : `Use a number from ${min} to ${max}`);
const list = (item: Rule, max: number): Rule => v => (Array.isArray(v) && v.length <= max && v.every(x => item(x) === null) ? null : `Use a list of at most ${max} valid values`);
const floorText: Rule = v => (typeof v === 'string' && v.trim() === v && v !== '' && v.length <= 20 ? null : 'Use 1 to 20 characters without leading or trailing spaces');
const https: Rule = v => (typeof v === 'string' && /^https:\/\/\S+$/.test(v) && v.length <= 2000 ? null : 'Use an https:// link');

const NAMES: Spec = { nameVi: { rule: text(200), required: true }, nameEn: { rule: text(200), required: true } };
export const SPECS: Record<'program' | 'academicYear' | 'calendar' | 'campus' | 'building' | 'room' | 'organization' | 'term' | 'mapping', Spec> = {
  program: { code: { rule: pattern(/^[A-Z0-9_-]{1,20}$/, 'Use 1 to 20 capital letters, digits, _ or -'), required: true }, ...NAMES,
    programGroup: { rule: oneOf(['dai_tra', 'de_an', 'other']), required: true }, isActive: { rule: bool } },
  academicYear: { code: { rule: pattern(/^[0-9]{4}-[0-9]{4}$/, 'Use two consecutive years, e.g. 2026-2027'), required: true },
    startDate: { rule: day, required: true }, endDate: { rule: day, required: true } },
  calendar: { academicYearId: { rule: id, required: true }, code: { rule: pattern(/^[A-Z0-9_-]{1,40}$/, 'Use 1 to 40 capital letters, digits, _ or -'), required: true },
    ...NAMES, sourceNote: { rule: text(2000), nullable: true }, isActive: { rule: bool } },
  term: { code: { rule: oneOf(['HK1', 'HK2', 'HK3', 'HE']), required: true }, order: { rule: intRange(1, 9), required: true },
    type: { rule: oneOf(['regular', 'summer']), required: true }, ...NAMES,
    aliases: { rule: list(pattern(/^\S.{0,19}$/, 'alias'), 10) }, startDate: { rule: day, required: true },
    endDate: { rule: day, nullable: true }, endDateConfirmed: { rule: bool }, conductEvaluated: { rule: bool } },
  mapping: { programId: { rule: id, required: true }, academicYearId: { rule: id, required: true },
    facultyId: { rule: pattern(/^[A-Za-z0-9_-]{1,80}$/, 'Choose a faculty from the list'), nullable: true }, calendarId: { rule: id, required: true } },
  campus: { code: { rule: pattern(/^[A-Z0-9_-]{1,20}$/, 'Use 1 to 20 capital letters, digits, _ or -'), required: true }, ...NAMES,
    address: { rule: text(500), nullable: true }, mapUrl: { rule: https, nullable: true },
    latitude: { rule: numRange(-90, 90), nullable: true }, longitude: { rule: numRange(-180, 180), nullable: true },
    aliases: { rule: list(text(100), 50) }, isActive: { rule: bool } },
  building: { campusId: { rule: id, required: true }, code: { rule: pattern(/^[A-Za-z0-9_-]{1,20}$/, 'Use 1 to 20 letters, digits, _ or -'), required: true },
    ...NAMES, isActive: { rule: bool } },
  room: { buildingId: { rule: id, required: true }, code: { rule: pattern(/^[A-Za-z0-9._-]{1,20}$/, 'Use 1 to 20 letters, digits, ., _ or -'), required: true },
    ...NAMES, floor: { rule: floorText, nullable: true }, type: { rule: oneOf(['hall', 'classroom', 'lab', 'office', 'outdoor', 'other']), required: true },
    capacity: { rule: intRange(1, 100000), nullable: true }, accessible: { rule: bool }, isActive: { rule: bool } },
  organization: { code: { rule: pattern(/^[A-Z0-9_-]{1,30}$/, 'Use 1 to 30 capital letters, digits, _ or -'), required: true },
    nameVi: { rule: text(200), required: true }, nameEn: { rule: text(200), nullable: true },
    type: { rule: oneOf(ORGANIZATION_TYPES), required: true }, parentOrganizationId: { rule: id, nullable: true },
    facultyId: { rule: pattern(/^[A-Za-z0-9_-]{1,80}$/, 'Choose a faculty from the list'), nullable: true }, isActive: { rule: bool } }
};

/** Checks a body against a spec. Unknown fields are refused; `partial` is the patch mode. */
export function readBody(spec: Spec, body: unknown, partial: boolean, prefix = ''): { values: Values, errors: FieldError[] } {
  const errors: FieldError[] = [];
  const values: Values = {};
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { values, errors: [{ field: prefix || 'body', code: 'INVALID_VALUE', message: 'Send a JSON object' }] };
  const raw = body as Record<string, unknown>;
  for (const key of Object.keys(raw)) if (!spec[key]) errors.push({ field: prefix + key, code: 'INVALID_VALUE', message: `${key} cannot be set` });
  for (const [key, field] of Object.entries(spec)) {
    const value = raw[key];
    if (value === undefined) {
      if (field.required && !partial) errors.push({ field: prefix + key, code: 'REQUIRED', message: 'Required' });
      continue;
    }
    if (value === null) {
      if (field.nullable) values[key] = null;
      else errors.push({ field: prefix + key, code: field.required ? 'REQUIRED' : 'INVALID_VALUE', message: 'Required' });
      continue;
    }
    const problem = field.rule(value);
    if (problem) errors.push({ field: prefix + key, code: 'INVALID_VALUE', message: problem });
    else values[key] = typeof value === 'string' && key !== 'sourceNote' ? value.trim() : value;
  }
  if (partial && Object.keys(values).length === 0 && errors.length === 0) errors.push({ field: prefix || 'body', code: 'REQUIRED', message: 'Send at least one field' });
  return { values, errors };
}

