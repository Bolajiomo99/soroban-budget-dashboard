import { describe, expect, it } from 'vitest';
import { KNOWN_PASSPHRASES, networkChanges, networkChangeText, networkExportText, networkLabel, shortenNetwork } from './networkLabel';
import { buildChartCsv } from './export';
import { historyTable } from './tableExport';
import { functionHistory } from './metrics';
import type { Snapshot } from './api';

const at = '2026-12-01T00:00:00Z';
const OTHER = 'Example Private Consortium Network ; March 2026';

function snap(commit: string, network: string, generatedAt = at): Snapshot {
  return {
    schema_version: '2.0', network, generated_at: generatedAt, commit_sha: commit,
    functions: [{ name: 'mint', fixture_id: 'f', cpu_instructions: 100, memory_bytes: null, read_bytes: 1, write_bytes: 1, read_entries: 1, write_entries: 1, pct_of_network_cap: 0.1 }],
  };
}

describe('networkLabel', () => {
  it.each([
    ['testnet', 'testnet', 'testnet'],
    ['mainnet', 'mainnet', 'mainnet'],
    ['futurenet', 'futurenet', 'futurenet'],
    ['local', 'local', 'local'],
    ['Testnet', 'testnet', 'testnet'],
    ['Test SDF Network ; September 2015', 'testnet', 'testnet'],
    ['Public Global Stellar Network ; September 2015', 'mainnet', 'mainnet'],
    ['Test SDF Future Network ; October 2022', 'futurenet', 'futurenet'],
    ['Standalone Network ; February 2017', 'local', 'local'],
  ])('names %s as %s', (network, kind, text) => {
    expect(networkLabel(snap('a', network))).toMatchObject({ kind, text });
  });

  it('keeps the passphrase of a known network as its full text', () => {
    expect(networkLabel(snap('a', 'Test SDF Network ; September 2015')).full).toBe('Test SDF Network ; September 2015');
  });

  it('shortens an unknown passphrase and keeps the full text', () => {
    const label = networkLabel(snap('a', OTHER));
    expect(label.kind).toBe('other');
    expect(label.text).toBe('Example Private Consort…');
    expect(label.text.length).toBeLessThanOrEqual(24);
    expect(label.full).toBe(OTHER);
  });

  it('keeps a short unknown name whole', () => {
    expect(networkLabel(snap('a', 'devnet-7'))).toEqual({ kind: 'other', text: 'devnet-7', full: 'devnet-7' });
  });

  it.each([
    ['an empty generated_at (the old placeholder "testnet")', snap('dynamic', 'testnet', '')],
    ['an empty network', snap('a', '')],
    ['a blank network', snap('a', '   ')],
  ])('says "not recorded" for %s', (_name, snapshot) => {
    const label = networkLabel(snapshot);
    expect(label.kind).toBe('not-recorded');
    expect(label.text).toBe('not recorded');
    expect(networkExportText(label)).toBe('not recorded');
  });

  it('covers the four names core writes (caps.go networkName)', () => {
    expect(new Set(Object.values(KNOWN_PASSPHRASES))).toEqual(new Set(['mainnet', 'testnet', 'futurenet', 'local']));
  });
});

describe('shortenNetwork', () => {
  it('cuts at the limit with an ellipsis', () => {
    expect(shortenNetwork('abcdefghij', 5)).toBe('abcd…');
    expect(shortenNetwork('abcde', 5)).toBe('abcde');
  });
});

describe('networkChanges', () => {
  it('lists every change, including to and from "not recorded"', () => {
    const changes = networkChanges([snap('dynamic', 'testnet', ''), snap('aaaaaaa1', 'testnet'), snap('bbbbbbb1', 'testnet'), snap('ccccccc1', 'mainnet')]);
    expect(changes.map(c => [c.from.text, c.to.text, c.commit, c.index])).toEqual([
      ['not recorded', 'testnet', 'aaaaaaa', 1],
      ['testnet', 'mainnet', 'ccccccc', 3],
    ]);
    expect(networkChangeText(changes)).toBe('not recorded → testnet at commit aaaaaaa; testnet → mainnet at commit ccccccc');
  });

  it('names a snapshot without a commit by its position', () => {
    expect(networkChangeText(networkChanges([snap('a', 'testnet'), snap('', 'mainnet')]))).toBe('testnet → mainnet at snapshot 2');
  });

  it('finds no change in a history on one network', () => {
    expect(networkChanges([snap('a', 'testnet'), snap('b', 'Test SDF Network ; September 2015')]).length).toBe(1);
    expect(networkChanges([snap('a', 'testnet'), snap('b', 'testnet')])).toEqual([]);
  });

  it('gives the full passphrase of another network in exports', () => {
    expect(networkExportText(networkLabel(snap('a', OTHER)))).toBe(OTHER);
  });
});

describe('network in exports', () => {
  it('adds a network column to the chart CSV', () => {
    const csv = buildChartCsv([{ commit: 'a', cpu: 1 }, { commit: 'b', cpu: null }], [{ key: 'cpu', header: 'cpu (instructions)' }], ['testnet', 'not recorded']);
    expect(csv).toBe('commit,network,cpu (instructions)\r\na,testnet,1\r\nb,not recorded,\r\n');
  });

  it('adds a network column to a copied history only when the networks differ', () => {
    const snapshots = [snap('aaaaaaa', 'testnet'), snap('bbbbbbb', 'mainnet')];
    const rows = functionHistory(snapshots, 'mint');
    const table = historyTable('mint', rows, ['testnet', 'mainnet']);
    expect(table.columns.map(c => c.label).slice(0, 3)).toEqual(['Commit', 'Generated', 'Network']);
    expect(table.rows.map(r => r[2].text)).toEqual(['mainnet', 'testnet']);
    expect(historyTable('mint', rows, ['testnet', 'testnet']).columns.map(c => c.label)).not.toContain('Network');
  });
});
