import type { ManagerTrainingScoresReport } from "@/features/manager-reports/types/manager-reports";

export type CoverageIssue = "incomplete" | "unavailable" | "noRecords" | "notAssessed";

const DAY = 24 * 60 * 60 * 1000;

export function isValidComparisonPeriod(from: string, to: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return false;
  const first = Date.parse(`${from}T00:00:00Z`);
  const last = Date.parse(`${to}T00:00:00Z`);
  const days = (last - first) / DAY;
  const exact = (date: number, value: string) => Number.isFinite(date) && new Date(date).toISOString().slice(0, 10) === value;
  return exact(first, from) && exact(last, to) && days >= 0 && days <= 366;
}

export function periodsOverlap(a: { from: string; to: string }, b: { from: string; to: string }): boolean {
  return a.from <= b.to && b.from <= a.to;
}

/** Checks only report arithmetic and coverage. It never judges or ranks an individual student. */
export function inspectTrainingScoreReport(report: ManagerTrainingScoresReport) {
  const coverage = report.coverage;
  const coverageIssues: { status: CoverageIssue; students: number }[] = ([
    ["incomplete", coverage.incomplete],
    ["unavailable", coverage.unavailable],
    ["noRecords", coverage.noRecords],
    ["notAssessed", coverage.notAssessed],
  ] as const).filter(([, students]) => students > 0).map(([status, students]) => ({ status, students }));
  const distributionStudents = report.distribution.reduce((sum, row) => sum + row.students, 0);

  return {
    coverageIssues,
    distributionMatchesScored: distributionStudents === coverage.scored,
  };
}

/** Fixed, comparable aggregate measures for two reports with the same manager-selected scope. */
export function compareTrainingScoreReports(current: ManagerTrainingScoresReport, earlier: ManagerTrainingScoresReport) {
  const fields = ["scored", "confirmedZero", "incomplete", "unavailable", "noRecords", "notAssessed"] as const;
  const coverage = fields.map((field) => ({
    field,
    current: current.coverage[field],
    earlier: earlier.coverage[field],
    change: current.coverage[field] - earlier.coverage[field],
  }));
  const bands = [...new Set([...current.distribution, ...earlier.distribution].map((row) => row.band))].sort();
  const currentBands = new Map(current.distribution.map((row) => [row.band, row.students]));
  const earlierBands = new Map(earlier.distribution.map((row) => [row.band, row.students]));
  const distribution = bands.map((band) => {
    const now = currentBands.get(band) ?? 0;
    const before = earlierBands.get(band) ?? 0;
    return { band, current: now, earlier: before, change: now - before };
  });

  return { coverage, distribution, verifiedAwardsChange: current.verifiedAwards - earlier.verifiedAwards };
}
