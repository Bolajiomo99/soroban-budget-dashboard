import type { SeriesRow } from './metrics';

// Above this many points on one chart, a dot for each snapshot costs more than it shows (#62):
// the dots touch at 1280 px and run together at 320 px, and with five lines they are most of the
// chart's elements, drawn again on every frame of the line animation. The line, the pointer's dot
// and the tooltip still give every value.
export const DENSE_POINTS = 60;

// The rows where a series has a known value and no known value on either side. A line cannot be
// drawn through such a point, so without a dot it would not show at all; a dense chart keeps a dot
// there, so no measurement disappears and a gap still looks like a gap.
export function lonePoints(rows: readonly SeriesRow[], key: string): Set<number> {
  const known = (i: number) => typeof rows[i]?.[key] === 'number';
  const lone = new Set<number>();
  rows.forEach((_, i) => {
    if (known(i) && !known(i - 1) && !known(i + 1)) lone.add(i);
  });
  return lone;
}
