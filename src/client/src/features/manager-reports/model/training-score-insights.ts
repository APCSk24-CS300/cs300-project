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

/** Builds the immediately preceding, non-overlapping period with the same inclusive day count. */
export function previousEqualPeriod(period: { from: string; to: string }): { from: string; to: string } | null {
  if (!isValidComparisonPeriod(period.from, period.to)) return null;
  const start = Date.parse(`${period.from}T00:00:00Z`);
  const end = Date.parse(`${period.to}T00:00:00Z`);
  const duration = (end - start) / DAY;
  const previousEnd = start - DAY;
  const previousStart = previousEnd - duration * DAY;
  const from = new Date(previousStart).toISOString().slice(0, 10);
  const to = new Date(previousEnd).toISOString().slice(0, 10);
  return isValidComparisonPeriod(from, to) ? { from, to } : null;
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
  const cohortSize = (report: ManagerTrainingScoresReport) => Object.values(report.coverage).reduce((sum, value) => sum + value, 0) - report.coverage.confirmedZero;
  const currentCohort = cohortSize(current);
  const earlierCohort = cohortSize(earlier);
  const share = (count: number, total: number) => total === 0 ? 0 : count / total * 100;
  const coverage = fields.map((field) => ({
    field,
    current: current.coverage[field],
    earlier: earlier.coverage[field],
    change: current.coverage[field] - earlier.coverage[field],
    currentShare: share(current.coverage[field], currentCohort),
    earlierShare: share(earlier.coverage[field], earlierCohort),
    shareChange: share(current.coverage[field], currentCohort) - share(earlier.coverage[field], earlierCohort),
  }));
  const bands = [...new Set([...current.distribution, ...earlier.distribution].map((row) => row.band))].sort();
  const currentBands = new Map(current.distribution.map((row) => [row.band, row.students]));
  const earlierBands = new Map(earlier.distribution.map((row) => [row.band, row.students]));
  const distribution = bands.map((band) => {
    const now = currentBands.get(band) ?? 0;
    const before = earlierBands.get(band) ?? 0;
    return { band, current: now, earlier: before, change: now - before,
      currentShare: share(now, current.coverage.scored), earlierShare: share(before, earlier.coverage.scored),
      shareChange: share(now, current.coverage.scored) - share(before, earlier.coverage.scored) };
  });

  return { coverage, distribution, verifiedAwardsChange: current.verifiedAwards - earlier.verifiedAwards };
}

/** The largest positive and negative percentage-point changes between the score bands. */
export function largestScoreBandShifts(changes: ReturnType<typeof compareTrainingScoreReports>) {
  const increases = changes.distribution.filter((row) => row.shareChange > 0).sort((a, b) => b.shareChange - a.shareChange);
  const decreases = changes.distribution.filter((row) => row.shareChange < 0).sort((a, b) => a.shareChange - b.shareChange);
  return { increase: increases[0] ?? null, decrease: decreases[0] ?? null };
}

export function trainingScoreComparisonCsv(current: ManagerTrainingScoresReport, earlier: ManagerTrainingScoresReport, labels: {
  scope: string;
  currentPeriod: string;
  comparisonPeriod: string;
  metric: string;
  countChange: string;
  currentCount: string;
  currentShare: string;
  comparisonCount: string;
  comparisonShare: string;
  shareChange: string;
  coverage: Record<"scored" | "confirmedZero" | "incomplete" | "unavailable" | "noRecords" | "notAssessed", string>;
  verifiedAwards: string;
  band: (band: string) => string;
}): string {
  const csvCell = (value: string | number) => {
    if (typeof value === "number") return String(value);
    const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const lines: (string | number)[][] = [
    [labels.scope, current.scope],
    [labels.currentPeriod, `${current.period.from} to ${current.period.to}`],
    [labels.comparisonPeriod, `${earlier.period.from} to ${earlier.period.to}`],
    [],
    [labels.metric, labels.currentCount, labels.currentShare, labels.comparisonCount, labels.comparisonShare, labels.countChange, labels.shareChange],
  ];
  const changes = compareTrainingScoreReports(current, earlier);
  const oneDecimal = (value: number) => Math.round(value * 10) / 10;
  for (const row of changes.coverage) {
    lines.push([labels.coverage[row.field], row.current, oneDecimal(row.currentShare), row.earlier,
      oneDecimal(row.earlierShare), row.change, oneDecimal(row.shareChange)]);
  }
  lines.push([labels.verifiedAwards, current.verifiedAwards, "", earlier.verifiedAwards, "", changes.verifiedAwardsChange, ""]);
  for (const row of changes.distribution) {
    lines.push([labels.band(row.band), row.current, oneDecimal(row.currentShare), row.earlier,
      oneDecimal(row.earlierShare), row.change, oneDecimal(row.shareChange)]);
  }
  return "\uFEFF" + lines.map((line) => line.map((value) => csvCell(value ?? "")).join(",")).join("\r\n") + "\r\n";
}
