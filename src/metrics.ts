import type { Snapshot, SnapshotFunction } from './api';

export type MetricKey = 'cpu_instructions' | 'read_bytes' | 'write_bytes' | 'read_entries' | 'write_entries';

export const METRIC_KEYS: MetricKey[] = ['cpu_instructions', 'read_bytes', 'write_bytes', 'read_entries', 'write_entries'];

export const METRIC_LABELS: Record<MetricKey, string> = {
  cpu_instructions: 'CPU instructions',
  read_bytes: 'Read bytes',
  write_bytes: 'Write bytes',
  read_entries: 'All entries',
  write_entries: 'Read-write entries',
};

// generatedAt is the snapshot's generated_at as written (it may be '' or not a date), so the chart
// tooltip can say when the snapshot was measured (#63); it is never drawn as a series.
export type ChartPoint = { commit: string; generatedAt: string } & Record<MetricKey, number | null>;

// Sensible ordering for case-sensitive function names: alphabetical and numeric-aware
// (fn2 before fn10), ignoring case first and using the exact spelling to break ties,
// so names that differ only by case stay distinct and in a stable order.
export function compareFunctionNames(a: string, b: string): number {
  const folded = a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  if (folded !== 0) return folded;
  return a < b ? -1 : a > b ? 1 : 0;
}

function valueOf(fn: SnapshotFunction, key: MetricKey): number | null {
  const value = fn[key];
  return typeof value === 'number' ? value : null;
}

// The snapshot's entry for a function, if it has exactly one. Core before v0.2.3 did not reject
// a fixture that repeated a name, so older snapshots can hold two entries for one name; neither
// is that function's measurement, so the function counts as unmeasured there.
export function uniqueFunction(snapshot: Snapshot, name: string): SnapshotFunction | undefined {
  const matches = snapshot.functions.filter(f => f.name === name);
  return matches.length === 1 ? matches[0] : undefined;
}

function isRepeated(snapshot: Snapshot, name: string): boolean {
  return snapshot.functions.filter(f => f.name === name).length > 1;
}

// A metric's value for one snapshot: the selected function's value, or the sum
// over all functions when selectedFunction is 'all'. null means unknown: the
// function is missing from the snapshot or repeated in it, or a value was not
// reported. A sum is never taken over a partial set of values; repeated entries
// are each a real measurement, so the sum includes them. `exclude` names functions the reader
// left out of the sum; if none of the snapshot's functions is left, the value is unknown, not 0.
export function metricValue(snapshot: Snapshot, selectedFunction: string, key: MetricKey, exclude?: ReadonlySet<string>): number | null {
  if (selectedFunction !== 'all') {
    const fn = uniqueFunction(snapshot, selectedFunction);
    return fn ? valueOf(fn, key) : null;
  }
  const included = exclude && exclude.size > 0 ? snapshot.functions.filter(fn => !exclude.has(fn.name)) : snapshot.functions;
  if (included.length === 0) return null;
  let total = 0;
  for (const fn of included) {
    const value = valueOf(fn, key);
    if (value === null) return null;
    total += value;
  }
  return total;
}

// Memory (core's memory_bytes) is kept apart from METRIC_KEYS: core does not compare it, so the
// regression card, trend alerts and top movers leave it out. Only a positive number is a
// measurement. Core writes null when the RPC does not report memory (every current RPC), and
// core before 2026-10-26 (BudgetGate/soroban-budget-core 94fae9b) wrote 0 when the RPC sent no
// cost.memBytes, so a 0 is unknown, never a real use of 0 bytes.
export function usableMemory(fn: SnapshotFunction): number | null {
  const value = fn.memory_bytes;
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

// Memory for one snapshot, as metricValue gives a metric: one function, or the sum over all
// functions ('all'), null when any part is unknown.
export function memoryValue(snapshot: Snapshot, selectedFunction: string): number | null {
  if (selectedFunction !== 'all') {
    const fn = uniqueFunction(snapshot, selectedFunction);
    return fn ? usableMemory(fn) : null;
  }
  if (snapshot.functions.length === 0) return null;
  let total = 0;
  for (const fn of snapshot.functions) {
    const value = usableMemory(fn);
    if (value === null) return null;
    total += value;
  }
  return total;
}

// Whether any function in any snapshot has a usable memory value; without one the page shows no
// memory chart or column.
export function hasUsableMemory(snapshots: Snapshot[]): boolean {
  return snapshots.some(s => s.functions.some(fn => usableMemory(fn) !== null));
}

export const MEMORY_KEY = 'memory_bytes';

// One row per snapshot with memory for the selection ('all' or one function) under MEMORY_KEY,
// or, for compared functions, under each function's key.
export function memoryRows(snapshots: Snapshot[], selection: string | string[]): SeriesRow[] {
  return snapshots.map(snapshot => {
    const row: SeriesRow = { commit: snapshot.commit_sha.substring(0, 7), generatedAt: snapshot.generated_at };
    if (typeof selection === 'string') row[MEMORY_KEY] = memoryValue(snapshot, selection);
    else for (const name of selection) row[functionKey(name)] = memoryValue(snapshot, name);
    return row;
  });
}

export function toChartPoints(snapshots: Snapshot[], selectedFunction: string, exclude?: ReadonlySet<string>): ChartPoint[] {
  return snapshots.map(snapshot => {
    const point: ChartPoint = {
      commit: snapshot.commit_sha.substring(0, 7),
      generatedAt: snapshot.generated_at,
      cpu_instructions: null,
      read_bytes: null,
      write_bytes: null,
      read_entries: null,
      write_entries: null,
    };
    for (const key of METRIC_KEYS) {
      point[key] = metricValue(snapshot, selectedFunction, key, exclude);
    }
    return point;
  });
}

// The change from a previous value to a value, as a percentage of the previous one. null when
// either is unknown or the previous one is 0: a change from nothing has no percentage. The tables
// and the chart tooltip both use it, so they always agree.
export function percentChange(before: number | null, value: number | null): number | null {
  return value !== null && before !== null && before !== 0 ? ((value - before) / before) * 100 : null;
}

// One function's measurement in one snapshot, for the drill-down tables.
export interface FunctionRow {
  commit: string;
  // The full commit SHA, for links to the commit's GitHub page.
  commitSha: string;
  generatedAt: string;
  // false when the snapshot does not contain the function exactly once; values are then all null.
  present: boolean;
  // true when the snapshot contains more than one entry with the function's name.
  repeated: boolean;
  values: Record<MetricKey, number | null>;
  // Percent change of each metric since the function's previous measurement; null when there
  // is none, either value is unknown, or the previous value was 0.
  changePct: Record<MetricKey, number | null>;
  // The same change as a number (value minus base); null when either is unknown. Unlike the
  // percentage it exists for a rise from zero.
  change: Record<MetricKey, number | null>;
  // The value the change is measured against; null when there is none.
  base: Record<MetricKey, number | null>;
  // core's pct_of_network_cap; null when the snapshot predates core reading network caps (0).
  pctOfNetworkCap: number | null;
  // Memory in bytes when usable (see usableMemory), and its change like the metrics'.
  memory: number | null;
  memoryChangePct: number | null;
}

function emptyMetrics(): Record<MetricKey, number | null> {
  return { cpu_instructions: null, read_bytes: null, write_bytes: null, read_entries: null, write_entries: null };
}

// What a change is measured against: the previous snapshot that contained the function, its
// first one, or the measurement at a chosen commit (first seven characters).
export type ChangeBase = { kind: 'previous' } | { kind: 'first' } | { kind: 'commit'; commit: string };

export const PREVIOUS_BASE: ChangeBase = { kind: 'previous' };

// The function's row for every snapshot, oldest first. By default changes are taken against the
// last snapshot that contained the function, so a gap in the history does not hide a jump.
export function functionHistory(snapshots: Snapshot[], name: string, base: ChangeBase = PREVIOUS_BASE): FunctionRow[] {
  const rows: FunctionRow[] = snapshots.map(snapshot => {
    const fn = uniqueFunction(snapshot, name);
    const row: FunctionRow = {
      commit: snapshot.commit_sha.substring(0, 7),
      commitSha: snapshot.commit_sha,
      generatedAt: snapshot.generated_at,
      present: fn !== undefined,
      repeated: isRepeated(snapshot, name),
      values: emptyMetrics(),
      changePct: emptyMetrics(),
      change: emptyMetrics(),
      base: emptyMetrics(),
      pctOfNetworkCap: null,
      memory: null,
      memoryChangePct: null,
    };
    if (!fn) return row;
    for (const key of METRIC_KEYS) row.values[key] = valueOf(fn, key);
    row.pctOfNetworkCap = fn.pct_of_network_cap > 0 ? fn.pct_of_network_cap : null;
    row.memory = usableMemory(fn);
    return row;
  });

  const measured = rows.filter(row => row.present);
  const fixed = base.kind === 'first' ? measured[0] : base.kind === 'commit' ? measured.find(row => row.commit === base.commit) : undefined;
  let previous: FunctionRow | undefined;
  for (const row of rows) {
    if (!row.present) continue;
    // The base row itself has nothing to be compared with.
    const against = base.kind === 'previous' ? previous : fixed === row ? undefined : fixed;
    if (against) {
      for (const key of METRIC_KEYS) {
        const value = row.values[key];
        const before = against.values[key];
        row.base[key] = before;
        row.change[key] = value !== null && before !== null ? value - before : null;
        row.changePct[key] = percentChange(before, value);
      }
      row.memoryChangePct = row.memory !== null && against.memory !== null ? ((row.memory - against.memory) / against.memory) * 100 : null;
    }
    previous = row;
  }
  return rows;
}

// One metric at one snapshot for the chart tooltip: its value and its change since the previous
// measurement, by the tables' rule (functionHistory): the last snapshot that measured the
// function, or for the total, the last snapshot with an included function.
export interface SeriesChange {
  value: number | null;
  // The previous measurement; null at the first one. Its value is null when it was incomplete.
  previous: { value: number | null; commit: string; generatedAt: string } | null;
  // Snapshots between the two that did not measure it: the previous value is older than the
  // point before.
  skipped: number;
  change: number | null;
  changePct: number | null;
  // For the total: the functions that moved it most, largest first, at most MAX_CONTRIBUTORS.
  contributors: { name: string; change: number }[];
}

export const MAX_CONTRIBUTORS = 3;

// What one snapshot's point shows in the tooltip.
export interface PointChanges {
  commit: string;
  generatedAt: string;
  metrics: Record<MetricKey, SeriesChange>;
}

function topContributors(before: Snapshot, now: Snapshot, key: MetricKey, exclude?: ReadonlySet<string>): SeriesChange['contributors'] {
  const totals = (snapshot: Snapshot) => {
    const byName = new Map<string, number>();
    for (const fn of snapshot.functions) {
      if (exclude?.has(fn.name)) continue;
      byName.set(fn.name, (byName.get(fn.name) ?? 0) + (valueOf(fn, key) ?? 0));
    }
    return byName;
  };
  const a = totals(before);
  const b = totals(now);
  return [...new Set([...a.keys(), ...b.keys()])]
    .map(name => ({ name, change: (b.get(name) ?? 0) - (a.get(name) ?? 0) }))
    .filter(c => c.change !== 0)
    .sort((x, y) => Math.abs(y.change) - Math.abs(x.change) || x.name.localeCompare(y.name))
    .slice(0, MAX_CONTRIBUTORS);
}

// Every snapshot's tooltip changes for one function, or for 'all' (the total, leaving out
// `exclude` as the total chart does). Pass the whole history, so the first point of a section
// still has its previous measurement. One function's values and changes are functionHistory's own.
export function seriesChanges(snapshots: Snapshot[], scope: string, exclude?: ReadonlySet<string>): PointChanges[] {
  const rows = scope === 'all' ? null : functionHistory(snapshots, scope);
  const measured = (snapshot: Snapshot, i: number) =>
    rows ? rows[i].present : snapshot.functions.some(fn => !exclude?.has(fn.name));
  let last: number | null = null;
  return snapshots.map((snapshot, i) => {
    const metrics = {} as Record<MetricKey, SeriesChange>;
    const before = last === null ? null : snapshots[last];
    for (const key of METRIC_KEYS) {
      const value = rows ? rows[i].values[key] : metricValue(snapshot, 'all', key, exclude);
      const beforeValue = last === null ? null : rows ? rows[last].values[key] : metricValue(snapshots[last], 'all', key, exclude);
      const isMeasured = measured(snapshot, i);
      const known = isMeasured && value !== null && beforeValue !== null;
      metrics[key] = {
        value,
        previous: before && isMeasured ? { value: beforeValue, commit: before.commit_sha, generatedAt: before.generated_at } : null,
        skipped: last === null || !isMeasured ? 0 : i - last - 1,
        change: rows ? rows[i].change[key] : known ? value - beforeValue : null,
        changePct: rows ? rows[i].changePct[key] : known ? percentChange(beforeValue, value) : null,
        contributors: !rows && known && before ? topContributors(before, snapshot, key, exclude) : [],
      };
    }
    if (measured(snapshot, i)) last = i;
    return { commit: snapshot.commit_sha, generatedAt: snapshot.generated_at, metrics };
  });
}

// Percentage growth between two snapshots above which the regression card alerts (matches core's --max-delta-pct default).
const REGRESSION_MAX_DELTA_PCT = 10;

// The limit as a percentage, for text.
export const REGRESSION_LIMIT_PCT = REGRESSION_MAX_DELTA_PCT;

// The key under which withRegressionMarks stores a series' rise in a row.
export function riseKey(series: string): string {
  return `${series}:rise`;
}

// Adds to each row, for every series in keys, the percent rise since the series' previous known
// value, under riseKey(series), where the value is more than the regression limit above it. Every
// other row gets null there. An unknown value is neither compared nor used as the previous value,
// and a rise from 0 has no percentage, so it is not marked (detectRegressions still counts it). Call it on absolute values: after
// toRelativePoints the rows hold changes since the base, not since the previous point.
export function withRegressionMarks(rows: SeriesRow[], keys: readonly string[], limitPct: number = REGRESSION_LIMIT_PCT): SeriesRow[] {
  const marked = rows.map(row => ({ ...row }));
  for (const key of keys) {
    let before: number | null = null;
    for (const row of marked) {
      const value = row[key];
      const rise = typeof value === 'number' && before !== null && before > 0 && ((value - before) / before) * 100 > limitPct
        ? ((value - before) / before) * 100
        : null;
      row[riseKey(key)] = rise;
      if (typeof value === 'number') before = value;
    }
  }
  return marked;
}

export interface RegressionSummary {
  hasRegression: boolean;
  affectedFunctions: number;
  affectedMetrics: MetricKey[];
  // Whether at least two snapshots exist to compare.
  comparable: boolean;
}

function isMetricRegression(before: number | null, now: number | null, limitPct: number = REGRESSION_LIMIT_PCT): boolean {
  if (before === null || now === null) return false;
  if (before > 0) {
    return ((now - before) / before) * 100 > limitPct;
  }
  return before === 0 && now > 0;
}

// Checks all five metrics between the last two snapshots using core's default rule (or the
// reader's limit): a rise above the limit, or any rise from 0. Missing, repeated, or null values
// are unknown and never count as a pass or a regression.
export function detectRegressions(snapshots: Snapshot[], limitPct: number = REGRESSION_LIMIT_PCT): RegressionSummary {
  if (snapshots.length < 2) {
    return { hasRegression: false, affectedFunctions: 0, affectedMetrics: [], comparable: false };
  }
  const [previous, latest] = snapshots.slice(-2);
  let affectedFunctions = 0;
  const affectedMetricSet = new Set<MetricKey>();

  for (const { name } of latest.functions) {
    const nowFn = uniqueFunction(latest, name);
    const beforeFn = uniqueFunction(previous, name);
    if (!nowFn || !beforeFn) continue;

    let fnRegressed = false;
    for (const key of METRIC_KEYS) {
      if (isMetricRegression(valueOf(beforeFn, key), valueOf(nowFn, key), limitPct)) {
        fnRegressed = true;
        affectedMetricSet.add(key);
      }
    }
    if (fnRegressed) affectedFunctions += 1;
  }

  return {
    hasRegression: affectedFunctions > 0,
    affectedFunctions,
    affectedMetrics: METRIC_KEYS.filter(key => affectedMetricSet.has(key)),
    comparable: true,
  };
}

export interface RegressionMetric {
  key: MetricKey;
  before: number;
  after: number;
  // null when the previous value was 0, so no percentage can be computed.
  pctChange: number | null;
}

export interface RegressionOffender {
  name: string;
  // The metrics that regressed for this function, in METRIC_KEYS order.
  metrics: RegressionMetric[];
}

// The functions behind a regression detected between the last two snapshots, using the same
// rule as detectRegressions: each regressed metric, with its before and after values, largest
// percent change first. A function missing from or repeated in either snapshot is not listed.
export function regressionOffenders(snapshots: Snapshot[], limitPct: number = REGRESSION_LIMIT_PCT): RegressionOffender[] {
  if (snapshots.length < 2) return [];
  const [previous, latest] = snapshots.slice(-2);
  const offenders: RegressionOffender[] = [];
  for (const { name } of latest.functions) {
    const now = uniqueFunction(latest, name);
    const before = uniqueFunction(previous, name);
    if (!now || !before) continue;
    const metrics: RegressionMetric[] = [];
    for (const key of METRIC_KEYS) {
      const beforeValue = valueOf(before, key);
      const afterValue = valueOf(now, key);
      if (beforeValue === null || afterValue === null) continue;
      if (!isMetricRegression(beforeValue, afterValue, limitPct)) continue;
      metrics.push({
        key,
        before: beforeValue,
        after: afterValue,
        pctChange: beforeValue === 0 ? null : ((afterValue - beforeValue) / beforeValue) * 100,
      });
    }
    if (metrics.length > 0) offenders.push({ name, metrics });
  }
  const rank = (offender: RegressionOffender) =>
    Math.max(...offender.metrics.map(m => (m.pctChange === null ? Infinity : m.pctChange)));
  return offenders.sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) {
      if (ra === Infinity) return 1;
      if (rb === Infinity) return -1;
      return rb - ra;
    }
    return compareFunctionNames(a.name, b.name);
  });
}

export interface NetworkSummary {
  network: string;
  count: number;
  lastGeneratedAt: string;
}

export function snapshotNetwork(snapshot: Snapshot): string {
  return snapshot.network || 'unknown';
}

// Summarizes distinct networks in a history, preserving order of first appearance,
// with each network's snapshot count and the timestamp of its latest snapshot.
export function summarizeNetworks(snapshots: Snapshot[]): NetworkSummary[] {
  const byNetwork = new Map<string, NetworkSummary>();
  for (const snapshot of snapshots) {
    const network = snapshotNetwork(snapshot);
    const existing = byNetwork.get(network);
    if (existing) {
      existing.count += 1;
      existing.lastGeneratedAt = snapshot.generated_at;
    } else {
      byNetwork.set(network, {
        network,
        count: 1,
        lastGeneratedAt: snapshot.generated_at,
      });
    }
  }
  return Array.from(byNetwork.values());
}

// The measure with the largest rise between the last two snapshots among those detectRegressions
// counts, for the regression card: largest relative rise first, a rise from zero before any
// percentage. Null when nothing rose past the limit.
export interface LargestRegression {
  name: string;
  metric: MetricKey;
  before: number;
  after: number;
  // null when the measure was 0 before.
  pct: number | null;
}

export function largestRegression(snapshots: Snapshot[], limitPct: number = REGRESSION_LIMIT_PCT): LargestRegression | null {
  if (snapshots.length < 2) return null;
  const [previous, latest] = snapshots.slice(-2);
  let worst: LargestRegression | null = null;
  for (const { name } of latest.functions) {
    const nowFn = uniqueFunction(latest, name);
    const beforeFn = uniqueFunction(previous, name);
    if (!nowFn || !beforeFn) continue;
    for (const metric of METRIC_KEYS) {
      const before = valueOf(beforeFn, metric);
      const after = valueOf(nowFn, metric);
      if (before === null || after === null || !isMetricRegression(before, after, limitPct)) continue;
      const pct = before === 0 ? null : ((after - before) / before) * 100;
      if (!worst || (pct ?? Infinity) > (worst.pct ?? Infinity)) worst = { name, metric, before, after, pct };
    }
  }
  return worst;
}

// Every past rise above the regression limit, for the cost jump list (#118).
export interface MetricJump {
  commit: string;
  generatedAt: string;
  functionName: string;
  metric: MetricKey;
  before: number;
  after: number;
  // Percent rise; null for a rise from 0.
  pct: number | null;
  // True when a later measurement returned to the old value or below.
  undone: boolean;
  // The first later measurement that undid the jump, if any.
  undoneCommit: string | null;
  undoneValue: number | null;
}

// Looks through the whole history with functionHistory, so a jump across a gap is found and a
// jump that was later undone is marked. Unknown values are neither compared nor used as a base.
export function metricJumps(snapshots: Snapshot[], limitPct: number = REGRESSION_LIMIT_PCT): MetricJump[] {
  const names: string[] = [];
  for (const snapshot of snapshots) {
    for (const fn of snapshot.functions) {
      if (!names.includes(fn.name)) names.push(fn.name);
    }
  }
  const jumps: MetricJump[] = [];
  for (const name of names) {
    const measured = functionHistory(snapshots, name).filter(row => row.present);
    measured.forEach((row, i) => {
      for (const metric of METRIC_KEYS) {
        const before = row.base[metric];
        const after = row.values[metric];
        if (before === null || after === null) continue;
        const pct = before === 0 ? null : ((after - before) / before) * 100;
        const rose = before === 0 ? after > 0 : (pct as number) > limitPct;
        if (!rose) continue;
        let undone: FunctionRow | undefined;
        for (const later of measured.slice(i + 1)) {
          const value = later.values[metric];
          if (value !== null && value <= before) {
            undone = later;
            break;
          }
        }
        jumps.push({
          commit: row.commit,
          generatedAt: row.generatedAt,
          functionName: name,
          metric,
          before,
          after,
          pct,
          undone: undone !== undefined,
          undoneCommit: undone ? undone.commit : null,
          undoneValue: undone ? undone.values[metric] : null,
        });
      }
    });
  }
  return jumps;
}

export type JumpSort = 'date' | 'size';

// Copies the jumps in the chosen order: newest first by date, or largest percentage first
// (a rise from 0 counts as the largest), newest first to break ties.
export function sortJumps(jumps: readonly MetricJump[], by: JumpSort): MetricJump[] {
  const time = (jump: MetricJump) => {
    const parsed = Date.parse(jump.generatedAt);
    return Number.isNaN(parsed) ? 0 : parsed;
  };
  return [...jumps].sort((a, b) => {
    if (by === 'size') {
      const ap = a.pct ?? Infinity;
      const bp = b.pct ?? Infinity;
      if (ap !== bp) return bp - ap;
    }
    return time(b) - time(a)
      || a.functionName.localeCompare(b.functionName)
      || a.metric.localeCompare(b.metric)
      || a.commit.localeCompare(b.commit);
  });
}

// One row per function in the history: its latest measurement, and whether the latest
// snapshot still contains it. Functions in the latest snapshot come first, in its order.
// One cell of the heat map: a function in one snapshot.
// absent: the snapshot does not contain the function. unknown: it does, but the value is not
// known (the name is repeated, or core did not record it). first: the value is known but there is
// no earlier known, non-zero value to compare it with. change: changePct is known (0 is no change).
export type HeatCellKind = 'absent' | 'unknown' | 'first' | 'change';

export interface HeatCell {
  kind: HeatCellKind;
  value: number | null;
  changePct: number | null;
}

export interface HeatRow {
  name: string;
  cells: HeatCell[];
}

// One row per function, one cell per snapshot, for one metric. Changes come from functionHistory,
// so each is measured from the function's previous measurement, across snapshots without it.
export function heatMapRows(snapshots: Snapshot[], names: string[], key: MetricKey): HeatRow[] {
  return names.map(name => ({
    name,
    cells: functionHistory(snapshots, name).map((row): HeatCell => {
      const value = row.values[key];
      const changePct = row.changePct[key];
      if (!row.present && !row.repeated) return { kind: 'absent', value: null, changePct: null };
      if (value === null) return { kind: 'unknown', value: null, changePct: null };
      if (changePct === null) return { kind: 'first', value, changePct: null };
      return { kind: 'change', value, changePct };
    }),
  }));
}

// How many of a function's measurements the Functions table's trend line shows.
export const TREND_WINDOW = 20;

// How stable a function's cost is (issue #198). Cost is one metric, CPU instructions by default.
//
// Method, kept simple so it is easy to check by hand:
// - Use only measurements from the same network as the function's latest measured value, so
//   values from different networks are never mixed.
// - Take the last STABILITY_WINDOW + 2 measurements with a known value (at most 21 changes).
// - A change is a step between consecutive measurements whose values differ. Its size is the
//   absolute percentage change against the previous value, when that value is above 0. A change
//   from 0 has no percentage but still counts as a change.
// - "Usual" size is the median of those percentages; the largest is also reported.
// - The latest change is compared with the up to STABILITY_WINDOW changes before it.
// - Fewer than MIN_STABILITY_MEASUREMENTS measurements gives enough: false.
// It says nothing about the cause: the code and the network can both move the value.
export const STABILITY_WINDOW = 20;
export const MIN_STABILITY_MEASUREMENTS = 3;

export interface StabilityChange {
  // Signed percent change against the previous value; null when the previous value is 0.
  pct: number | null;
  absPct: number | null;
  changed: boolean;
}

export interface FunctionStability {
  metric: MetricKey;
  // Measurements with a known value, from the same network as the latest one.
  measurements: number;
  // Changes between consecutive measurements; 0 with fewer than 2 measurements.
  changes: number;
  // Changes whose value differs from the previous one.
  changedCount: number;
  // Median and largest absolute percent change over changes with a percentage; null when none.
  usualAbsPct: number | null;
  largestAbsPct: number | null;
  // The latest change and how it compares with earlier changes; null with fewer than 2 measurements.
  latest: (StabilityChange & {
    // Earlier changes with a percentage, and how many are smaller than the latest one.
    compared: number;
    smaller: number;
    // True when the latest change has a percentage and is larger than every earlier measured change.
    largerThanAll: boolean;
  }) | null;
  enough: boolean;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function functionStability(snapshots: Snapshot[], name: string, metric: MetricKey = 'cpu_instructions'): FunctionStability {
  const points: { network: string; value: number }[] = [];
  for (const snapshot of snapshots) {
    const fn = uniqueFunction(snapshot, name);
    if (!fn) continue;
    const value = valueOf(fn, metric);
    if (value === null) continue;
    points.push({ network: snapshotNetwork(snapshot), value });
  }
  const latestNetwork = points.length > 0 ? points[points.length - 1].network : null;
  const sameNetwork = latestNetwork === null ? [] : points.filter(point => point.network === latestNetwork);
  const window = sameNetwork.slice(-(STABILITY_WINDOW + 2));
  const changes: StabilityChange[] = [];
  for (let i = 1; i < window.length; i++) {
    const before = window[i - 1].value;
    const after = window[i].value;
    const pct = before > 0 ? ((after - before) / before) * 100 : null;
    changes.push({ pct, absPct: pct === null ? null : Math.abs(pct), changed: after !== before });
  }
  const latestChange = changes.length > 0 ? changes[changes.length - 1] : null;
  const earlierWithPct = changes.slice(0, -1).flatMap(change => (change.absPct === null ? [] : [change.absPct]));
  const measured = changes.flatMap(change => (change.absPct === null ? [] : [change.absPct]));
  const latestAbs = latestChange?.absPct ?? null;
  const smaller = latestAbs === null ? 0 : earlierWithPct.filter(value => value < latestAbs).length;
  return {
    metric,
    measurements: window.length,
    changes: changes.length,
    changedCount: changes.filter(change => change.changed).length,
    usualAbsPct: median(measured),
    largestAbsPct: measured.length > 0 ? Math.max(...measured) : null,
    latest: latestChange === null ? null : {
      ...latestChange,
      compared: earlierWithPct.length,
      smaller,
      largerThanAll: latestAbs !== null && earlierWithPct.length > 0 && smaller === earlierWithPct.length,
    },
    enough: window.length >= MIN_STABILITY_MEASUREMENTS,
  };
}

export interface FunctionSummary {
  name: string;
  latest: FunctionRow;
  inLatestSnapshot: boolean;
  // The function's last TREND_WINDOW measurements (snapshots that contain it), oldest first. A
  // snapshot that repeats its name has unknown values there, so the trend line shows a gap.
  recent: FunctionRow[];
  // How stable its CPU instructions are over the last measurements (see functionStability).
  stability: FunctionStability;
}

export function functionSummaries(snapshots: Snapshot[], base: ChangeBase = PREVIOUS_BASE): FunctionSummary[] {
  if (snapshots.length === 0) return [];
  const names: string[] = [];
  for (const snapshot of [...snapshots].reverse()) {
    for (const fn of snapshot.functions) {
      if (!names.includes(fn.name)) names.push(fn.name);
    }
  }
  const latestNames = new Set(snapshots[snapshots.length - 1].functions.map(f => f.name));
  return names.map(name => {
    // A function whose name was repeated in every snapshot that has it shows its latest repeated row.
    const rows = functionHistory(snapshots, name, base).filter(r => r.present || r.repeated);
    const measured = rows.filter(r => r.present);
    const latest = measured.length > 0 ? measured[measured.length - 1] : rows[rows.length - 1];
    return { name, latest, inLatestSnapshot: latestNames.has(name), recent: rows.slice(-TREND_WINDOW), stability: functionStability(snapshots, name) };
  });
}

export interface NetworkCapEntry {
  name: string;
  pct: number;
  // Percentage points left before 100%; never below zero.
  room: number;
}

export interface NetworkCapRanking {
  ranked: NetworkCapEntry[];
  // Functions whose latest measurement has no recorded share (null in old snapshots).
  unrecorded: string[];
}

// Orders functions by their latest recorded share of the network cap, highest first.
// Missing shares stay apart and are never treated as 0%.
export function networkCapRanking(summaries: FunctionSummary[]): NetworkCapRanking {
  const ranked: NetworkCapEntry[] = [];
  const unrecorded: string[] = [];
  for (const summary of summaries) {
    const pct = summary.latest.present ? summary.latest.pctOfNetworkCap : null;
    if (pct === null) {
      unrecorded.push(summary.name);
      continue;
    }
    ranked.push({ name: summary.name, pct, room: Math.max(0, 100 - pct) });
  }
  ranked.sort((a, b) => b.pct - a.pct || compareFunctionNames(a.name, b.name));
  unrecorded.sort(compareFunctionNames);
  return { ranked, unrecorded };
}

export type MoverPeriod = 'last' | 'last10' | 'all';

export interface FunctionMover {
  name: string;
  before: number;
  after: number;
  delta: number;
  pctChange: number | null;
}

export interface TopMoversResult {
  rises: FunctionMover[];
  falls: FunctionMover[];
  excludedCount: number;
}

/**
 * Computes the largest rises and falls for a metric over the chosen period.
 * Functions without a comparable earlier value (or missing from the latest snapshot)
 * are excluded and counted in `excludedCount`.
 */
export function topMovers(
  snapshots: Snapshot[],
  metric: MetricKey,
  period: MoverPeriod,
  limit = 5
): TopMoversResult {
  const allNames = new Set<string>();
  for (const s of snapshots) {
    for (const f of s.functions) allNames.add(f.name);
  }
  if (snapshots.length < 2) {
    return { rises: [], falls: [], excludedCount: allNames.size };
  }

  const window = period === 'last' ? snapshots.slice(-2) : period === 'last10' ? snapshots.slice(-10) : snapshots;
  const latest = window[window.length - 1];
  const earlier = window.slice(0, -1);

  const comparables: FunctionMover[] = [];
  let excludedCount = 0;

  for (const name of allNames) {
    const afterFn = uniqueFunction(latest, name);
    const after = afterFn ? valueOf(afterFn, metric) : null;
    if (after === null) {
      excludedCount++;
      continue;
    }

    let before: number | null = null;
    for (const s of earlier) {
      const fn = uniqueFunction(s, name);
      const val = fn ? valueOf(fn, metric) : null;
      if (val !== null) {
        before = val;
        break;
      }
    }

    if (before === null) {
      excludedCount++;
      continue;
    }

    const delta = after - before;
    const pctChange = before !== 0 ? (delta / before) * 100 : null;
    comparables.push({ name, before, after, delta, pctChange });
  }

  const rises = comparables
    .filter(m => m.delta > 0)
    .sort((a, b) => b.delta - a.delta || a.name.localeCompare(b.name))
    .slice(0, limit);

  const falls = comparables
    .filter(m => m.delta < 0)
    .sort((a, b) => a.delta - b.delta || a.name.localeCompare(b.name))
    .slice(0, limit);

  return { rises, falls, excludedCount };
}

export interface PossibleRename {
  from: string;
  to: string;
  fixtureId: string;
}

export interface FunctionChangeEvent {
  commit: string;
  generatedAt: string;
  added: string[];
  removed: string[];
  renames: PossibleRename[];
}

function uniqueNamesWithFixture(snapshot: Snapshot): Map<string, string> {
  const map = new Map<string, string>();
  for (const fn of snapshot.functions) {
    if (!map.has(fn.name)) map.set(fn.name, fn.fixture_id);
  }
  return map;
}

function groupByFixture(names: string[], fixtureOf: Map<string, string>): Map<string, string[]> {
  const grouped = new Map<string, string[]>();
  for (const name of names) {
    const fixtureId = fixtureOf.get(name) ?? '';
    if (!fixtureId) continue;
    const list = grouped.get(fixtureId) ?? [];
    list.push(name);
    grouped.set(fixtureId, list);
  }
  return grouped;
}

/**
 * Lists each commit (after the first snapshot) where the set of functions changed,
 * including possible renames when one removed and one added function share a fixture_id.
 */
export function functionChanges(snapshots: Snapshot[]): FunctionChangeEvent[] {
  if (snapshots.length < 2) return [];

  const events: FunctionChangeEvent[] = [];
  for (let i = 1; i < snapshots.length; i++) {
    const prev = snapshots[i - 1];
    const curr = snapshots[i];
    const prevMap = uniqueNamesWithFixture(prev);
    const currMap = uniqueNamesWithFixture(curr);

    const added = Array.from(currMap.keys()).filter(name => !prevMap.has(name));
    const removed = Array.from(prevMap.keys()).filter(name => !currMap.has(name));

    if (added.length === 0 && removed.length === 0) continue;

    const removedByFixture = groupByFixture(removed, prevMap);
    const addedByFixture = groupByFixture(added, currMap);
    const renames: PossibleRename[] = [];

    for (const [fixtureId, removedNames] of removedByFixture) {
      const addedNames = addedByFixture.get(fixtureId);
      if (removedNames.length === 1 && addedNames && addedNames.length === 1) {
        renames.push({ from: removedNames[0], to: addedNames[0], fixtureId });
      }
    }

    events.push({
      commit: curr.commit_sha.substring(0, 7),
      generatedAt: curr.generated_at,
      added,
      removed,
      renames,
    });
  }

  return events;
}

// Separators a project may use between a contract name and a function name. A snapshot
// has no contract field, so grouping by the text before the first separator is only an
// inference from the name and must stay a display choice.
export type FunctionGroupSeparator = '_' | '.' | '/' | '::';

export interface LargestFunctionChange {
  functionName: string;
  metric: MetricKey;
  changePct: number;
}

export interface FunctionGroup {
  name: string;
  summaries: FunctionSummary[];
  // The largest known percentage change in the group, by absolute value; null when no
  // function in the group has a known change. Unknown changes never count as 0.
  largestChange: LargestFunctionChange | null;
}

export interface GroupedFunctionSummaries {
  groups: FunctionGroup[];
  ungrouped: FunctionSummary[];
}

export function groupFunctionSummaries(
  summaries: FunctionSummary[],
  separator: FunctionGroupSeparator,
): GroupedFunctionSummaries {
  const byGroup = new Map<string, FunctionSummary[]>();
  const ungrouped: FunctionSummary[] = [];

  for (const summary of summaries) {
    const index = summary.name.indexOf(separator);
    if (index <= 0 || index + separator.length >= summary.name.length) {
      ungrouped.push(summary);
      continue;
    }
    const groupName = summary.name.slice(0, index);
    const group = byGroup.get(groupName);
    if (group) group.push(summary);
    else byGroup.set(groupName, [summary]);
  }

  const byFunctionName = (a: FunctionSummary, b: FunctionSummary) => compareFunctionNames(a.name, b.name);
  const groups = [...byGroup.entries()]
    .sort(([a], [b]) => compareFunctionNames(a, b))
    .map(([name, groupSummaries]) => {
      const sorted = [...groupSummaries].sort(byFunctionName);
      let largestChange: LargestFunctionChange | null = null;
      for (const summary of sorted) {
        for (const metric of METRIC_KEYS) {
          const changePct = summary.latest.changePct[metric];
          if (changePct === null) continue;
          if (!largestChange || Math.abs(changePct) > Math.abs(largestChange.changePct)) {
            largestChange = { functionName: summary.name, metric, changePct };
          }
        }
      }
      return { name, summaries: sorted, largestChange };
    });

  return { groups, ungrouped: [...ungrouped].sort(byFunctionName) };
}

// Chart rows keyed by series: `commit` is the x-axis label, every other key one series.
export type SeriesRow = { commit: string; [series: string]: string | number | null };

// The most functions one comparison draws; more lines than this stop being readable.
export const MAX_COMPARED = 5;

// Series keys carry a prefix so a function called `commit` cannot overwrite the x-axis label.
export function functionKey(name: string): string {
  return `fn:${name}`;
}

// One row per snapshot with the metric for each named function, as metricValue gives it for that
// function alone, so a gap in one function's history stays a gap.
export function comparisonRows(snapshots: Snapshot[], names: string[], key: MetricKey): SeriesRow[] {
  return snapshots.map(snapshot => {
    const row: SeriesRow = { commit: snapshot.commit_sha.substring(0, 7), generatedAt: snapshot.generated_at };
    for (const name of names) row[functionKey(name)] = metricValue(snapshot, name, key);
    return row;
  });
}

// The largest functions a stack names on its own; the rest are grouped as 'other'.
export const STACK_NAMED = 5;
export const OTHER_KEY = 'other';

export interface StackPart {
  key: string;
  label: string;
  // The functions the part adds up: one, or several for 'other'.
  members: string[];
}

export interface StackedSeries {
  parts: StackPart[];
  rows: SeriesRow[];
  // The functions that are grouped as 'other' unless the group is opened; empty when none are.
  grouped: string[];
}

// Each function's part of metricValue(snapshot, 'all', key). A snapshot whose total is unknown is a
// gap for every part, so the stack never shows a partial total; a function absent from a snapshot
// has no part there. Parts are ordered by their sum over the history, largest first, so the order is
// the same at every commit. Grouping one function alone as 'other' would hide it for nothing.
export function stackedSeries(snapshots: Snapshot[], key: MetricKey, openOther: boolean): StackedSeries {
  const sums = new Map<string, number>();
  const known = snapshots.map(snapshot => metricValue(snapshot, 'all', key) !== null);
  snapshots.forEach((snapshot, i) => {
    if (!known[i]) return;
    // A known total means every value in the snapshot is a number.
    for (const fn of snapshot.functions) sums.set(fn.name, (sums.get(fn.name) ?? 0) + (valueOf(fn, key) ?? 0));
  });
  const ranked = [...sums.keys()].sort((a, b) => (sums.get(b) ?? 0) - (sums.get(a) ?? 0) || a.localeCompare(b));
  const grouped = ranked.length > STACK_NAMED + 1 ? ranked.slice(STACK_NAMED) : [];
  const named = openOther || grouped.length === 0 ? ranked : ranked.slice(0, STACK_NAMED);

  const parts: StackPart[] = named.map(name => ({ key: functionKey(name), label: name, members: [name] }));
  if (!openOther && grouped.length > 0) parts.push({ key: OTHER_KEY, label: `other (${grouped.length})`, members: grouped });

  const rows = snapshots.map((snapshot, i) => {
    const row: SeriesRow = { commit: snapshot.commit_sha.substring(0, 7), generatedAt: snapshot.generated_at };
    for (const part of parts) {
      // Repeated names are each in the total, so their part adds every entry with the name.
      const entries = known[i] ? snapshot.functions.filter(fn => part.members.includes(fn.name)) : [];
      row[part.key] = entries.length > 0 ? entries.reduce((total, fn) => total + (valueOf(fn, key) ?? 0), 0) : null;
    }
    return row;
  });
  return { parts, rows, grouped };
}

// Where a series' percentage change is measured from in the relative view.
export type RelativeBase =
  // The first known, non-zero value. shifted: it is not in the first point given.
  | { status: 'ok'; commit: string; shifted: boolean }
  // Known values, but every one is 0, so a change cannot be expressed as a percentage.
  | { status: 'zero' }
  // No known value at all.
  | { status: 'unreported' };

// Each series in keys as percent change since its first known, non-zero value in points. Points
// before that value, and unknown values, stay null: an unknown value never becomes 0%.
export function toRelativePoints(points: SeriesRow[], keys: readonly string[]): { points: SeriesRow[]; bases: Record<string, RelativeBase> } {
  const relative = points.map(point => ({ ...point }));
  const bases: Record<string, RelativeBase> = {};
  for (const key of keys) {
    const index = points.findIndex(point => typeof point[key] === 'number' && point[key] !== 0);
    if (index === -1) {
      bases[key] = { status: points.some(point => typeof point[key] === 'number') ? 'zero' : 'unreported' };
      relative.forEach(point => { point[key] = null; });
      continue;
    }
    const base = points[index][key] as number;
    bases[key] = { status: 'ok', commit: points[index].commit, shifted: index > 0 };
    relative.forEach((point, i) => {
      const value = points[i][key];
      point[key] = i < index || typeof value !== 'number' ? null : ((value - base) / base) * 100;
    });
  }
  return { points: relative, bases };
}

// Everything recorded for one snapshot, for the details panel: its metadata and each function's
// row, with changes against the function's previous measurement as in functionHistory.
export interface SnapshotDetail {
  commit: string;
  generatedAt: string;
  network: string;
  schemaVersion: string;
  functions: { name: string; row: FunctionRow }[];
}

export function snapshotDetail(snapshots: Snapshot[], index: number): SnapshotDetail | null {
  const snapshot = snapshots[index];
  if (!snapshot) return null;
  const names = [...new Set(snapshot.functions.map(f => f.name))];
  return {
    commit: snapshot.commit_sha,
    generatedAt: snapshot.generated_at,
    network: snapshot.network,
    schemaVersion: snapshot.schema_version,
    functions: names.map(name => ({ name, row: functionHistory(snapshots, name)[index] })),
  };
}
