// How the network a snapshot was measured on is written on the page (#113). Testnet and mainnet
// costs are not the same thing, so the page says which one it shows.

// Network passphrases and the names core writes for them. Source: core's caps.go, networkName
// (soroban-budget-core, checked 2026-12-22), which takes the first three from the Go SDK's
// github.com/stellar/go-stellar-sdk/network constants (PublicNetworkPassphrase,
// TestNetworkPassphrase, FutureNetworkPassphrase) and the local one from the stellar/quickstart
// README. Core writes the name; a passphrase appears when another tool wrote the snapshot or core
// wrote the local passphrase before it said "local".
export const KNOWN_PASSPHRASES: Readonly<Record<string, string>> = {
  'Public Global Stellar Network ; September 2015': 'mainnet',
  'Test SDF Network ; September 2015': 'testnet',
  'Test SDF Future Network ; October 2022': 'futurenet',
  'Standalone Network ; February 2017': 'local',
};

export type NetworkKind = 'mainnet' | 'testnet' | 'futurenet' | 'local' | 'other' | 'not-recorded';

const KNOWN_NAMES: ReadonlySet<string> = new Set(['mainnet', 'testnet', 'futurenet', 'local']);

export interface NetworkLabel {
  kind: NetworkKind;
  // What the page shows: the name, a shortened passphrase, or "not recorded".
  text: string;
  // The full value as written in the snapshot, or what "not recorded" means.
  full: string;
}

// Longer values are passphrases of other networks; they are cut, and the full text stays available.
export const MAX_NETWORK_TEXT = 24;

export const NOT_RECORDED_FULL = 'not recorded: the snapshot was written before core recorded the network (empty generated_at), so its "testnet" is a placeholder';

export function shortenNetwork(value: string, max = MAX_NETWORK_TEXT): string {
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}

// Old snapshots say "testnet" whatever the network was; they have an empty generated_at (core's
// SCHEMA.md), so their network is not recorded.
export function networkLabel(snapshot: { network: string; generated_at: string }): NetworkLabel {
  const value = snapshot.network.trim();
  if (!snapshot.generated_at || !value) return { kind: 'not-recorded', text: 'not recorded', full: NOT_RECORDED_FULL };
  const named = KNOWN_PASSPHRASES[value] ?? (KNOWN_NAMES.has(value.toLowerCase()) ? value.toLowerCase() : null);
  if (named) return { kind: named as NetworkKind, text: named, full: value };
  return { kind: 'other', text: shortenNetwork(value), full: value };
}

// The network as copied or exported: the name, or the full value of another network.
export function networkExportText(label: NetworkLabel): string {
  return label.kind === 'not-recorded' ? 'not recorded' : label.kind === 'other' ? label.full : label.text;
}

export interface NetworkChange {
  from: NetworkLabel;
  to: NetworkLabel;
  // The first seven characters of the first commit on the new network ('' when not recorded).
  commit: string;
  // Index of that snapshot in the list given.
  index: number;
}

// Every place where a snapshot's network differs from the one before it, in snapshot order.
export function networkChanges(snapshots: { network: string; generated_at: string; commit_sha: string }[]): NetworkChange[] {
  const changes: NetworkChange[] = [];
  let previous: NetworkLabel | null = null;
  snapshots.forEach((snapshot, index) => {
    const label = networkLabel(snapshot);
    if (previous && previous.full !== label.full) {
      changes.push({ from: previous, to: label, commit: snapshot.commit_sha.substring(0, 7), index });
    }
    previous = label;
  });
  return changes;
}

// One sentence naming the changes, e.g. "testnet → mainnet at commit d4e5f6a".
export function networkChangeText(changes: NetworkChange[]): string {
  return changes
    .map(change => `${networkExportText(change.from)} → ${networkExportText(change.to)} at ${change.commit ? `commit ${change.commit}` : `snapshot ${change.index + 1}`}`)
    .join('; ');
}
