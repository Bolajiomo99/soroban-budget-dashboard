// What was loaded, for when a chart looks strange: the source, the snapshots' period, networks
// and versions, and oddities in the history. Also as plain text, for a bug report.
import type { Snapshot, SnapshotHistory } from './api';
import { networkExportText, networkLabel } from './networkLabel';

// Commits written by core before it filled commit_sha (SCHEMA.md): not a real commit.
const UNRECORDED_COMMITS = new Set(['', 'dynamic']);
// How many examples an oddity lists before "and N more".
const EXAMPLES = 5;

const TOKEN_PATTERN = /\b(?:gh[pousr]_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+|glpat-[A-Za-z0-9_-]+)/g;
const HIDDEN = '[hidden]';

// The source with anything that could be a secret taken out: user names and passwords, every
// query and fragment value, and anything shaped like a GitHub or GitLab token. '' is the sample.
export function safeSource(source: string): string {
  if (!source) return 'Built-in sample data';
  let shown = source;
  try {
    const url = new URL(source);
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      if (url.username || url.password) {
        url.username = HIDDEN;
        url.password = '';
      }
      for (const key of [...new Set(url.searchParams.keys())]) url.searchParams.set(key, HIDDEN);
      if (url.hash) url.hash = HIDDEN;
      shown = decodeURIComponent(url.toString());
    }
  } catch {
    // Not a URL (github://, or something odd): only the token patterns below apply.
  }
  return shown.replace(TOKEN_PATTERN, HIDDEN);
}

export interface Count {
  value: string;
  snapshots: number;
}

export interface DataDetails {
  source: string;
  snapshots: number;
  // Earliest and latest measurement time, as written in the snapshots; null when none is readable.
  period: { from: string; to: string } | null;
  networks: Count[];
  schemaVersions: Count[];
  // Distinct function names in the whole history, and in the latest snapshot.
  functions: number;
  latestFunctions: number;
  oddities: string[];
}

function counts(values: string[]): Count[] {
  const map = new Map<string, number>();
  for (const v of values) map.set(v, (map.get(v) ?? 0) + 1);
  return [...map].map(([value, snapshots]) => ({ value, snapshots }));
}

function label(snapshot: Snapshot, index: number): string {
  const commit = UNRECORDED_COMMITS.has(snapshot.commit_sha) ? 'no commit' : snapshot.commit_sha.slice(0, 7);
  return `snapshot ${index + 1} (${commit})`;
}

function list(items: string[]): string {
  const shown = items.slice(0, EXAMPLES).join(', ');
  return items.length > EXAMPLES ? `${shown} and ${items.length - EXAMPLES} more` : shown;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function timeOf(snapshot: Snapshot): number | null {
  if (!snapshot.generated_at) return null;
  const t = Date.parse(snapshot.generated_at);
  return Number.isNaN(t) ? null : t;
}

export function findOddities(snapshots: Snapshot[]): string[] {
  const oddities: string[] = [];

  const times = snapshots.map(timeOf);
  const outOfOrder: string[] = [];
  let previous: { time: number; index: number } | null = null;
  times.forEach((time, i) => {
    if (time === null) return;
    if (previous && time < previous.time) {
      outOfOrder.push(`${label(snapshots[i], i)} before ${label(snapshots[previous.index], previous.index)}`);
    }
    if (!previous || time >= previous.time) previous = { time, index: i };
  });
  if (outOfOrder.length > 0) {
    oddities.push(`Out of order: ${plural(outOfOrder.length, 'snapshot was', 'snapshots were')} measured before an earlier one in the file: ${list(outOfOrder)}. Charts follow the file's order.`);
  }

  const byCommit = new Map<string, number[]>();
  snapshots.forEach((s, i) => {
    if (UNRECORDED_COMMITS.has(s.commit_sha)) return;
    byCommit.set(s.commit_sha, [...(byCommit.get(s.commit_sha) ?? []), i + 1]);
  });
  const repeatedCommits = [...byCommit].filter(([, at]) => at.length > 1).map(([commit, at]) => `${commit.slice(0, 7)} in snapshots ${at.join(', ')}`);
  if (repeatedCommits.length > 0) {
    oddities.push(`Same commit more than once: ${list(repeatedCommits)}.`);
  }

  const missingTimes = snapshots.flatMap((s, i) => (s.generated_at ? [] : [label(s, i)]));
  if (missingTimes.length > 0) {
    oddities.push(`No measurement time: ${list(missingTimes)}.`);
  }
  const unreadableTimes = snapshots.flatMap((s, i) => (s.generated_at && times[i] === null ? [`${label(s, i)}: "${s.generated_at}"`] : []));
  if (unreadableTimes.length > 0) {
    oddities.push(`Unreadable measurement time: ${list(unreadableTimes)}.`);
  }

  const missingCommits = snapshots.flatMap((s, i) => (UNRECORDED_COMMITS.has(s.commit_sha) ? [`snapshot ${i + 1}`] : []));
  if (missingCommits.length > 0) {
    oddities.push(`No commit recorded: ${list(missingCommits)}.`);
  }

  const repeatedNames = snapshots.flatMap((s, i) => {
    const seen = new Map<string, number>();
    for (const f of s.functions) seen.set(f.name, (seen.get(f.name) ?? 0) + 1);
    return [...seen].filter(([, n]) => n > 1).map(([name, n]) => `${name} ${n} times in ${label(s, i)}`);
  });
  if (repeatedNames.length > 0) {
    oddities.push(`Repeated function names: ${list(repeatedNames)}. Such a function counts as not measured in that snapshot.`);
  }

  return oddities;
}

export function dataDetails(source: string, history: SnapshotHistory): DataDetails {
  const { snapshots } = history;
  const readable = snapshots
    .map(s => ({ text: s.generated_at, time: timeOf(s) }))
    .filter((t): t is { text: string; time: number } => t.time !== null);
  const earliest = readable.reduce<typeof readable[number] | null>((a, b) => (!a || b.time < a.time ? b : a), null);
  const latest = readable.reduce<typeof readable[number] | null>((a, b) => (!a || b.time >= a.time ? b : a), null);
  return {
    source: safeSource(source),
    snapshots: snapshots.length,
    period: earliest && latest ? { from: earliest.text, to: latest.text } : null,
    // A placeholder "testnet" in a snapshot with no generated_at is not recorded (#113).
    networks: counts(snapshots.map(s => networkExportText(networkLabel(s)))),
    schemaVersions: counts(snapshots.map(s => s.schema_version)),
    functions: new Set(snapshots.flatMap(s => s.functions.map(f => f.name))).size,
    latestFunctions: new Set(snapshots.at(-1)?.functions.map(f => f.name) ?? []).size,
    oddities: findOddities(snapshots),
  };
}

export function countsText(items: Count[], total: number): string {
  return items.map(c => (items.length === 1 ? c.value : `${c.value} (${c.snapshots} of ${total})`)).join(', ');
}

// The details as plain text, to paste into a bug report.
export function detailsText(details: DataDetails): string {
  const lines = [
    'Budget Gate dashboard: loaded data',
    `Source: ${details.source}`,
    `Snapshots: ${details.snapshots}`,
    `Period: ${details.period ? `${details.period.from} to ${details.period.to}` : 'no measurement times recorded'}`,
    `Networks: ${countsText(details.networks, details.snapshots)}`,
    `Schema versions: ${countsText(details.schemaVersions, details.snapshots)}`,
    `Functions: ${details.functions} (${details.latestFunctions} in the latest snapshot)`,
    details.oddities.length === 0 ? 'Oddities: none found' : 'Oddities:',
    ...details.oddities.map(o => `- ${o}`),
  ];
  return lines.join('\n');
}
