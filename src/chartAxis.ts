// How the charts fit a dense history into a narrow box (#60). The Action keeps up to 200
// snapshots, and on a 320 px phone the plot is about 150 px wide, so the commit labels are
// thinned out and the dots can merge into a band. Nothing here filters data: every snapshot is
// still one point, in order.
import { formatCommit } from './tableExport';

// Commit labels along the horizontal axis. The first and the last commit are always labelled
// (Recharts moves them inward rather than cut them at the edge), and a label between them is
// drawn only where it keeps this gap, in pixels, to its neighbours, so labels never overlap.
// They stay horizontal: turned, seven characters would take more of the 300 px chart's height
// than they save in width.
export const COMMIT_AXIS = { interval: 'preserveStartEnd', minTickGap: 8 } as const;

// A snapshot without a commit is labelled as the tables write it, not with an empty tick.
export function commitTick(commit: string): string {
  return formatCommit(commit);
}

// Below this chart width the turned unit label on the left is left out: it takes about 30 px
// from a plot that has 150, and the unit is in the chart's heading anyway.
export const NARROW_CHART_PX = 480;

export function isNarrowChart(width: number | null): boolean {
  return width !== null && width < NARROW_CHART_PX;
}

// Room around the plot. The unit label sits in the left margin, so a narrow chart has none.
export function chartMargin(narrow: boolean): { top: number; right: number; left: number; bottom: number } {
  return narrow ? { top: 10, right: 12, left: 0, bottom: 10 } : { top: 10, right: 30, left: 20, bottom: 10 };
}

// Each snapshot gets a dot only while the dots are at least this far apart. Closer, 8 px dots
// merge into a band that hides the line. The line keeps a step per snapshot, the snapshot under
// the pointer still gets its dot, and regression markers are always drawn.
export const MIN_DOT_SPACING_PX = 10;

// `width` is the chart's width in pixels, or null before it has been measured.
export function showsDots(width: number | null, points: number): boolean {
  if (width === null || points <= 1) return true;
  return width / points >= MIN_DOT_SPACING_PX;
}
