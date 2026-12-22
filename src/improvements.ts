import type { Snapshot } from './api';
import { compareFunctionNames, functionHistory, METRIC_KEYS, uniqueFunction } from './metrics';
import type { FunctionRow, MetricKey } from './metrics';
import { IMPROVEMENT_LIMIT_PCT, STEADY_FALL_TOTAL_PCT, STEADY_FALLS } from './trends';

// Falls in cost (#121). A fall is only a number: it can also mean that the function does less than
// before, so nothing here decides that a fall is good. A function that is missing from a snapshot,
// or listed twice in it, has no value there and never counts as a fall.

// The lowest value measured before a fall, when the cost had risen clearly above it in between.
export interface EarlierLow {
  value: number;
  commit: string;
}

export interface Fall {
  name: string;
  metric: MetricKey;
  commit: string;
  generatedAt: string;
  before: number;
  after: number;
  // Percent change, always negative.
  pct: number;
  // Set when the fall only undoes an earlier rise, wholly or in part: the function was already
  // about this cheap before. Null for a fall to a new low.
  returnTo: EarlierLow | null;
}

// A fall in the history, with the first later commit at which the cost was back at its old value.
export interface PastFall extends Fall {
  undoneCommit: string | null;
  undone: boolean;
}

// A metric that fell in each of the last STEADY_FALLS measurements.
export interface SteadyFall {
  name: string;
  metric: MetricKey;
  // The STEADY_FALLS + 1 values, oldest first, and the commits they came from.
  values: number[];
  commits: string[];
  // Percent change over the window, always negative.
  totalPct: number;
  returnTo: EarlierLow | null;
}

const pctOf = (before: number, after: number) => ((after - before) / before) * 100;

export function isImprovement(before: number | null, after: number | null): boolean {
  if (before === null || after === null || before <= 0) return false;
  return -pctOf(before, after) > IMPROVEMENT_LIMIT_PCT;
}

// Whether a fall from `before` to `after` only undoes a rise. `earlier` holds the measurements before
// the fall. It does when the cost had risen by more than the limit above its lowest earlier value,
// and the new value is not more than the limit below that value.
function earlierLow(earlier: FunctionRow[], metric: MetricKey, before: number, after: number): EarlierLow | null {
  let low: EarlierLow | null = null;
  for (const row of earlier) {
    const value = row.values[metric];
    // The last commit with the lowest value: the one just before the rise.
    if (value !== null && (low === null || value <= low.value)) low = { value, commit: row.commit };
  }
  if (low === null) return null;
  const rose = low.value === 0 ? before > 0 : pctOf(low.value, before) > IMPROVEMENT_LIMIT_PCT;
  return rose && !isImprovement(low.value, after) ? low : null;
}

// Every fall above the limit in the history, by function, oldest first. As everywhere else, a value
// is compared with the function's previous measurement, and an unknown value is never compared.
export function pastFalls(snapshots: Snapshot[]): PastFall[] {
  const names = [...new Set(snapshots.flatMap(s => s.functions.map(f => f.name)))];
  const falls: PastFall[] = [];
  for (const name of names) {
    const measured = functionHistory(snapshots, name).filter(row => row.present);
    measured.forEach((row, i) => {
      for (const metric of METRIC_KEYS) {
        const before = row.base[metric];
        const after = row.values[metric];
        if (before === null || after === null || !isImprovement(before, after)) continue;
        const undone = measured.slice(i + 1).find(later => (later.values[metric] ?? -1) >= before);
        falls.push({
          name, metric, before, after,
          commit: row.commit,
          generatedAt: row.generatedAt,
          pct: pctOf(before, after),
          returnTo: earlierLow(measured.slice(0, i), metric, before, after),
          undone: undone !== undefined,
          undoneCommit: undone?.commit ?? null,
        });
      }
    });
  }
  return falls;
}

const bySize = (a: Fall, b: Fall) => a.pct - b.pct || compareFunctionNames(a.name, b.name);

// Falls to a new low that lasted first, then those undone later, then returns to normal; the largest
// first in each group.
export function bestFalls(snapshots: Snapshot[]): PastFall[] {
  const group = (fall: PastFall) => (fall.returnTo ? 2 : fall.undone ? 1 : 0);
  return pastFalls(snapshots).sort((a, b) => group(a) - group(b) || bySize(a, b));
}

// The falls between the last two snapshots, for the card with the regression state: new lows first,
// then returns to normal. Like the regression, only functions measured in both snapshots count.
export function latestFalls(snapshots: Snapshot[]): Fall[] {
  if (snapshots.length < 2) return [];
  const [previous, latest] = snapshots.slice(-2);
  const falls: Fall[] = [];
  for (const { name } of latest.functions) {
    if (!uniqueFunction(latest, name) || !uniqueFunction(previous, name)) continue;
    const measured = functionHistory(snapshots, name).filter(row => row.present);
    const row = measured[measured.length - 1];
    for (const metric of METRIC_KEYS) {
      const before = row.base[metric];
      const after = row.values[metric];
      if (before === null || after === null || !isImprovement(before, after)) continue;
      falls.push({
        name, metric, before, after,
        commit: row.commit,
        generatedAt: row.generatedAt,
        pct: pctOf(before, after),
        returnTo: earlierLow(measured.slice(0, -1), metric, before, after),
      });
    }
  }
  return falls.sort((a, b) => Number(a.returnTo !== null) - Number(b.returnTo !== null) || bySize(a, b));
}

// Steady falls of the functions in the latest snapshot, shown with the trend alerts but apart from
// the warnings. The rule mirrors the creep rule in trends.ts.
export function steadyFalls(snapshots: Snapshot[]): SteadyFall[] {
  if (snapshots.length === 0) return [];
  const found: SteadyFall[] = [];
  for (const name of new Set(snapshots[snapshots.length - 1].functions.map(f => f.name))) {
    const measured = functionHistory(snapshots, name).filter(row => row.present);
    const window = measured.slice(-(STEADY_FALLS + 1));
    if (window.length < STEADY_FALLS + 1) continue;
    for (const metric of METRIC_KEYS) {
      const known = window.map(row => row.values[metric]);
      if (known.some(v => v === null)) continue;
      const values = known as number[];
      if (!values.every((v, i) => i === 0 || v < values[i - 1])) continue;
      const first = values[0];
      const last = values[values.length - 1];
      const totalPct = pctOf(first, last);
      if (-totalPct < STEADY_FALL_TOTAL_PCT) continue;
      found.push({
        name, metric, values, totalPct,
        commits: window.map(row => row.commit),
        returnTo: earlierLow(measured.slice(0, -STEADY_FALLS), metric, first, last),
      });
    }
  }
  return found;
}
