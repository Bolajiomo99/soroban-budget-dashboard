import type { SeriesChange } from './metrics';
import { formatDelta } from './changeFormat';
import { formatChange } from './numbers';
import { formatFull, parseTime } from './timeAxis';

// What the chart tooltip shows for one row of data (#125): its full commit, its time and each
// series' change since the previous measurement, keyed by series key.
export interface TooltipChanges {
  commit: string;
  generatedAt: string;
  series: Record<string, SeriesChange>;
}

// When a snapshot was measured, read as the time axis reads it: '', a word or a stray number is
// no time, so the tooltip never shows "Invalid Date" or a made-up year.
export function timeText(generatedAt: unknown): string {
  const time = parseTime(generatedAt);
  return time === null ? 'time not recorded' : formatFull(time);
}

// The first line of a tooltip on a commit axis: the commit and when its snapshot was measured.
export function pointLabel(commit: string, generatedAt: unknown): string {
  return `${commit || 'commit not recorded'} · ${timeText(generatedAt)}`;
}

// A series' change in the tooltip: the absolute change and the percentage since the previous
// measurement, a note when the previous value is older than the point before, and for the total
// the functions that moved it most.
export function changeText(c: SeriesChange, sum: boolean): string {
  if (c.value === null) return '';
  if (c.previous === null) return 'first measurement';
  const since = `since ${c.previous.commit.substring(0, 7) || 'a commit not recorded'}`;
  let text: string;
  if (c.change === null) text = `change unknown ${since}: the previous value is not recorded`;
  else if (c.changePct === null) text = `${formatDelta(c.change)} ${since}, no percentage from 0`;
  else text = `${formatDelta(c.change)} (${formatChange(c.changePct) ?? ''}) ${since}`;
  if (c.skipped > 0) text += `; ${c.skipped} ${c.skipped === 1 ? 'snapshot' : 'snapshots'} in between did not measure it`;
  if (sum && c.contributors.length > 0) text += `; most from ${c.contributors.map(f => `${f.name} ${formatDelta(f.change)}`).join(', ')}`;
  return text;
}
