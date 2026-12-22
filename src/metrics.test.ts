import { describe, it, expect } from 'vitest';
import type { Snapshot, SnapshotFunction } from './api';
import { compareFunctionNames, comparisonRows, functionChanges, functionHistory, functionKey, functionStability, functionSummaries, groupFunctionSummaries, detectRegressions, largestRegression, regressionOffenders, MIN_STABILITY_MEASUREMENTS, REGRESSION_LIMIT_PCT, riseKey, STABILITY_WINDOW, withRegressionMarks, heatMapRows, hasUsableMemory, MEMORY_KEY, memoryRows, memoryValue, METRIC_KEYS, metricValue, OTHER_KEY, STACK_NAMED, stackedSeries, toChartPoints, snapshotDetail, topMovers, toRelativePoints, summarizeNetworks, usableMemory, TREND_WINDOW } from './metrics';
import type { ChartPoint, FunctionRow, MetricKey, SeriesRow } from './metrics';

function fn(name: string, overrides: Partial<SnapshotFunction> = {}): SnapshotFunction {
  return {
    name,
    fixture_id: `${name}_fixture`,
    cpu_instructions: 100,
    memory_bytes: null,
    read_bytes: 40,
    write_bytes: 20,
    read_entries: 3,
    write_entries: 1,
    pct_of_network_cap: 0,
    ...overrides,
  };
}

function snapshot(functions: SnapshotFunction[]): Snapshot {
  return {
    schema_version: '2.0',
    network: 'testnet',
    generated_at: '2026-10-27T12:00:00Z',
    commit_sha: 'abcdef0123',
    functions,
  };
}

describe('compareFunctionNames', () => {
  it('sorts numerically and keeps case-only differences distinct', () => {
    expect(['vault10', 'mint', 'Vault2', 'Mint', 'vault1'].sort(compareFunctionNames)).toEqual([
      'Mint',
      'mint',
      'vault1',
      'Vault2',
      'vault10',
    ]);
  });
});

describe('metricValue', () => {
  const cases: { name: string; snap: Snapshot; selected: string; key: MetricKey; want: number | null }[] = [
    { name: 'sums all functions', snap: snapshot([fn('mint'), fn('burn', { cpu_instructions: 250 })]), selected: 'all', key: 'cpu_instructions', want: 350 },
    { name: 'sums entry counts', snap: snapshot([fn('mint'), fn('burn', { read_entries: 6 })]), selected: 'all', key: 'read_entries', want: 9 },
    { name: 'returns the selected function', snap: snapshot([fn('mint'), fn('burn', { write_bytes: 380 })]), selected: 'burn', key: 'write_bytes', want: 380 },
    { name: 'is null when the selected function is missing', snap: snapshot([fn('mint')]), selected: 'burn', key: 'cpu_instructions', want: null },
    { name: 'is null for a snapshot with no functions', snap: snapshot([]), selected: 'all', key: 'cpu_instructions', want: null },
    { name: 'is null when an entry count is null', snap: snapshot([fn('mint', { write_entries: null })]), selected: 'mint', key: 'write_entries', want: null },
    { name: 'is null when an entry count is absent (schema 1.0)', snap: snapshot([fn('mint', { read_entries: undefined })]), selected: 'mint', key: 'read_entries', want: null },
    { name: 'does not sum a partial set', snap: snapshot([fn('mint'), fn('burn', { read_entries: null })]), selected: 'all', key: 'read_entries', want: null },
    { name: 'keeps a real zero', snap: snapshot([fn('mint', { write_bytes: 0 })]), selected: 'mint', key: 'write_bytes', want: 0 },
    { name: 'is null when the selected name is repeated', snap: snapshot([fn('mint'), fn('mint', { cpu_instructions: 900 })]), selected: 'mint', key: 'cpu_instructions', want: null },
    { name: 'sums repeated entries into the total', snap: snapshot([fn('mint'), fn('mint', { cpu_instructions: 900 })]), selected: 'all', key: 'cpu_instructions', want: 1000 },
  ];

  it.each(cases)('$name', ({ snap, selected, key, want }) => {
    expect(metricValue(snap, selected, key)).toBe(want);
  });
});

describe('toChartPoints', () => {
  it('builds one point per snapshot with a short commit label and its time', () => {
    const points = toChartPoints([snapshot([fn('mint')])], 'all');
    expect(points).toEqual([
      { commit: 'abcdef0', generatedAt: '2026-10-27T12:00:00Z', cpu_instructions: 100, read_bytes: 40, write_bytes: 20, read_entries: 3, write_entries: 1 },
    ]);
  });

  it('carries generated_at through as written, including an empty or unreadable one', () => {
    const points = toChartPoints([
      { ...snapshot([fn('mint')]), generated_at: '' },
      { ...snapshot([fn('mint', { cpu_instructions: 120 })]), generated_at: 'dynamic' },
      { ...snapshot([]), generated_at: '2026-10-28T09:30:00Z' },
    ], 'mint');
    expect(points.map(p => p.generatedAt)).toEqual(['', 'dynamic', '2026-10-28T09:30:00Z']);
    // The time is data for the tooltip, not a value: a gap stays a gap.
    expect(points.map(p => p.cpu_instructions)).toEqual([100, 120, null]);
  });
});

function snapshotAt(commit: string, functions: SnapshotFunction[]): Snapshot {
  return { ...snapshot(functions), commit_sha: commit };
}

describe('functionHistory', () => {
  it('gives one row per snapshot with values and changes since the previous measurement', () => {
    const rows = functionHistory([
      snapshotAt('aaaaaaa111', [fn('bump', { cpu_instructions: 291573, write_bytes: 80, read_entries: 3, write_entries: 1, pct_of_network_cap: 0.75 })]),
      snapshotAt('bbbbbbb222', [fn('bump', { cpu_instructions: 449005, write_bytes: 380, read_entries: 6, write_entries: 4, pct_of_network_cap: 1.5 })]),
    ], 'bump');

    expect(rows.map(r => r.commit)).toEqual(['aaaaaaa', 'bbbbbbb']);
    expect(rows.map(r => r.commitSha)).toEqual(['aaaaaaa111', 'bbbbbbb222']);
    expect(rows[0].changePct.cpu_instructions).toBeNull();
    expect(rows[1].values.cpu_instructions).toBe(449005);
    expect(rows[1].changePct.cpu_instructions).toBeCloseTo(53.99, 2);
    expect(rows[1].changePct.write_bytes).toBe(375);
    expect(rows[1].changePct.read_entries).toBe(100);
    expect(rows[1].changePct.read_bytes).toBe(0);
    expect(rows[1].pctOfNetworkCap).toBe(1.5);
  });

  const cases: { name: string; snaps: Snapshot[]; want: Partial<FunctionRow>[] }[] = [
    {
      name: 'marks snapshots without the function and compares across the gap',
      snaps: [snapshot([fn('mint', { cpu_instructions: 100 })]), snapshot([fn('burn')]), snapshot([fn('mint', { cpu_instructions: 150 })])],
      want: [{ present: true, repeated: false }, { present: false, repeated: false, pctOfNetworkCap: null }, { present: true, repeated: false }],
    },
    {
      name: 'marks a repeated name as repeated, not measured, and compares across it',
      snaps: [snapshot([fn('mint', { cpu_instructions: 100 })]), snapshot([fn('mint'), fn('mint', { cpu_instructions: 900 })]), snapshot([fn('mint', { cpu_instructions: 150 })])],
      want: [
        { present: true, repeated: false },
        { present: false, repeated: true, values: { cpu_instructions: null, read_bytes: null, write_bytes: null, read_entries: null, write_entries: null } },
        { present: true, repeated: false, changePct: { cpu_instructions: 50, read_bytes: 0, write_bytes: 0, read_entries: 0, write_entries: 0 } },
      ],
    },
    {
      name: 'treats a pct_of_network_cap of 0 as not recorded',
      snaps: [snapshot([fn('mint', { pct_of_network_cap: 0 })])],
      want: [{ present: true, pctOfNetworkCap: null }],
    },
  ];

  it.each(cases)('$name', ({ snaps, want }) => {
    const rows = functionHistory(snaps, 'mint');
    expect(rows).toHaveLength(want.length);
    rows.forEach((row, i) => expect(row).toMatchObject(want[i]));
  });

  it('compares across a gap to the last snapshot that had the function', () => {
    const rows = functionHistory([
      snapshot([fn('mint', { cpu_instructions: 100 })]),
      snapshot([]),
      snapshot([fn('mint', { cpu_instructions: 150 })]),
    ], 'mint');
    expect(rows[1].values.cpu_instructions).toBeNull();
    expect(rows[2].changePct.cpu_instructions).toBe(50);
  });

  it('has no change from 0 and none for an unknown value', () => {
    const rows = functionHistory([
      snapshot([fn('mint', { write_bytes: 0, read_entries: undefined })]),
      snapshot([fn('mint', { write_bytes: 80, read_entries: 3 })]),
    ], 'mint');
    expect(rows[1].changePct.write_bytes).toBeNull();
    expect(rows[1].changePct.read_entries).toBeNull();
  });
});

describe('detectRegressions', () => {
  const cpu = (value: number, name = 'mint') => fn(name, { cpu_instructions: value });

  const cases: { name: string; snapshots: SnapshotFunction[][]; want: { hasRegression: boolean; affectedFunctions: number; affectedMetrics: MetricKey[]; comparable: boolean } }[] = [
    { name: 'no snapshots', snapshots: [], want: { hasRegression: false, affectedFunctions: 0, affectedMetrics: [], comparable: false } },
    { name: 'one snapshot', snapshots: [[cpu(100)]], want: { hasRegression: false, affectedFunctions: 0, affectedMetrics: [], comparable: false } },
    { name: 'a CPU rise above 10%', snapshots: [[cpu(100)], [cpu(111)]], want: { hasRegression: true, affectedFunctions: 1, affectedMetrics: ['cpu_instructions'], comparable: true } },
    { name: 'a rise of exactly 10%', snapshots: [[cpu(100)], [cpu(110)]], want: { hasRegression: false, affectedFunctions: 0, affectedMetrics: [], comparable: true } },
    { name: 'a fall', snapshots: [[cpu(100)], [cpu(50)]], want: { hasRegression: false, affectedFunctions: 0, affectedMetrics: [], comparable: true } },
    { name: 'a write_bytes rise above 10%', snapshots: [[fn('mint', { write_bytes: 100 })], [fn('mint', { write_bytes: 300 })]], want: { hasRegression: true, affectedFunctions: 1, affectedMetrics: ['write_bytes'], comparable: true } },
    { name: 'a read_bytes rise above 10%', snapshots: [[fn('mint', { read_bytes: 100 })], [fn('mint', { read_bytes: 115 })]], want: { hasRegression: true, affectedFunctions: 1, affectedMetrics: ['read_bytes'], comparable: true } },
    { name: 'a read_entries rise above 10%', snapshots: [[fn('mint', { read_entries: 10 })], [fn('mint', { read_entries: 12 })]], want: { hasRegression: true, affectedFunctions: 1, affectedMetrics: ['read_entries'], comparable: true } },
    { name: 'a write_entries rise from zero', snapshots: [[fn('mint', { write_entries: 0 })], [fn('mint', { write_entries: 1 })]], want: { hasRegression: true, affectedFunctions: 1, affectedMetrics: ['write_entries'], comparable: true } },
    { name: 'zero staying zero is not a regression', snapshots: [[fn('mint', { write_bytes: 0 })], [fn('mint', { write_bytes: 0 })]], want: { hasRegression: false, affectedFunctions: 0, affectedMetrics: [], comparable: true } },
    { name: 'unknown entry counts are never a regression', snapshots: [[fn('mint', { read_entries: undefined, write_entries: null })], [fn('mint', { read_entries: 5, write_entries: 5 })]], want: { hasRegression: false, affectedFunctions: 0, affectedMetrics: [], comparable: true } },
    {
      name: 'counts distinct affected functions and lists all affected metrics',
      snapshots: [
        [fn('mint', { cpu_instructions: 100, write_bytes: 100 }), fn('burn', { read_bytes: 100 })],
        [fn('mint', { cpu_instructions: 200, write_bytes: 200 }), fn('burn', { read_bytes: 200 })],
      ],
      want: { hasRegression: true, affectedFunctions: 2, affectedMetrics: ['cpu_instructions', 'read_bytes', 'write_bytes'], comparable: true },
    },
    { name: 'a rise before the last two snapshots', snapshots: [[cpu(100)], [cpu(200)], [cpu(200)]], want: { hasRegression: false, affectedFunctions: 0, affectedMetrics: [], comparable: true } },
    { name: 'a new function', snapshots: [[cpu(100)], [cpu(100), cpu(900, 'burn')]], want: { hasRegression: false, affectedFunctions: 0, affectedMetrics: [], comparable: true } },
    { name: 'a name repeated in the latest snapshot', snapshots: [[cpu(100)], [cpu(100), cpu(900)]], want: { hasRegression: false, affectedFunctions: 0, affectedMetrics: [], comparable: true } },
    { name: 'a name repeated in the previous snapshot', snapshots: [[cpu(100), cpu(100)], [cpu(900)]], want: { hasRegression: false, affectedFunctions: 0, affectedMetrics: [], comparable: true } },
  ];
  it.each(cases)('$name', ({ snapshots, want }) => {
    expect(detectRegressions(snapshots.map(functions => snapshot(functions)))).toEqual(want);
  });
});

describe('summarizeNetworks', () => {
  it('groups snapshots by network with counts and latest timestamps', () => {
    const snaps: Snapshot[] = [
      { ...snapshot([fn('mint')]), network: 'testnet', generated_at: '2026-08-01T10:00:00Z' },
      { ...snapshot([fn('mint')]), network: 'mainnet', generated_at: '2026-08-02T10:00:00Z' },
      { ...snapshot([fn('mint')]), network: 'testnet', generated_at: '2026-08-03T10:00:00Z' },
    ];
    expect(summarizeNetworks(snaps)).toEqual([
      { network: 'testnet', count: 2, lastGeneratedAt: '2026-08-03T10:00:00Z' },
      { network: 'mainnet', count: 1, lastGeneratedAt: '2026-08-02T10:00:00Z' },
    ]);
  });
});

describe('regressionOffenders', () => {
  const cpu = (value: number, name = 'mint') => fn(name, { cpu_instructions: value });

  it('lists each offender with its regressed metrics, before and after, largest first', () => {
    const offenders = regressionOffenders([
      snapshot([cpu(291573), cpu(200, 'burn'), cpu(100, 'hold')]),
      snapshot([cpu(449005), cpu(260, 'burn'), cpu(110, 'hold')]),
    ]);

    expect(offenders.map(o => [o.name, o.metrics.map(m => [m.key, m.before, m.after])])).toEqual([
      ['mint', [['cpu_instructions', 291573, 449005]]],
      ['burn', [['cpu_instructions', 200, 260]]],
    ]);
    expect(offenders[0].metrics[0].pctChange).toBeCloseTo(53.99, 2);
    expect(offenders[1].metrics[0].pctChange).toBe(30);
  });

  it('includes non-CPU regressions and a rise from zero', () => {
    const offenders = regressionOffenders([
      snapshot([fn('mint', { cpu_instructions: 100, write_bytes: 0 })]),
      snapshot([fn('mint', { cpu_instructions: 100, write_bytes: 50 })]),
    ]);
    expect(offenders).toEqual([
      { name: 'mint', metrics: [{ key: 'write_bytes', before: 0, after: 50, pctChange: null }] },
    ]);
  });

  it('has no offenders for a single snapshot or a rise of exactly 10%', () => {
    expect(regressionOffenders([snapshot([cpu(100)])])).toEqual([]);
    expect(regressionOffenders([snapshot([cpu(100)]), snapshot([cpu(110)])])).toEqual([]);
  });

  it('leaves out a name repeated in either snapshot', () => {
    expect(regressionOffenders([snapshot([cpu(100)]), snapshot([cpu(100), cpu(900)])])).toEqual([]);
    expect(regressionOffenders([snapshot([cpu(100), cpu(100)]), snapshot([cpu(900)])])).toEqual([]);
  });
});

describe('functionSummaries', () => {
  it('lists latest-snapshot functions first, then removed ones with their last measurement', () => {
    const summaries = functionSummaries([
      snapshotAt('aaaaaaa111', [fn('mint'), fn('old', { cpu_instructions: 70 })]),
      snapshotAt('bbbbbbb222', [fn('burn'), fn('mint', { cpu_instructions: 120 })]),
    ]);
    expect(summaries.map(s => [s.name, s.inLatestSnapshot, s.latest.commit, s.latest.values.cpu_instructions])).toEqual([
      ['burn', true, 'bbbbbbb', 100],
      ['mint', true, 'bbbbbbb', 120],
      ['old', false, 'aaaaaaa', 70],
    ]);
    expect(summaries[1].latest.changePct.cpu_instructions).toBe(20);
  });

  it('is empty for an empty history', () => {
    expect(functionSummaries([])).toEqual([]);
  });

  it('keeps the last single measurement when a later snapshot repeats the name', () => {
    const summaries = functionSummaries([
      snapshotAt('aaaaaaa111', [fn('mint', { cpu_instructions: 120 })]),
      snapshotAt('bbbbbbb222', [fn('mint'), fn('mint', { cpu_instructions: 900 })]),
    ]);
    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({ name: 'mint', inLatestSnapshot: true, latest: { commit: 'aaaaaaa', present: true } });
    expect(summaries[0].latest.values.cpu_instructions).toBe(120);
  });

  it('shows the repeated row when the name was never measured alone', () => {
    const [summary] = functionSummaries([snapshotAt('aaaaaaa111', [fn('mint'), fn('mint', { cpu_instructions: 900 })])]);
    expect(summary.latest).toMatchObject({ commit: 'aaaaaaa', present: false, repeated: true });
  });
});

describe('topMovers', () => {
  it('ranks rises and falls for the chosen metric and period, and counts excluded functions', () => {
    const snapshots: Snapshot[] = [
      snapshotAt('1111111', [
        fn('mint', { cpu_instructions: 100, read_bytes: 10 }),
        fn('burn', { cpu_instructions: 500, read_bytes: 50 }),
        fn('gone', { cpu_instructions: 300 }),
      ]),
      snapshotAt('2222222', [
        fn('mint', { cpu_instructions: 120, read_bytes: 30 }),
        fn('burn', { cpu_instructions: 450, read_bytes: 40 }),
        fn('added', { cpu_instructions: 900 }),
      ]),
      snapshotAt('3333333', [
        fn('mint', { cpu_instructions: 200, read_bytes: 25 }),
        fn('burn', { cpu_instructions: 400, read_bytes: 45 }),
        fn('added', { cpu_instructions: 900 }),
      ]),
    ];

    const lastCpu = topMovers(snapshots, 'cpu_instructions', 'last');
    expect(lastCpu.rises).toEqual([{ name: 'mint', before: 120, after: 200, delta: 80, pctChange: (80 / 120) * 100 }]);
    expect(lastCpu.falls).toEqual([{ name: 'burn', before: 450, after: 400, delta: -50, pctChange: (-50 / 450) * 100 }]);
    // 'added' had delta 0 (not in rises/falls), 'gone' is missing from latest so excluded
    expect(lastCpu.excludedCount).toBe(1);

    const allBytes = topMovers(snapshots, 'read_bytes', 'all');
    expect(allBytes.rises).toEqual([{ name: 'mint', before: 10, after: 25, delta: 15, pctChange: 150 }]);
    expect(allBytes.falls).toEqual([{ name: 'burn', before: 50, after: 45, delta: -5, pctChange: -10 }]);
    expect(allBytes.excludedCount).toBe(1);
  });

  it('respects the last10 window', () => {
    const snapshots: Snapshot[] = [];
    for (let i = 0; i < 12; i++) {
      snapshots.push(snapshotAt(`c${i.toString().padStart(6, '0')}`, [fn('mint', { cpu_instructions: 100 + i * 10 })]));
    }
    const res = topMovers(snapshots, 'cpu_instructions', 'last10');
    // last 10 snapshots are indices 2..11 (120 -> 210)
    expect(res.rises[0]).toMatchObject({ name: 'mint', before: 120, after: 210, delta: 90, pctChange: 75 });
  });

  it('excludes functions with no earlier value and handles zero baseline', () => {
    const snapshots: Snapshot[] = [
      snapshotAt('1111111', [fn('zero_base', { cpu_instructions: 0 })]),
      snapshotAt('2222222', [fn('zero_base', { cpu_instructions: 50 }), fn('brand_new', { cpu_instructions: 200 })]),
    ];
    const res = topMovers(snapshots, 'cpu_instructions', 'last');
    expect(res.rises).toEqual([{ name: 'zero_base', before: 0, after: 50, delta: 50, pctChange: null }]);
    expect(res.excludedCount).toBe(1);
  });
});

describe('functionChanges', () => {
  it('ignores functions in the first snapshot and omits commits with no changes', () => {
    const snapshots: Snapshot[] = [
      snapshotAt('1111111', [fn('mint'), fn('transfer')]),
      snapshotAt('2222222', [fn('mint'), fn('transfer')]),
    ];
    expect(functionChanges(snapshots)).toEqual([]);
    expect(functionChanges([snapshots[0]])).toEqual([]);
  });

  it('reports a function that left and came back twice', () => {
    const snapshots: Snapshot[] = [
      snapshotAt('1111111', [fn('mint'), fn('transfer')]),
      snapshotAt('2222222', [fn('mint')]),
      snapshotAt('3333333', [fn('mint'), fn('transfer')]),
    ];
    const events = functionChanges(snapshots);
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ commit: '2222222', added: [], removed: ['transfer'], renames: [] });
    expect(events[1]).toMatchObject({ commit: '3333333', added: ['transfer'], removed: [], renames: [] });
  });

  it('suggests a possible rename when one removed and one added function share fixture_id', () => {
    const snapshots: Snapshot[] = [
      snapshotAt('1111111', [fn('old_mint', { fixture_id: 'fix_1' }), fn('keep', { fixture_id: 'fix_k' })]),
      snapshotAt('2222222', [fn('new_mint', { fixture_id: 'fix_1' }), fn('keep', { fixture_id: 'fix_k' })]),
    ];
    const events = functionChanges(snapshots);
    expect(events).toHaveLength(1);
    expect(events[0].renames).toEqual([{ from: 'old_mint', to: 'new_mint', fixtureId: 'fix_1' }]);
  });
});

describe('groupFunctionSummaries', () => {
  it('groups by the text before the first separator and finds the largest known change', () => {
    const summaries = functionSummaries([
      snapshotAt('aaaaaaa111', [
        fn('vault_deposit', { cpu_instructions: 100, read_bytes: 40 }),
        fn('vault_withdraw', { cpu_instructions: 100, read_bytes: 40 }),
        fn('token.mint'),
        fn('plain'),
        fn('_hidden'),
        fn('trailing_'),
      ]),
      snapshotAt('bbbbbbb222', [
        fn('vault_deposit', { cpu_instructions: 150, read_bytes: 40 }),
        fn('vault_withdraw', { cpu_instructions: 80, read_bytes: 100 }),
        fn('token.mint'),
        fn('plain'),
        fn('_hidden'),
        fn('trailing_'),
      ]),
    ]);

    const grouped = groupFunctionSummaries(summaries, '_');

    expect(grouped.groups).toHaveLength(1);
    expect(grouped.groups[0].name).toBe('vault');
    expect(grouped.groups[0].summaries.map(summary => summary.name)).toEqual(['vault_deposit', 'vault_withdraw']);
    expect(grouped.groups[0].largestChange).toEqual({
      functionName: 'vault_withdraw',
      metric: 'read_bytes',
      changePct: 150,
    });
    expect(grouped.ungrouped.map(summary => summary.name)).toEqual(['_hidden', 'plain', 'token.mint', 'trailing_']);
  });

  it.each([
    { separator: '.' as const, names: ['vault.deposit', 'vault.withdraw', 'token_mint'], group: 'vault', ungrouped: ['token_mint'] },
    { separator: '/' as const, names: ['vault/deposit', 'token/mint', 'plain'], group: 'token', ungrouped: ['plain'] },
    { separator: '::' as const, names: ['vault::deposit', 'vault::withdraw', 'vault:check'], group: 'vault', ungrouped: ['vault:check'] },
  ])('supports the $separator separator', ({ separator, names, group, ungrouped }) => {
    const summaries = functionSummaries([snapshot(names.map(name => fn(name)))]);
    const grouped = groupFunctionSummaries(summaries, separator);

    expect(grouped.groups.map(g => g.name)).toContain(group);
    expect(grouped.ungrouped.map(summary => summary.name)).toEqual(ungrouped);
    // A single snapshot has no previous measurement, so no change is known.
    expect(grouped.groups.every(g => g.largestChange === null)).toBe(true);
  });
});

describe('toRelativePoints', () => {
  function point(commit: string, cpu: number | null, reads: number | null = null): ChartPoint {
    return { commit, generatedAt: '2026-10-27T12:00:00Z', cpu_instructions: cpu, read_bytes: reads, write_bytes: null, read_entries: null, write_entries: null };
  }

  it('gives percent change since the first point', () => {
    const { points, bases } = toRelativePoints([point('a', 200), point('b', 250), point('c', 150)], METRIC_KEYS);
    expect(points.map(p => p.cpu_instructions)).toEqual([0, 25, -25]);
    expect(bases.cpu_instructions).toEqual({ status: 'ok', commit: 'a', shifted: false });
  });

  it('starts from the first usable value after zero and unknown values', () => {
    const { points, bases } = toRelativePoints([point('a', null), point('b', 0), point('c', 100), point('d', 300)], METRIC_KEYS);
    expect(points.map(p => p.cpu_instructions)).toEqual([null, null, 0, 200]);
    expect(bases.cpu_instructions).toEqual({ status: 'ok', commit: 'c', shifted: true });
  });

  it('keeps unknown values unknown, never 0%', () => {
    const { points } = toRelativePoints([point('a', 100), point('b', null), point('c', 100)], METRIC_KEYS);
    expect(points.map(p => p.cpu_instructions)).toEqual([0, null, 0]);
  });

  it('shows a drop to zero as -100%', () => {
    const { points } = toRelativePoints([point('a', 100), point('b', 0)], METRIC_KEYS);
    expect(points.map(p => p.cpu_instructions)).toEqual([0, -100]);
  });

  it('reports a series that is all zero or all unknown', () => {
    const { points, bases } = toRelativePoints([point('a', 0, null), point('b', 0, null)], METRIC_KEYS);
    expect(bases.cpu_instructions).toEqual({ status: 'zero' });
    expect(bases.read_bytes).toEqual({ status: 'unreported' });
    expect(points.every(p => p.cpu_instructions === null && p.read_bytes === null)).toBe(true);
  });

  it('measures each series from its own base and leaves the input unchanged', () => {
    const input = [point('a', 100, null), point('b', 200, 50), point('c', 200, 100)];
    const { points, bases } = toRelativePoints(input, METRIC_KEYS);
    expect(points.map(p => p.read_bytes)).toEqual([null, 0, 100]);
    expect(bases.read_bytes).toEqual({ status: 'ok', commit: 'b', shifted: true });
    expect(input[1].cpu_instructions).toBe(200);
  });

  it('handles an empty range', () => {
    expect(toRelativePoints([], METRIC_KEYS).points).toEqual([]);
  });
});

describe('comparisonRows', () => {
  const snaps = [
    snapshotAt('aaaaaaa111', [fn('mint', { cpu_instructions: 100 }), fn('burn', { cpu_instructions: 250 })]),
    snapshotAt('bbbbbbb222', [fn('mint', { cpu_instructions: 120 })]),
    snapshotAt('ccccccc333', [fn('mint', { read_entries: null }), fn('burn'), fn('burn')]),
  ];

  it('gives each function its own value per commit, as metricValue does for it alone', () => {
    for (const key of ['cpu_instructions', 'read_entries'] as MetricKey[]) {
      const rows = comparisonRows(snaps, ['mint', 'burn'], key);
      expect(rows.map(r => r.commit)).toEqual(['aaaaaaa', 'bbbbbbb', 'ccccccc']);
      rows.forEach((row, i) => {
        expect(row[functionKey('mint')]).toBe(metricValue(snaps[i], 'mint', key));
        expect(row[functionKey('burn')]).toBe(metricValue(snaps[i], 'burn', key));
      });
    }
  });

  it('leaves a gap, not 0, where a function is missing, repeated or unreported', () => {
    const cpu = comparisonRows(snaps, ['mint', 'burn'], 'cpu_instructions');
    expect(cpu[1][functionKey('burn')]).toBeNull();
    expect(cpu[2][functionKey('burn')]).toBeNull();
    expect(comparisonRows(snaps, ['mint'], 'read_entries')[2][functionKey('mint')]).toBeNull();
  });

  it('keeps a function called commit apart from the commit label', () => {
    const [row] = comparisonRows([snapshotAt('aaaaaaa111', [fn('commit', { cpu_instructions: 5 })])], ['commit'], 'cpu_instructions');
    expect(row.commit).toBe('aaaaaaa');
    expect(row[functionKey('commit')]).toBe(5);
  });

  it('is empty for an empty history', () => {
    expect(comparisonRows([], ['mint'], 'cpu_instructions')).toEqual([]);
  });
});

describe('chart rows carry each snapshot\'s time', () => {
  // Every chart's rows hold generated_at, so each tooltip can say when a snapshot was measured (#63).
  const snaps = [
    { ...snapshotAt('aaaaaaa111', [fn('mint'), fn('generatedAt')]), generated_at: '2026-10-01T08:00:00Z' },
    { ...snapshotAt('bbbbbbb222', [fn('mint')]), generated_at: '' },
  ];

  it('in comparison, stacked and memory rows, without becoming a series', () => {
    expect(comparisonRows(snaps, ['mint', 'generatedAt'], 'cpu_instructions').map(r => r.generatedAt)).toEqual(['2026-10-01T08:00:00Z', '']);
    expect(stackedSeries(snaps, 'cpu_instructions', false).rows.map(r => r.generatedAt)).toEqual(['2026-10-01T08:00:00Z', '']);
    expect(memoryRows(snaps, 'all').map(r => r.generatedAt)).toEqual(['2026-10-01T08:00:00Z', '']);
    // A function named generatedAt keeps its own key, so its values never overwrite the time.
    const [first, second] = comparisonRows(snaps, ['mint', 'generatedAt'], 'cpu_instructions');
    expect(first[functionKey('generatedAt')]).toBe(100);
    expect(second[functionKey('generatedAt')]).toBeNull();
    expect(stackedSeries(snaps, 'cpu_instructions', false).parts.map(p => p.key)).not.toContain('generatedAt');
  });
});

describe('stackedSeries', () => {
  const cpu = (name: string, cpu_instructions: number, extra: Partial<SnapshotFunction> = {}) => fn(name, { cpu_instructions, ...extra });
  // Seven functions: the five largest are named, the two smallest grouped.
  const seven = (scale: number) => [
    cpu('swap', 900 * scale), cpu('deposit', 600 * scale), cpu('withdraw', 500 * scale), cpu('mint', 300 * scale),
    cpu('burn', 200 * scale), cpu('claim', 60 * scale), cpu('init', 40 * scale),
  ];
  const sumOf = (row: Record<string, unknown>, keys: string[]) => keys.reduce((t, k) => t + (row[k] as number), 0);

  it('splits each known total into parts that add up to metricValue', () => {
    const snaps = [snapshotAt('aaaaaaa111', seven(1)), snapshotAt('bbbbbbb222', seven(2))];
    const { parts, rows } = stackedSeries(snaps, 'cpu_instructions', false);
    rows.forEach((row, i) => {
      expect(sumOf(row, parts.map(p => p.key))).toBe(metricValue(snaps[i], 'all', 'cpu_instructions'));
    });
  });

  it('names the largest functions and groups the rest as other', () => {
    const { parts, rows, grouped } = stackedSeries([snapshotAt('aaaaaaa111', seven(1))], 'cpu_instructions', false);
    expect(parts).toHaveLength(STACK_NAMED + 1);
    expect(parts.map(p => p.label)).toEqual(['swap', 'deposit', 'withdraw', 'mint', 'burn', 'other (2)']);
    expect(grouped).toEqual(['claim', 'init']);
    expect(rows[0][OTHER_KEY]).toBe(100);
  });

  it('shows every function on its own when the group is opened', () => {
    const { parts, grouped } = stackedSeries([snapshotAt('aaaaaaa111', seven(1))], 'cpu_instructions', true);
    expect(parts.map(p => p.label)).toEqual(['swap', 'deposit', 'withdraw', 'mint', 'burn', 'claim', 'init']);
    expect(grouped).toEqual(['claim', 'init']);
  });

  it('does not group a single leftover function', () => {
    const six = seven(1).slice(0, 6);
    const { parts, grouped } = stackedSeries([snapshotAt('aaaaaaa111', six)], 'cpu_instructions', false);
    expect(parts.map(p => p.label)).toEqual(['swap', 'deposit', 'withdraw', 'mint', 'burn', 'claim']);
    expect(grouped).toEqual([]);
  });

  it('keeps one order for every commit, set by the sum over the history', () => {
    // burn is larger than mint at the first commit only; over the history mint is larger.
    const snaps = [
      snapshotAt('aaaaaaa111', [cpu('mint', 10), cpu('burn', 50)]),
      snapshotAt('bbbbbbb222', [cpu('burn', 5), cpu('mint', 100)]),
    ];
    const { parts } = stackedSeries(snaps, 'cpu_instructions', false);
    expect(parts.map(p => p.label)).toEqual(['mint', 'burn']);
    // Ties fall back to the name, so the order does not depend on snapshot order.
    const tied = stackedSeries([snapshotAt('aaaaaaa111', [cpu('zeta', 5), cpu('alpha', 5)])], 'cpu_instructions', false);
    expect(tied.parts.map(p => p.label)).toEqual(['alpha', 'zeta']);
  });

  it('leaves a whole commit as a gap, not a partial stack, when any value is unknown', () => {
    const snaps = [
      snapshotAt('aaaaaaa111', [fn('mint', { read_entries: 3 }), fn('burn', { read_entries: 2 })]),
      snapshotAt('bbbbbbb222', [fn('mint', { read_entries: 4 }), fn('burn', { read_entries: null })]),
      snapshotAt('ccccccc333', []),
    ];
    const { parts, rows } = stackedSeries(snaps, 'read_entries', false);
    expect(metricValue(snaps[1], 'all', 'read_entries')).toBeNull();
    for (const part of parts) {
      expect(rows[1][part.key]).toBeNull();
      expect(rows[2][part.key]).toBeNull();
    }
    expect(rows[0][functionKey('mint')]).toBe(3);
    // The unknown snapshot does not count toward the order either.
    expect(parts.map(p => p.label)).toEqual(['mint', 'burn']);
  });

  it('has no part, rather than 0, for a function absent from a commit', () => {
    const snaps = [snapshotAt('aaaaaaa111', [cpu('mint', 10), cpu('old', 5)]), snapshotAt('bbbbbbb222', [cpu('mint', 12)])];
    const { rows } = stackedSeries(snaps, 'cpu_instructions', false);
    expect(rows[1][functionKey('old')]).toBeNull();
    expect(rows[1][functionKey('mint')]).toBe(12);
  });

  it('adds every entry of a repeated name, as the total does', () => {
    const snap = snapshotAt('aaaaaaa111', [cpu('mint', 10), cpu('mint', 30), cpu('burn', 5)]);
    const { rows } = stackedSeries([snap], 'cpu_instructions', false);
    expect(rows[0][functionKey('mint')]).toBe(40);
    expect((rows[0][functionKey('mint')] as number) + (rows[0][functionKey('burn')] as number)).toBe(metricValue(snap, 'all', 'cpu_instructions'));
  });

  it('keeps a real 0 as 0', () => {
    const { rows } = stackedSeries([snapshotAt('aaaaaaa111', [cpu('mint', 10), cpu('noop', 0)])], 'cpu_instructions', false);
    expect(rows[0][functionKey('noop')]).toBe(0);
  });

  it('is empty for an empty history', () => {
    expect(stackedSeries([], 'cpu_instructions', false)).toEqual({ parts: [], rows: [], grouped: [] });
  });
});

describe('change against a base', () => {
  const at = (commit: string, cpu: number, write: number, name = 'mint'): Snapshot => ({
    ...snapshot([fn(name, { cpu_instructions: cpu, write_bytes: write })]),
    commit_sha: commit,
  });
  const gap = (commit: string): Snapshot => ({ ...snapshot([]), commit_sha: commit });

  it('gives the number as well as the percentage, against the previous snapshot', () => {
    const rows = functionHistory([at('aaaaaaa1', 100, 0), at('bbbbbbb2', 150, 0)], 'mint');
    expect(rows[1].change.cpu_instructions).toBe(50);
    expect(rows[1].changePct.cpu_instructions).toBe(50);
    expect(rows[1].base.cpu_instructions).toBe(100);
    expect(rows[0].change.cpu_instructions).toBeNull();
  });

  it('has a number but no percentage for a rise from zero', () => {
    const rows = functionHistory([at('aaaaaaa1', 100, 0), at('bbbbbbb2', 100, 64)], 'mint');
    expect(rows[1].change.write_bytes).toBe(64);
    expect(rows[1].changePct.write_bytes).toBeNull();
  });

  it('shows a fall to zero as minus 100%', () => {
    const rows = functionHistory([at('aaaaaaa1', 100, 64), at('bbbbbbb2', 100, 0)], 'mint');
    expect(rows[1].change.write_bytes).toBe(-64);
    expect(rows[1].changePct.write_bytes).toBe(-100);
  });

  it('measures across a gap, and leaves a missing snapshot unknown', () => {
    const rows = functionHistory([at('aaaaaaa1', 100, 8), gap('bbbbbbb2'), at('ccccccc3', 300, 8)], 'mint');
    expect(rows[1].change.cpu_instructions).toBeNull();
    expect(rows[2].change.cpu_instructions).toBe(200);
    expect(rows[2].changePct.cpu_instructions).toBe(200);
  });

  it('keeps very large numbers exact', () => {
    const rows = functionHistory([at('aaaaaaa1', 1, 8), at('bbbbbbb2', 9_000_000_000_000, 8)], 'mint');
    expect(rows[1].change.cpu_instructions).toBe(8_999_999_999_999);
  });

  it('measures against the first snapshot, or against a chosen commit', () => {
    const snaps = [at('aaaaaaa1', 100, 8), at('bbbbbbb2', 200, 8), at('ccccccc3', 300, 8)];
    const first = functionHistory(snaps, 'mint', { kind: 'first' });
    expect(first.map(r => r.change.cpu_instructions)).toEqual([null, 100, 200]);
    const chosen = functionHistory(snaps, 'mint', { kind: 'commit', commit: 'bbbbbbb' });
    expect(chosen.map(r => r.change.cpu_instructions)).toEqual([-100, null, 100]);
    expect(chosen[0].changePct.cpu_instructions).toBe(-50);
  });

  it('has no change when the chosen commit does not contain the function', () => {
    const rows = functionHistory([at('aaaaaaa1', 100, 8), gap('bbbbbbb2'), at('ccccccc3', 300, 8)], 'mint', { kind: 'commit', commit: 'bbbbbbb' });
    expect(rows.every(r => r.change.cpu_instructions === null)).toBe(true);
    expect(functionHistory([at('aaaaaaa1', 100, 8)], 'mint', { kind: 'commit', commit: 'zzzzzzz' })[0].change.cpu_instructions).toBeNull();
  });

  it('lets the summaries follow the base', () => {
    const snaps = [at('aaaaaaa1', 100, 8), at('bbbbbbb2', 200, 8), at('ccccccc3', 300, 8)];
    expect(functionSummaries(snaps)[0].latest.change.cpu_instructions).toBe(100);
    expect(functionSummaries(snaps, { kind: 'first' })[0].latest.change.cpu_instructions).toBe(200);
  });

  it('names the largest regression with its numbers, a rise from zero before any percentage', () => {
    const before = snapshot([fn('a', { cpu_instructions: 100 }), fn('b', { cpu_instructions: 100 }), fn('c', { cpu_instructions: 0 })]);
    const after = { ...snapshot([fn('a', { cpu_instructions: 150 }), fn('b', { cpu_instructions: 300 }), fn('c', { cpu_instructions: 5 })]), commit_sha: 'next' };
    expect(largestRegression([before, after])).toEqual({ name: 'c', metric: 'cpu_instructions', before: 0, after: 5, pct: null });
    expect(largestRegression([before])).toBeNull();
  });

  it('looks at every measure, not only the CPU, and leaves out a rise within the limit', () => {
    const before = snapshot([fn('a', { cpu_instructions: 100, write_bytes: 10 }), fn('b', { cpu_instructions: 100 })]);
    const after = { ...snapshot([fn('a', { cpu_instructions: 105, write_bytes: 40 }), fn('b', { cpu_instructions: 108 })]), commit_sha: 'next' };
    expect(largestRegression([before, after])).toEqual({ name: 'a', metric: 'write_bytes', before: 10, after: 40, pct: 300 });
    const calm = { ...snapshot([fn('a', { cpu_instructions: 105, write_bytes: 10 }), fn('b', { cpu_instructions: 108 })]), commit_sha: 'next' };
    expect(largestRegression([before, calm])).toBeNull();
  });
});

describe('metricValue with functions left out of the total', () => {
  const snap = (functions: SnapshotFunction[]): Snapshot => ({ schema_version: '1.0', network: 'testnet', generated_at: '', commit_sha: 'abc1234', functions });
  const f = (name: string, cpu: number): SnapshotFunction => ({ name, fixture_id: name, cpu_instructions: cpu, memory_bytes: 0, read_bytes: 0, write_bytes: 0, pct_of_network_cap: 0 });

  it('sums only the functions that are not left out', () => {
    const s = snap([f('a', 10), f('b', 20), f('c', 30)]);
    expect(metricValue(s, 'all', 'cpu_instructions')).toBe(60);
    expect(metricValue(s, 'all', 'cpu_instructions', new Set(['b']))).toBe(40);
    expect(metricValue(s, 'all', 'cpu_instructions', new Set())).toBe(60);
  });

  it('ignores names the snapshot does not have', () => {
    expect(metricValue(snap([f('a', 10)]), 'all', 'cpu_instructions', new Set(['zzz']))).toBe(10);
  });

  it('is unknown, not 0, when every function in the snapshot is left out', () => {
    expect(metricValue(snap([f('a', 10)]), 'all', 'cpu_instructions', new Set(['a']))).toBeNull();
  });

  it('does not change one function\'s own value', () => {
    expect(metricValue(snap([f('a', 10), f('b', 20)]), 'a', 'cpu_instructions', new Set(['a']))).toBe(10);
  });

  it('still has no sum over a partial set of values', () => {
    const s = snap([f('a', 10), { ...f('b', 20), cpu_instructions: undefined as unknown as number }]);
    expect(metricValue(s, 'all', 'cpu_instructions')).toBeNull();
    expect(metricValue(s, 'all', 'cpu_instructions', new Set(['b']))).toBe(10);
  });
});

describe('withRegressionMarks', () => {
  const rows = (values: (number | null)[]): SeriesRow[] => values.map((cpu, i) => ({ commit: `c${i}`, cpu }));
  const rises = (values: (number | null)[]) => withRegressionMarks(rows(values), ['cpu']).map(row => row[riseKey('cpu')]);

  it('states the limit as 10%', () => {
    expect(REGRESSION_LIMIT_PCT).toBe(10);
  });

  it('marks a rise above the limit with its percentage and nothing else', () => {
    expect(rises([100, 125, 125, 100, 150])).toEqual([null, 25, null, null, 50]);
  });

  it('does not mark a rise of exactly the limit, as the regression card does not', () => {
    expect(rises([100, 110, 121.5])).toEqual([null, null, expect.closeTo(10.45, 1)]);
  });

  it('compares with the last known value across a gap, and never marks an unknown value', () => {
    expect(rises([100, null, 200, null])).toEqual([null, null, 100, null]);
  });

  it('does not mark a rise from 0 or from the start', () => {
    expect(rises([0, 50, 100])).toEqual([null, null, 100]);
    expect(rises([null, 50])).toEqual([null, null]);
  });

  it('marks each series on its own and leaves the rows it was given alone', () => {
    const input: SeriesRow[] = [{ commit: 'a', x: 10, y: 10 }, { commit: 'b', x: 20, y: 10 }];
    const marked = withRegressionMarks(input, ['x', 'y']);
    expect(marked[1]).toMatchObject({ [riseKey('x')]: 100, [riseKey('y')]: null });
    expect(input[1]).toEqual({ commit: 'b', x: 20, y: 10 });
  });

  it('rises in the sum of all functions, not in one function', () => {
    const points = toChartPoints([
      snapshotAt('aaaaaaa111', [fn('mint', { cpu_instructions: 100 }), fn('burn', { cpu_instructions: 100 })]),
      snapshotAt('bbbbbbb222', [fn('mint', { cpu_instructions: 150 }), fn('burn', { cpu_instructions: 40 })]),
    ], 'all');
    expect(withRegressionMarks(points, ['cpu_instructions'])[1][riseKey('cpu_instructions')]).toBeNull();
  });
});

describe('heatMapRows', () => {
  it('gives each function a cell per snapshot, telling absent, unknown, first and changed apart', () => {
    const rows = heatMapRows([
      snapshotAt('aaaaaaa111', [fn('bump', { cpu_instructions: 100 }), fn('mint', { cpu_instructions: 0 })]),
      snapshotAt('bbbbbbb222', [fn('bump', { cpu_instructions: 100 }), fn('mint', { cpu_instructions: 50 })]),
      snapshotAt('ccccccc333', [fn('mint', { cpu_instructions: 60 })]),
      snapshotAt('ddddddd444', [fn('bump', { cpu_instructions: 130 }), fn('mint'), fn('mint')]),
    ], ['bump', 'mint'], 'cpu_instructions');

    expect(rows.map(r => r.name)).toEqual(['bump', 'mint']);
    expect(rows[0].cells).toEqual([
      { kind: 'first', value: 100, changePct: null },
      { kind: 'change', value: 100, changePct: 0 },
      { kind: 'absent', value: null, changePct: null },
      // Measured from the previous measurement, across the snapshot without bump.
      { kind: 'change', value: 130, changePct: 30 },
    ]);
    expect(rows[1].cells.map(c => c.kind)).toEqual([
      'first',
      // The value before was 0: no change can be measured from it.
      'first',
      'change',
      // A repeated name has no known value.
      'unknown',
    ]);
  });

  it('marks a value core did not record as unknown, not 0', () => {
    const rows = heatMapRows([
      snapshotAt('aaaaaaa111', [fn('bump', { read_entries: 3 })]),
      snapshotAt('bbbbbbb222', [fn('bump', { read_entries: null })]),
    ], ['bump'], 'read_entries');
    expect(rows[0].cells[1]).toEqual({ kind: 'unknown', value: null, changePct: null });
  });
});

describe('functionSummaries recent rows', () => {
  it('keeps the last TREND_WINDOW measurements of each function, oldest first, without snapshots that lack it', () => {
    const snapshots = Array.from({ length: TREND_WINDOW + 5 }, (_, i) =>
      snapshotAt(`c${String(i).padStart(9, '0')}`, i === TREND_WINDOW ? [fn('other')] : [fn('bump', { cpu_instructions: 100 + i })]),
    );
    const bump = functionSummaries(snapshots).find(s => s.name === 'bump')!;
    expect(bump.recent).toHaveLength(TREND_WINDOW);
    expect(bump.recent.every(r => r.present)).toBe(true);
    expect(bump.recent.at(-1)!.values.cpu_instructions).toBe(100 + TREND_WINDOW + 4);
    expect(bump.recent[0].values.cpu_instructions).toBe(104);
  });

  it('keeps a snapshot that repeats the name, with unknown values', () => {
    const summaries = functionSummaries([
      snapshotAt('aaaaaaa111', [fn('bump', { cpu_instructions: 100 })]),
      snapshotAt('bbbbbbb222', [fn('bump'), fn('bump')]),
      snapshotAt('ccccccc333', [fn('bump', { cpu_instructions: 120 })]),
    ]);
    expect(summaries[0].recent.map(r => r.values.cpu_instructions)).toEqual([100, null, 120]);
  });
});

describe('memory', () => {
  it.each([
    [1_134_567, 1_134_567],
    // Old core wrote 0 when the RPC sent no memory: not a measurement.
    [0, null],
    [null, null],
    [Number.NaN, null],
    [-5, null],
  ])('memory_bytes %s is usable as %s', (memory, usable) => {
    expect(usableMemory(fn('bump', { memory_bytes: memory }))).toBe(usable);
  });

  it('sums all functions only when every part is known', () => {
    expect(memoryValue(snapshot([fn('a', { memory_bytes: 100 }), fn('b', { memory_bytes: 50 })]), 'all')).toBe(150);
    expect(memoryValue(snapshot([fn('a', { memory_bytes: 100 }), fn('b', { memory_bytes: 0 })]), 'all')).toBeNull();
    expect(memoryValue(snapshot([]), 'all')).toBeNull();
  });

  it('gives one function, never a missing or repeated one', () => {
    expect(memoryValue(snapshot([fn('a', { memory_bytes: 100 })]), 'a')).toBe(100);
    expect(memoryValue(snapshot([fn('a', { memory_bytes: 100 })]), 'b')).toBeNull();
    expect(memoryValue(snapshot([fn('a', { memory_bytes: 100 }), fn('a', { memory_bytes: 120 })]), 'a')).toBeNull();
  });

  it('is shown only when some snapshot has a usable value', () => {
    expect(hasUsableMemory([snapshot([fn('a', { memory_bytes: null })]), snapshot([fn('a', { memory_bytes: 0 })])])).toBe(false);
    expect(hasUsableMemory([snapshot([fn('a', { memory_bytes: null })]), snapshot([fn('a', { memory_bytes: 7 })])])).toBe(true);
    expect(hasUsableMemory([])).toBe(false);
  });

  it('gives chart rows for the selection or for compared functions', () => {
    const snapshots = [
      snapshotAt('aaaaaaa111', [fn('a', { memory_bytes: 100 }), fn('b', { memory_bytes: null })]),
      snapshotAt('bbbbbbb222', [fn('a', { memory_bytes: 110 }), fn('b', { memory_bytes: 40 })]),
    ];
    const at = '2026-10-27T12:00:00Z';
    expect(memoryRows(snapshots, 'all')).toEqual([{ commit: 'aaaaaaa', generatedAt: at, [MEMORY_KEY]: null }, { commit: 'bbbbbbb', generatedAt: at, [MEMORY_KEY]: 150 }]);
    expect(memoryRows(snapshots, ['a', 'b'])).toEqual([
      { commit: 'aaaaaaa', generatedAt: at, [functionKey('a')]: 100, [functionKey('b')]: null },
      { commit: 'bbbbbbb', generatedAt: at, [functionKey('a')]: 110, [functionKey('b')]: 40 },
    ]);
  });

  it('is in each history row, with its change since the last known value', () => {
    const rows = functionHistory([
      snapshotAt('aaaaaaa111', [fn('bump', { memory_bytes: 1_134_567 })]),
      snapshotAt('bbbbbbb222', [fn('bump', { memory_bytes: 1_150_869 })]),
      snapshotAt('ccccccc333', []),
      snapshotAt('ddddddd444', [fn('bump', { memory_bytes: 1_150_869 })]),
      snapshotAt('eeeeeee555', [fn('bump', { memory_bytes: 0 })]),
      snapshotAt('fffffff666', [fn('bump', { memory_bytes: 1_000_000 })]),
    ], 'bump');
    expect(rows.map(r => r.memory)).toEqual([1_134_567, 1_150_869, null, 1_150_869, null, 1_000_000]);
    expect(rows[0].memoryChangePct).toBeNull();
    expect(rows[1].memoryChangePct).toBeCloseTo(1.437, 2);
    // Across a snapshot without the function, as for the other metrics.
    expect(rows[3].memoryChangePct).toBe(0);
    // No change from or to an unknown value.
    expect(rows[4].memoryChangePct).toBeNull();
    expect(rows[5].memoryChangePct).toBeNull();
  });

  it('is left out of the regression check', () => {
    expect(detectRegressions([
      snapshot([fn('bump', { cpu_instructions: 100, memory_bytes: 100 })]),
      snapshot([fn('bump', { cpu_instructions: 100, memory_bytes: 500 })]),
    ]).hasRegression).toBe(false);
  });
});

describe('snapshotDetail', () => {
  const history = [
    snapshot([fn('mint', { cpu_instructions: 100 }), fn('burn')]),
    snapshot([fn('mint', { cpu_instructions: 150 }), fn('burn'), fn('burn')]),
  ];

  it('gives the metadata and every function with its change since its previous measurement', () => {
    const detail = snapshotDetail(history, 1);
    expect(detail).toMatchObject({ commit: 'abcdef0123', network: 'testnet', schemaVersion: '2.0' });
    expect(detail?.functions.map(f => f.name)).toEqual(['mint', 'burn']);
    expect(detail?.functions[0].row.values.cpu_instructions).toBe(150);
    expect(detail?.functions[0].row.changePct.cpu_instructions).toBe(50);
    // A repeated name is listed once and counts as unmeasured.
    expect(detail?.functions[1].row).toMatchObject({ present: false, repeated: true });
  });

  it('keeps missing metadata empty for the panel to show as not recorded', () => {
    const detail = snapshotDetail([{ ...snapshot([]), commit_sha: '', network: '' }], 0);
    expect(detail).toMatchObject({ commit: '', network: '', functions: [] });
  });

  it('is null outside the history', () => {
    expect(snapshotDetail(history, 2)).toBeNull();
    expect(snapshotDetail(history, -1)).toBeNull();
  });
});

describe('functionStability', () => {
  const cpuHistory = (values: number[]) => values.map((cpu, i) => snapshotAt(`commit${String(i).padStart(2, '0')}`, [fn('mint', { cpu_instructions: cpu })]));

  it('reports a function whose cost never changes', () => {
    const stability = functionStability(cpuHistory([100, 100, 100, 100]), 'mint');
    expect(stability).toMatchObject({
      metric: 'cpu_instructions',
      measurements: 4,
      changes: 3,
      changedCount: 0,
      usualAbsPct: 0,
      largestAbsPct: 0,
      enough: true,
    });
    expect(stability.latest).toMatchObject({ pct: 0, absPct: 0, changed: false, compared: 2, smaller: 0, largerThanAll: false });
  });

  it('reports how often and how much a changing cost moves, and compares the latest change', () => {
    // Changes: +10%, -10%, then +21.21% (105 to 120 is not used here: 100, 110, 99, 120).
    const stability = functionStability(cpuHistory([100, 110, 99, 120]), 'mint');
    expect(stability.changes).toBe(3);
    expect(stability.changedCount).toBe(3);
    expect(stability.usualAbsPct).toBeCloseTo(10, 5);
    expect(stability.largestAbsPct).toBeCloseTo((21 / 99) * 100, 5);
    expect(stability.latest?.pct).toBeCloseTo((21 / 99) * 100, 5);
    expect(stability.latest).toMatchObject({ compared: 2, smaller: 2, largerThanAll: true });
  });

  it('compares the latest change with at most the last STABILITY_WINDOW earlier changes', () => {
    // 22 measurements give 21 changes, the latest compared with the 20 before it.
    const values = [...Array(STABILITY_WINDOW + 1).fill(100)];
    values.push(...Array(20).fill(100));
    values[values.length - 1] = 200;
    const stability = functionStability(cpuHistory(values), 'mint');
    expect(stability.measurements).toBe(STABILITY_WINDOW + 2);
    expect(stability.changes).toBe(STABILITY_WINDOW + 1);
    expect(stability.latest).toMatchObject({ pct: 100, compared: STABILITY_WINDOW, smaller: STABILITY_WINDOW, largerThanAll: true });

    const smaller = functionStability(cpuHistory([100, 130, 100, 105]), 'mint');
    expect(smaller.latest).toMatchObject({ largerThanAll: false, compared: 2, smaller: 0 });
  });

  it('says when there are too few measurements', () => {
    expect(functionStability([], 'mint')).toMatchObject({ measurements: 0, enough: false, latest: null });
    const two = functionStability(cpuHistory([100, 110]), 'mint');
    expect(two.measurements).toBe(2);
    expect(two.measurements).toBeLessThan(MIN_STABILITY_MEASUREMENTS);
    expect(two.enough).toBe(false);
    expect(two.latest?.pct).toBeCloseTo(10, 5);
  });

  it('never mixes measurements from different networks', () => {
    const testnet = (commit: string, cpu: number) => snapshotAt(commit, [fn('mint', { cpu_instructions: cpu })]);
    const mainnet = (commit: string, cpu: number) => ({ ...snapshotAt(commit, [fn('mint', { cpu_instructions: cpu })]), network: 'mainnet' });
    // The latest measurement is on mainnet, so the testnet value of 5,000 is left out.
    const stability = functionStability([
      testnet('aaaaaaa', 100),
      mainnet('bbbbbbb', 1000),
      mainnet('ccccccc', 1100),
      mainnet('ddddddd', 1100),
    ], 'mint');
    expect(stability.measurements).toBe(3);
    expect(stability.changes).toBe(2);
    expect(stability.changedCount).toBe(1);
    expect(stability.latest).toMatchObject({ pct: 0, changed: false });
  });

  it('counts a change from 0 without a percentage, and uses the chosen metric', () => {
    const fromZero = functionStability(cpuHistory([0, 0, 100]), 'mint');
    expect(fromZero).toMatchObject({ measurements: 3, changes: 2, changedCount: 1, usualAbsPct: null, largestAbsPct: null, enough: true });
    expect(fromZero.latest).toMatchObject({ pct: null, absPct: null, changed: true, compared: 0, smaller: 0, largerThanAll: false });

    const bytes = functionStability([
      snapshotAt('aaaaaaa', [fn('mint', { cpu_instructions: 100, read_bytes: 10 })]),
      snapshotAt('bbbbbbb', [fn('mint', { cpu_instructions: 100, read_bytes: 15 })]),
      snapshotAt('ccccccc', [fn('mint', { cpu_instructions: 100, read_bytes: 15 })]),
    ], 'mint', 'read_bytes');
    expect(bytes.metric).toBe('read_bytes');
    expect(bytes.changedCount).toBe(1);
    expect(bytes.latest?.pct).toBe(0);
  });
});
