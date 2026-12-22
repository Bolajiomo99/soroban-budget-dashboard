import { describe, expect, it } from 'vitest';
import type { Snapshot, SnapshotFunction } from './api';
import { bestFalls, isImprovement, latestFalls, pastFalls, steadyFalls } from './improvements';
import { IMPROVEMENT_LIMIT_PCT, STEADY_FALL_TOTAL_PCT, STEADY_FALLS } from './trends';

function fn(name: string, cpu: number | null): SnapshotFunction {
  // core writes a number here; null stands for a value that was not reported.
  return {
    name, fixture_id: name, cpu_instructions: cpu as number, memory_bytes: null,
    read_bytes: 200, write_bytes: 0, pct_of_network_cap: 1,
  };
}

// One snapshot per entry, with commits c0, c1, ...; undefined leaves the function out.
function history(...rows: Record<string, number | null | undefined>[]): Snapshot[] {
  return rows.map((row, i) => ({
    schema_version: '2.0', network: 'testnet', generated_at: `2026-12-${String(i + 1).padStart(2, '0')}T00:00:00Z`, commit_sha: `c${i}`,
    functions: Object.entries(row).flatMap(([name, cpu]) => (cpu === undefined ? [] : [fn(name, cpu)])),
  }));
}
const cpu = (...values: (number | null | undefined)[]) => history(...values.map(mint => ({ mint, other: 5 })));

describe('the limit for a fall', () => {
  it.each([
    [1000, 900, false], // exactly 10%
    [1000, 899, true],
    [1000, 1000, false],
    [1000, 1500, false],
    [1000, 0, true],
    [0, 0, false],
    [null, 100, false],
    [1000, null, false],
  ])('%s to %s: %s', (before, after, expected) => {
    expect(IMPROVEMENT_LIMIT_PCT).toBe(10);
    expect(isImprovement(before, after)).toBe(expected);
  });
});

describe('falls since the previous snapshot', () => {
  it('names the function, the metric and the size', () => {
    expect(latestFalls(cpu(1000, 600))).toEqual([{
      name: 'mint', metric: 'cpu_instructions', commit: 'c1', generatedAt: '2026-12-02T00:00:00Z', before: 1000, after: 600, pct: -40, returnTo: null,
    }]);
  });

  it('counts neither a removed function, nor an unknown value, nor a repeated name', () => {
    expect(latestFalls(cpu(1000, undefined))).toEqual([]);
    expect(latestFalls(cpu(1000, null))).toEqual([]);
    expect(latestFalls(cpu(null, 600))).toEqual([]);
    const repeated = cpu(1000, 600);
    repeated[1].functions.push(fn('mint', 500));
    expect(latestFalls(repeated)).toEqual([]);
    // Missing from the previous snapshot: the fall did not happen in the last commit.
    expect(latestFalls(cpu(1000, undefined, 600))).toEqual([]);
  });

  it('has nothing to say about one snapshot or none', () => {
    expect(latestFalls(cpu(1000))).toEqual([]);
    expect(latestFalls([])).toEqual([]);
  });

  it.each([
    ['back to the old value', [100, 200, 100], { value: 100, commit: 'c0' }],
    ['a little below it', [100, 200, 91], { value: 100, commit: 'c0' }],
    ['exactly the limit below it', [100, 200, 90], { value: 100, commit: 'c0' }],
    ['clearly below it: a new low', [100, 200, 80], null],
    ['part of the way back', [100, 200, 150], { value: 100, commit: 'c0' }],
    ['after several small rises', [100, 105, 110, 116, 100], { value: 100, commit: 'c0' }],
    ['the last commit before the rise is named', [100, 100, 200, 100], { value: 100, commit: 'c1' }],
    ['no clear rise before', [100, 102, 80], null],
    ['a rise from 0', [0, 200, 100], { value: 0, commit: 'c0' }],
  ])('tells a return to normal from a new low: %s', (_name, values, returnTo) => {
    expect(latestFalls(cpu(...values)).map(f => f.returnTo)).toEqual([returnTo]);
  });

  it('lists new lows before returns to normal, then the largest first', () => {
    const falls = latestFalls(history({ a: 100, b: 100, c: 100 }, { a: 500, b: 100, c: 100 }, { a: 100, b: 80, c: 50 }));
    expect(falls.map(f => f.name)).toEqual(['c', 'b', 'a']);
  });
});

describe('falls of the whole history', () => {
  it('finds a fall across a snapshot without the function, and marks one that was undone', () => {
    const [fall] = pastFalls(cpu(1000, undefined, 600, 700, 1000));
    expect(fall).toMatchObject({ commit: 'c2', before: 1000, after: 600, undone: true, undoneCommit: 'c4' });
    expect(pastFalls(cpu(1000, 600, 999))[0]).toMatchObject({ undone: false, undoneCommit: null });
  });

  it('does not count the removal of a function', () => {
    expect(pastFalls(cpu(1000, 1000, undefined, undefined))).toEqual([]);
  });

  it('puts lasting new lows first, then undone ones, then returns to normal', () => {
    const falls = bestFalls(history(
      { lasting: 100, undone: 100, normal: 100 },
      { lasting: 80, undone: 20, normal: 900 },
      { lasting: 80, undone: 100, normal: 100 },
    ));
    expect(falls.map(f => f.name)).toEqual(['lasting', 'undone', 'normal']);
  });
});

describe('steady falls', () => {
  it('needs a fall in each of the last measurements', () => {
    expect(STEADY_FALLS).toBe(3);
    expect(steadyFalls(cpu(100, 95, 92, 88))).toMatchObject([{ name: 'mint', metric: 'cpu_instructions', values: [100, 95, 92, 88], commits: ['c0', 'c1', 'c2', 'c3'], returnTo: null }]);
    expect(steadyFalls(cpu(100, 95, 95, 80))).toEqual([]);
    expect(steadyFalls(cpu(100, 95, 80))).toEqual([]);
    expect(steadyFalls([])).toEqual([]);
  });

  it('counts a total of exactly the limit, and nothing below it', () => {
    expect(STEADY_FALL_TOTAL_PCT).toBe(10);
    expect(steadyFalls(cpu(1000, 970, 940, 900))).toHaveLength(1);
    expect(steadyFalls(cpu(1000, 970, 940, 901))).toEqual([]);
  });

  it('leaves out removed functions and unknown values', () => {
    expect(steadyFalls(cpu(100, 90, 80, 70, undefined))).toEqual([]);
    expect(steadyFalls(cpu(100, 90, null, 70))).toEqual([]);
  });

  it('describes a steady fall after a rise as a return to normal', () => {
    expect(steadyFalls(cpu(100, 200, 170, 130, 100))[0].returnTo).toEqual({ value: 100, commit: 'c0' });
  });
});
