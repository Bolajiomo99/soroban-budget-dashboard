import { describe, it, expect } from 'vitest';
import { dataDetails, detailsText, findOddities, safeSource } from './dataDetails';
import type { Snapshot, SnapshotFunction } from './api';

const fn = (name: string): SnapshotFunction => ({
  name, fixture_id: name, cpu_instructions: 100, memory_bytes: null, read_bytes: 0, write_bytes: 0, pct_of_network_cap: 0,
});
const snap = (commit: string, at: string, names: string[] = ['mint'], extra: Partial<Snapshot> = {}): Snapshot => ({
  schema_version: '2.0', network: 'testnet', generated_at: at, commit_sha: commit, functions: names.map(fn), ...extra,
});

describe('safeSource', () => {
  it.each([
    ['', 'Built-in sample data'],
    ['github://BudgetGate/budgetgate-action-test/budgetgate-history/history.json', 'github://BudgetGate/budgetgate-action-test/budgetgate-history/history.json'],
    ['https://raw.githubusercontent.com/o/r/main/history.json', 'https://raw.githubusercontent.com/o/r/main/history.json'],
    // Every query value and the fragment are hidden, whatever their names.
    ['https://raw.githubusercontent.com/o/r/main/history.json?token=GHSAT0AAAAA123', 'https://raw.githubusercontent.com/o/r/main/history.json?token=[hidden]'],
    ['https://example.com/h.json?ref=main&X-Amz-Signature=abc#frag', 'https://example.com/h.json?ref=[hidden]&X-Amz-Signature=[hidden]#[hidden]'],
    ['https://user:pass@example.com/h.json', 'https://[hidden]@example.com/h.json'],
    // Token shapes anywhere, including paths and github:// sources.
    ['https://example.com/ghp_abcdefghijklmnopqrstuvwxyz0123456789/h.json', 'https://example.com/[hidden]/h.json'],
    ['github://o/r/github_pat_11ABCDEF_xyz/history.json', 'github://o/r/[hidden]/history.json'],
  ])('%s shows as %s', (source, shown) => {
    expect(safeSource(source)).toBe(shown);
  });
});

describe('findOddities', () => {
  it('finds nothing in a tidy history', () => {
    expect(findOddities([snap('aaaaaaa', '2026-12-01T00:00:00Z'), snap('bbbbbbb', '2026-12-02T00:00:00Z')])).toEqual([]);
  });

  it('finds snapshots out of order', () => {
    const odd = findOddities([
      snap('aaaaaaa', '2026-12-02T00:00:00Z'),
      snap('bbbbbbb', '2026-12-01T00:00:00Z'),
      snap('ccccccc', '2026-12-03T00:00:00Z'),
    ]);
    expect(odd).toEqual(['Out of order: 1 snapshot was measured before an earlier one in the file: snapshot 2 (bbbbbbb) before snapshot 1 (aaaaaaa). Charts follow the file\'s order.']);
  });

  it('finds the same commit twice', () => {
    expect(findOddities([snap('aaaaaaa1', '2026-12-01T00:00:00Z'), snap('aaaaaaa1', '2026-12-02T00:00:00Z'), snap('bbbbbbb', '2026-12-03T00:00:00Z')]))
      .toEqual(['Same commit more than once: aaaaaaa in snapshots 1, 2.']);
  });

  it('finds missing and unreadable times, and missing commits', () => {
    const odd = findOddities([snap('dynamic', ''), snap('', 'yesterday'), snap('ccccccc', '2026-12-03T00:00:00Z')]);
    expect(odd).toEqual([
      'No measurement time: snapshot 1 (no commit).',
      'Unreadable measurement time: snapshot 2 (no commit): "yesterday".',
      'No commit recorded: snapshot 1, snapshot 2.',
    ]);
  });

  it('finds repeated function names', () => {
    expect(findOddities([snap('aaaaaaa', '2026-12-01T00:00:00Z', ['mint', 'mint', 'burn', 'mint'])]))
      .toEqual(['Repeated function names: mint 3 times in snapshot 1 (aaaaaaa). Such a function counts as not measured in that snapshot.']);
  });

  it('lists five examples, then how many more', () => {
    const snapshots = Array.from({ length: 8 }, (_, i) => snap(`c${i}`, ''));
    expect(findOddities(snapshots)[0]).toBe('No measurement time: snapshot 1 (c0), snapshot 2 (c1), snapshot 3 (c2), snapshot 4 (c3), snapshot 5 (c4) and 3 more.');
  });
});

describe('dataDetails', () => {
  const history = {
    snapshots: [
      snap('aaaaaaa', '2026-12-02T00:00:00Z', ['mint', 'old'], { schema_version: '1.0' }),
      snap('bbbbbbb', '2026-12-01T00:00:00Z', ['mint']),
      // No generated_at: written before core recorded the network, so its "mainnet" is not trusted (#113).
      snap('ccccccc', '', ['mint', 'burn'], { network: 'mainnet' }),
    ],
  };

  it('sums up the history', () => {
    const details = dataDetails('https://example.com/h.json?token=x', history);
    expect(details).toMatchObject({
      source: 'https://example.com/h.json?token=[hidden]',
      snapshots: 3,
      // Earliest and latest readable time, whatever the file's order.
      period: { from: '2026-12-01T00:00:00Z', to: '2026-12-02T00:00:00Z' },
      networks: [{ value: 'testnet', snapshots: 2 }, { value: 'not recorded', snapshots: 1 }],
      schemaVersions: [{ value: '1.0', snapshots: 1 }, { value: '2.0', snapshots: 2 }],
      functions: 3,
      latestFunctions: 2,
    });
    expect(details.oddities).toHaveLength(2);
  });

  it('has no period without readable times', () => {
    expect(dataDetails('', { snapshots: [snap('a', '')] }).period).toBeNull();
  });

  it('gives a text for a bug report', () => {
    expect(detailsText(dataDetails('', history))).toBe([
      'Budget Gate dashboard: loaded data',
      'Source: Built-in sample data',
      'Snapshots: 3',
      'Period: 2026-12-01T00:00:00Z to 2026-12-02T00:00:00Z',
      'Networks: testnet (2 of 3), not recorded (1 of 3)',
      'Schema versions: 1.0 (1 of 3), 2.0 (2 of 3)',
      'Functions: 3 (2 in the latest snapshot)',
      'Oddities:',
      '- Out of order: 1 snapshot was measured before an earlier one in the file: snapshot 2 (bbbbbbb) before snapshot 1 (aaaaaaa). Charts follow the file\'s order.',
      '- No measurement time: snapshot 3 (ccccccc).',
    ].join('\n'));
    expect(detailsText(dataDetails('', { snapshots: [snap('a', '2026-12-01T00:00:00Z')] }))).toContain('Networks: testnet\nSchema versions: 2.0\nFunctions: 1 (1 in the latest snapshot)\nOddities: none found');
  });
});
