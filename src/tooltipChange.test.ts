import { describe, expect, it } from 'vitest';
import type { Snapshot, SnapshotFunction } from './api';
import { functionHistory, METRIC_KEYS, percentChange, seriesChanges } from './metrics';
import { changeText, pointLabel, timeText } from './tooltipChange';
import { formatFull } from './timeAxis';

function fn(name: string, cpu: number | null): SnapshotFunction {
  return { name, fixture_id: `${name}_fixture`, cpu_instructions: cpu as number, memory_bytes: null, read_bytes: 40, write_bytes: 20, read_entries: 3, write_entries: 1, pct_of_network_cap: 0 };
}

function at(commit: string, functions: SnapshotFunction[]): Snapshot {
  return { schema_version: '2.0', network: 'testnet', generated_at: '2026-12-01T00:00:00Z', commit_sha: commit, functions };
}

describe('timeText', () => {
  it('writes a valid generated_at as the axis does', () => {
    expect(timeText('2026-10-27T12:00:00Z')).toBe(formatFull(Date.parse('2026-10-27T12:00:00Z')));
  });

  // Date.parse would read '5' as a day in 2001 and '2026' as 1 January: neither is a recorded time.
  it.each(['', 'dynamic', '5', '2026', 'not a date', undefined, null, 1793102400000])('says %j was not recorded, never "Invalid Date"', value => {
    expect(timeText(value)).toBe('time not recorded');
  });
});

describe('pointLabel', () => {
  it('gives the commit and when its snapshot was measured', () => {
    expect(pointLabel('abc1234', '2026-10-27T12:00:00Z')).toBe(`abc1234 · ${formatFull(Date.parse('2026-10-27T12:00:00Z'))}`);
  });

  it('says what is missing instead of leaving it blank', () => {
    expect(pointLabel('abc1234', '')).toBe('abc1234 · time not recorded');
    expect(pointLabel('', '2026-10-27T12:00:00Z')).toBe(`commit not recorded · ${formatFull(Date.parse('2026-10-27T12:00:00Z'))}`);
    expect(pointLabel('', '')).toBe('commit not recorded · time not recorded');
  });
});

describe('percentChange', () => {
  it.each([
    [100, 110, 10],
    [100, 50, -50],
    [0, 10, null],
    [null, 10, null],
    [100, null, null],
  ])('%s -> %s is %s', (before, value, want) => {
    expect(percentChange(before, value)).toBe(want);
  });
});

describe('seriesChanges', () => {
  const history = [
    at('a000000aaaa', [fn('mint', 100), fn('burn', 50)]),
    at('b000000bbbb', [fn('mint', 110), fn('burn', 50)]),
    at('c000000cccc', [fn('burn', 60)]),
    at('d000000dddd', [fn('mint', 0), fn('burn', 60)]),
    at('e000000eeee', [fn('mint', 30), fn('burn', 90)]),
  ];

  it('gives one function the tables\' values and changes, metric by metric', () => {
    const rows = functionHistory(history, 'mint');
    const changes = seriesChanges(history, 'mint');
    for (let i = 0; i < history.length; i++) {
      for (const key of METRIC_KEYS) {
        expect(changes[i].metrics[key].value).toBe(rows[i].values[key]);
        expect(changes[i].metrics[key].change).toBe(rows[i].change[key]);
        expect(changes[i].metrics[key].changePct).toBe(rows[i].changePct[key]);
      }
    }
  });

  it('measures against the last snapshot that measured the function and counts the gap', () => {
    const cpu = seriesChanges(history, 'mint').map(p => p.metrics.cpu_instructions);
    expect(cpu[0].previous).toBeNull();
    expect(cpu[1]).toMatchObject({ change: 10, changePct: 10, skipped: 0, previous: { commit: 'a000000aaaa', value: 100 } });
    expect(cpu[2]).toMatchObject({ value: null, previous: null, skipped: 0 });
    expect(cpu[3]).toMatchObject({ change: -110, changePct: -100, skipped: 1, previous: { commit: 'b000000bbbb' } });
    expect(cpu[4]).toMatchObject({ change: 30, changePct: null, skipped: 0 });
  });

  it('sums the total and names the functions that moved it most', () => {
    const cpu = seriesChanges(history, 'all').map(p => p.metrics.cpu_instructions);
    expect(cpu.map(c => c.value)).toEqual([150, 160, 60, 60, 120]);
    expect(cpu[2]).toMatchObject({ change: -100, contributors: [{ name: 'mint', change: -110 }, { name: 'burn', change: 10 }] });
    expect(cpu[3].contributors).toEqual([]);
    expect(cpu[4].contributors).toEqual([{ name: 'burn', change: 30 }, { name: 'mint', change: 30 }]);
  });

  it('leaves out excluded functions, as the total chart does', () => {
    const cpu = seriesChanges(history, 'all', new Set(['mint'])).map(p => p.metrics.cpu_instructions);
    expect(cpu.map(c => c.value)).toEqual([50, 50, 60, 60, 90]);
    expect(cpu[4].contributors).toEqual([{ name: 'burn', change: 30 }]);
  });

  it('has no change when a value is unknown', () => {
    const changes = seriesChanges([at('a', [fn('mint', null)]), at('b', [fn('mint', 100)])], 'all');
    expect(changes[1].metrics.cpu_instructions).toMatchObject({ value: 100, change: null, changePct: null, contributors: [] });
  });

  it('keeps 200 snapshots of 20 functions quick to prepare; hovering only looks a row up', () => {
    const names = Array.from({ length: 20 }, (_, i) => `f${i}`);
    const big = Array.from({ length: 200 }, (_, i) => at(`c${i}`, names.map((n, j) => fn(n, 1000 + i * j))));
    const start = performance.now();
    seriesChanges(big, 'all');
    seriesChanges(big, 'f3');
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe('changeText', () => {
  const base = { value: 110, previous: { value: 100, commit: 'a000000aaaa', generatedAt: '' }, skipped: 0, change: 10, changePct: 10, contributors: [] };
  it.each([
    ['a change', base, false, '+10 (+10%) since a000000'],
    ['the first measurement', { ...base, previous: null }, false, 'first measurement'],
    ['a rise from 0', { ...base, previous: { ...base.previous, value: 0 }, change: 110, changePct: null }, false, '+110 since a000000, no percentage from 0'],
    ['an unknown previous value', { ...base, previous: { ...base.previous, value: null }, change: null, changePct: null }, false, 'change unknown since a000000: the previous value is not recorded'],
    ['a gap', { ...base, skipped: 2 }, false, '+10 (+10%) since a000000; 2 snapshots in between did not measure it'],
    ['the total\'s contributors', { ...base, contributors: [{ name: 'mint', change: 12 }, { name: 'burn', change: -2 }] }, true, '+10 (+10%) since a000000; most from mint +12, burn -2'],
    ['an unknown value', { ...base, value: null }, false, ''],
  ])('%s', (_name, change, sum, want) => {
    expect(changeText(change, sum)).toBe(want);
  });
});
