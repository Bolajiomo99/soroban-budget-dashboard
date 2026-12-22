import { describe, expect, it } from 'vitest';
import { lonePoints } from './chartDensity';
import type { SeriesRow } from './metrics';

const rows = (values: (number | null)[]): SeriesRow[] => values.map((value, i) => ({ commit: `c${i}`, generatedAt: '', cpu: value }));

describe('lonePoints', () => {
  it.each([
    { name: 'none in an unbroken line', values: [1, 2, 3, 4], want: [] },
    { name: 'a value with a gap on both sides', values: [1, 2, null, 5, null, 7, 8], want: [3] },
    { name: 'a first value followed by a gap', values: [4, null, 6, 7], want: [0] },
    { name: 'a last value after a gap', values: [4, 5, null, 7], want: [3] },
    { name: 'the only known value', values: [null, null, 9, null], want: [2] },
    { name: 'a single row', values: [3], want: [0] },
    { name: 'none when two known values meet', values: [null, 2, 3, null], want: [] },
    { name: 'a real zero, which is a value', values: [null, 0, null], want: [1] },
    { name: 'none in an empty series', values: [], want: [] },
  ])('finds $name', ({ values, want }) => {
    expect([...lonePoints(rows(values), 'cpu')]).toEqual(want);
  });

  it('reads one series and ignores the time and other keys', () => {
    const data: SeriesRow[] = [
      { commit: 'a', generatedAt: '2026-10-01T00:00:00Z', cpu: 1, bytes: null },
      { commit: 'b', generatedAt: '', cpu: null, bytes: 5 },
      { commit: 'c', generatedAt: '2026-10-03T00:00:00Z', cpu: 2, bytes: null },
    ];
    expect([...lonePoints(data, 'cpu')]).toEqual([0, 2]);
    expect([...lonePoints(data, 'bytes')]).toEqual([1]);
    expect([...lonePoints(data, 'generatedAt')]).toEqual([]);
  });
});
