import { attachHistoryOrder, orderSnapshots } from './snapshotOrder';
import { convertSourceLink, notFoundHint } from './sourceLinks';
import type { SourceLink } from './sourceLinks';
import { explainFailedRequest, loginRedirectError, watchPolicyViolations } from './fetchFailure';
import type { FailureContext } from './fetchFailure';

export interface SnapshotFunction {
  name: string;
  fixture_id: string;
  cpu_instructions: number;
  // null when the RPC did not report memory (core SCHEMA.md 2.0).
  memory_bytes: number | null;
  read_bytes: number;
  write_bytes: number;
  // null or absent in snapshots written before core counted footprint entries.
  read_entries?: number | null;
  write_entries?: number | null;
  pct_of_network_cap: number;
}

export interface Snapshot {
  schema_version: string;
  network: string;
  generated_at: string;
  commit_sha: string;
  functions: SnapshotFunction[];
}

export interface SnapshotHistory {
  snapshots: Snapshot[];
  // Only in files the dashboard saved or its test generator wrote (see historyFile.ts). Not checked
  // on load, so it can be anything.
  dashboard_note?: unknown;
}

export interface FetchInfo {
  fetchedAt: Date;
  freshUntil: Date;
}

// An index lists several histories in one project (see README, "Several histories in one project").
// A name is only a label; a path is relative to the index file and is checked before it is used.
export interface HistoryIndexEntry {
  name: string;
  path: string;
}

export interface HistoryIndex {
  // Present in the documented versioned form; a bare list has none.
  version?: 1;
  entries: HistoryIndexEntry[];
}

// One contract of an index. Loading is fault-isolated: every entry gets a state of its own, and an
// unreadable or invalid history leaves the others alone. A resolved source has no query or token.
export interface ContractLoad {
  name: string;
  path: string;
  source: string;
  status: 'ready' | 'empty' | 'rate-limited' | 'failed';
  history: SnapshotHistory | null;
  error: Error | null;
  fetchInfo: FetchInfo | null;
}

export type HistorySet =
  | { kind: 'history'; history: SnapshotHistory }
  | { kind: 'index'; index: HistoryIndex; contracts: ContractLoad[] };

// Built-in sample history, shown with a "Sample data" note until a data source URL is entered.
// Its numbers are invented examples, not measurements.
const SAMPLE_HISTORY: SnapshotHistory = {
  snapshots: [
    {
      schema_version: "1.0",
      network: "testnet",
      generated_at: "2026-08-02T12:00:00Z",
      commit_sha: "a1b2c3d",
      functions: [
        { name: "mint", fixture_id: "test1", cpu_instructions: 1000, memory_bytes: 500, read_bytes: 200, write_bytes: 100, pct_of_network_cap: 0.05 },
        { name: "transfer", fixture_id: "test2", cpu_instructions: 800, memory_bytes: 400, read_bytes: 150, write_bytes: 80, pct_of_network_cap: 0.04 }
      ]
    },
    {
      schema_version: "1.0",
      network: "testnet",
      generated_at: "2026-08-03T12:00:00Z",
      commit_sha: "b2c3d4e",
      functions: [
        { name: "mint", fixture_id: "test1", cpu_instructions: 1050, memory_bytes: 500, read_bytes: 200, write_bytes: 100, pct_of_network_cap: 0.05 },
        { name: "transfer", fixture_id: "test2", cpu_instructions: 800, memory_bytes: 400, read_bytes: 150, write_bytes: 80, pct_of_network_cap: 0.04 }
      ]
    },
    {
      schema_version: "1.0",
      network: "testnet",
      generated_at: "2026-08-04T12:00:00Z",
      commit_sha: "c3d4e5f",
      functions: [
        { name: "mint", fixture_id: "test1", cpu_instructions: 1100, memory_bytes: 550, read_bytes: 210, write_bytes: 100, pct_of_network_cap: 0.06 },
        { name: "transfer", fixture_id: "test2", cpu_instructions: 820, memory_bytes: 410, read_bytes: 150, write_bytes: 80, pct_of_network_cap: 0.04 }
      ]
    },
    {
      schema_version: "1.0",
      network: "testnet",
      generated_at: "2026-08-05T12:00:00Z",
      commit_sha: "d4e5f6g",
      functions: [
        { name: "mint", fixture_id: "test1", cpu_instructions: 1600, memory_bytes: 600, read_bytes: 210, write_bytes: 120, pct_of_network_cap: 0.08 },
        { name: "transfer", fixture_id: "test2", cpu_instructions: 1200, memory_bytes: 500, read_bytes: 200, write_bytes: 100, pct_of_network_cap: 0.06 }
      ]
    },
    {
      schema_version: "1.0",
      network: "testnet",
      generated_at: "2026-08-06T12:00:00Z",
      commit_sha: "e5f6g7h",
      functions: [
        { name: "mint", fixture_id: "test1", cpu_instructions: 1200, memory_bytes: 550, read_bytes: 200, write_bytes: 100, pct_of_network_cap: 0.06 },
        { name: "transfer", fixture_id: "test2", cpu_instructions: 820, memory_bytes: 410, read_bytes: 150, write_bytes: 80, pct_of_network_cap: 0.04 }
      ]
    }
  ]
};

// Versions of core's snapshot schema (soroban-budget-core SCHEMA.md) this
// dashboard can read. Any other version is rejected rather than guessed at.
export const SUPPORTED_SCHEMA_VERSIONS = ['1.0', '2.0'];

export class RateLimitError extends Error {
  // When the data source says requests will be accepted again, if it said.
  readonly retryAt: Date | null;

  constructor(message: string, retryAt: Date | null) {
    super(message);
    this.name = 'RateLimitError';
    this.retryAt = retryAt;
  }
}

// A history larger than this is refused while it is still loading (#110). A realistic history of
// 200 snapshots with 50 functions is about 2.2 MB (200 * 50 * ~220 bytes per function entry),
// so 10 MiB leaves room for longer names and extra fields while keeping the tab responsive.
export const MAX_HISTORY_BYTES = 10 * 1024 * 1024;
// A request that takes longer than this is cancelled by the loader and ends with a clear message (#109).
export const REQUEST_TIMEOUT_MS = 30_000;
export const MAX_HISTORY_LABEL = '10 MiB';
export const DEFAULT_HISTORY_BRANCH = 'budgetgate-history';
export const DEFAULT_HISTORY_FILE = 'history.json';

// Progress of a history download: bytes received and the total when the server sent one.
export interface LoadProgress {
  received: number;
  total: number | null;
}

export type ProgressCallback = (received: number, total: number | null) => void;

type ProgressListener = (source: string, received: number, total: number | null) => void;
const progressListeners = new Set<ProgressListener>();

// Lets the loading screen follow a history download without changing fetchSnapshotHistory's
// arguments (tests mock that function with the source alone).
export function subscribeHistoryProgress(listener: ProgressListener): () => void {
  progressListeners.add(listener);
  return () => { progressListeners.delete(listener); };
}

function reportProgress(source: string, onProgress: ProgressCallback | undefined, received: number, total: number | null): void {
  onProgress?.(received, total);
  for (const listener of progressListeners) listener(source, received, total);
}

class HistoryTooLargeError extends Error {
  constructor(decompressed = false) {
    super(decompressed
      ? `This history expands to more than the ${MAX_HISTORY_LABEL} limit (${MAX_HISTORY_BYTES.toLocaleString('en-US')} bytes) when decompressed. Use a shorter history: limit the snapshots the Budget Gate Action keeps, or start a new history file.`
      : `This history is larger than the ${MAX_HISTORY_LABEL} limit (${MAX_HISTORY_BYTES.toLocaleString('en-US')} bytes). A history of 200 snapshots with 50 functions is about 2.2 MB. Use a shorter history: limit the snapshots the Budget Gate Action keeps, or start a new history file.`);
    this.name = 'HistoryTooLargeError';
  }
}

class RepoHistoryNotFoundError extends Error {}

const INVALID_SOURCE_MESSAGE = 'Enter a GitHub repository as owner/repo or https://github.com/owner/repo, a github:// address, or an https:// address to a history.json file.';

// A GitHub repository from owner/repo or https://github.com/owner/repo. Other addresses keep
// their full form so another branch or file path still works.
export interface DataSourceResolution {
  url: string;
  shorthand: boolean;
  owner?: string;
  repo?: string;
  // Set when a page link was rewritten to the file's address (#100).
  link?: Extract<SourceLink, { kind: 'converted' }>;
}

function validRepoPart(value: string): boolean {
  return value !== '.' && value !== '..' && /^[A-Za-z0-9_.-]+$/.test(value);
}

function repoShorthandUrl(owner: string, repo: string): string {
  return `github://${owner}/${repo}/${DEFAULT_HISTORY_BRANCH}/${DEFAULT_HISTORY_FILE}`;
}

// Turns owner/repo and https://github.com/owner/repo into the github:// address of history.json on
// the budgetgate-history branch (#99). Throws a clear message for input that is neither a repository
// nor an address.
export function parseDataSource(input: string): DataSourceResolution {
  const trimmed = input.trim();
  if (trimmed === '') return { url: '', shorthand: false };
  if (trimmed.startsWith('github://')) return { url: trimmed, shorthand: false };

  if (/^https?:\/\//i.test(trimmed)) {
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      throw new Error(INVALID_SOURCE_MESSAGE);
    }
    if (url.hostname === 'github.com' || url.hostname === 'www.github.com') {
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts.length === 2) {
        const owner = decodeSegment(parts[0]);
        const repoName = decodeSegment(parts[1].replace(/\.git$/i, ''));
        if (owner && repoName && validRepoPart(owner) && validRepoPart(repoName)) {
          const repo = repoName;
          return { url: repoShorthandUrl(owner, repo), shorthand: true, owner, repo };
        }
      }
    }
    const link = convertSourceLink(trimmed);
    if (link.kind === 'unsupported') throw new Error(link.message);
    if (link.kind === 'converted') return { url: link.url, shorthand: false, link };
    return { url: trimmed, shorthand: false };
  }

  if (trimmed.includes('://')) throw new Error(INVALID_SOURCE_MESSAGE);
  const parts = trimmed.split('/');
  if (parts.length === 2 && validRepoPart(parts[0]) && validRepoPart(parts[1])) {
    const [owner, repo] = parts;
    return { url: repoShorthandUrl(owner, repo), shorthand: true, owner, repo };
  }
  throw new Error(INVALID_SOURCE_MESSAGE);
}

// The repository named in the page's own address, as in /?source=owner/repo, which 404.html links to.
// Only the owner/repo form is read: a full address could carry a token, which does not belong in a link.
export function sourceFromSearch(search: string): string {
  const source = new URLSearchParams(search).get('source')?.trim() ?? '';
  try {
    return !source.includes('://') && parseDataSource(source).shorthand ? source : '';
  } catch {
    return '';
  }
}

// The URL that fetchSnapshotHistory reads.
export function resolveDataSource(input: string): string {
  return parseDataSource(input).url;
}

type HeaderLookup = (name: string) => string | null;

// GitHub signals a rate limit with 403 or 429: x-ratelimit-remaining is 0 for
// the primary limit (x-ratelimit-reset is the reset time in epoch seconds), and
// a secondary limit says so in the message, sometimes with retry-after seconds.
// Any other 403 is not a rate limit.
export function rateLimitFrom(status: number, header: HeaderLookup, message: string, now = Date.now()): RateLimitError | null {
  if (status !== 403 && status !== 429) return null;
  const text = `The data source is rate-limiting requests (HTTP ${status}).`;
  const reset = Number(header('x-ratelimit-reset'));
  if (header('x-ratelimit-remaining') === '0' && reset > 0) {
    return new RateLimitError(text, new Date(reset * 1000));
  }
  const retryAfter = Number(header('retry-after'));
  if (retryAfter > 0) {
    return new RateLimitError(text, new Date(now + retryAfter * 1000));
  }
  if (status === 429 || /rate limit/i.test(message)) {
    return new RateLimitError(text, null);
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const REQUIRED_FUNCTION_NUMBERS = [
  'cpu_instructions',
  'read_bytes',
  'write_bytes',
  'pct_of_network_cap',
] as const;

const OPTIONAL_FUNCTION_NUMBERS = [
  'read_entries',
  'write_entries',
] as const;

function isValidNonNegativeFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function validateFunctionEntry(
  fn: unknown,
  snapshotLabel: string,
  index: number,
): void {
  if (!isRecord(fn)) {
    throw new Error(`${snapshotLabel}, function ${index + 1} is not an object.`);
  }
  if (typeof fn.name !== 'string' || fn.name.trim() === '') {
    throw new Error(`${snapshotLabel}, function ${index + 1} has invalid "name": expected a non-empty string.`);
  }
  const fnLabel = `${snapshotLabel}, function "${fn.name}"`;

  if (fn.fixture_id !== undefined && typeof fn.fixture_id !== 'string') {
    throw new Error(`${fnLabel} has invalid "fixture_id": expected a string.`);
  }

  for (const field of REQUIRED_FUNCTION_NUMBERS) {
    if (!isValidNonNegativeFinite(fn[field])) {
      throw new Error(`${fnLabel} has invalid "${field}": expected a finite non-negative number.`);
    }
  }

  if (fn.memory_bytes !== null && !isValidNonNegativeFinite(fn.memory_bytes)) {
    throw new Error(`${fnLabel} has invalid "memory_bytes": expected a finite non-negative number or null.`);
  }

  for (const field of OPTIONAL_FUNCTION_NUMBERS) {
    const value = fn[field];
    if (value !== undefined && value !== null && !isValidNonNegativeFinite(value)) {
      throw new Error(`${fnLabel} has invalid "${field}": expected a finite non-negative number, null, or undefined.`);
    }
  }
}

function checkSnapshot(snapshot: unknown, i: number): asserts snapshot is Snapshot {
  const supported = SUPPORTED_SCHEMA_VERSIONS.join(', ');
  if (!isRecord(snapshot)) {
    throw new Error(`Snapshot ${i + 1} is not an object.`);
  }
  const commit = typeof snapshot.commit_sha === 'string' && snapshot.commit_sha !== ''
    ? ` (commit ${snapshot.commit_sha.substring(0, 7)})`
    : '';
  const snapshotLabel = `Snapshot ${i + 1}${commit}`;
  const version = snapshot.schema_version;
  if (typeof version !== 'string' || version === '') {
    throw new Error(`${snapshotLabel} has no schema_version. Supported versions: ${supported}.`);
  }
  if (!SUPPORTED_SCHEMA_VERSIONS.includes(version)) {
    throw new Error(`${snapshotLabel} has schema_version "${version}", which this dashboard does not support. Supported versions: ${supported}.`);
  }
  if (typeof snapshot.commit_sha !== 'string') {
    throw new Error(`${snapshotLabel} has invalid "commit_sha": expected a string.`);
  }
  if (typeof snapshot.generated_at !== 'string') {
    throw new Error(`${snapshotLabel} has invalid "generated_at": expected a string.`);
  }
  if (!Array.isArray(snapshot.functions)) {
    throw new Error(`${snapshotLabel} has no "functions" array.`);
  }
  snapshot.functions.forEach((fn: unknown, j: number) => {
    validateFunctionEntry(fn, snapshotLabel, j);
  });
}

// Checks the history's shape, every snapshot's schema_version and metadata, and
// every function entry before any field is used. Accepts a history object, a single snapshot, or a list of
// snapshots. Snapshots are put in time order only when every generated_at is valid; otherwise
// the file's order is kept. A repeated commit keeps its last copy (see orderSnapshots).
export function parseHistory(data: unknown): SnapshotHistory {
  if (isRecord(data) && Array.isArray(data.snapshots)) {
    data.snapshots.forEach(checkSnapshot);
    // The checks above cover what the dashboard relies on before reading fields.
    const original = data as unknown as SnapshotHistory;
    const { snapshots, order } = orderSnapshots(original.snapshots);
    const history = snapshots.length === original.snapshots.length && snapshots.every((snapshot, i) => snapshot === original.snapshots[i])
      ? original
      : { ...original, snapshots };
    attachHistoryOrder(history, order);
    return history;
  }
  if (Array.isArray(data)) {
    data.forEach(checkSnapshot);
    const { snapshots, order } = orderSnapshots(data as Snapshot[]);
    const history: SnapshotHistory = { snapshots };
    attachHistoryOrder(history, order);
    return history;
  }
  if (isRecord(data) && !('snapshots' in data) && ('schema_version' in data || 'functions' in data)) {
    checkSnapshot(data, 0);
    const history: SnapshotHistory = { snapshots: [data] };
    attachHistoryOrder(history, orderSnapshots([data]).order);
    return history;
  }
  throw new Error('The data source is not a snapshot history: expected an object with a "snapshots" array, a single snapshot, or a list of snapshots.');
}

// Reads a history from text already held in the page (a local file): the same JSON check and the
// same parseHistory checks and messages as a loaded source. Nothing is fetched or uploaded.
export function parseHistoryText(text: string): SnapshotHistory {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('The data source did not return JSON. Check that the URL points to a history or snapshot JSON file.');
  }
  return parseHistory(data);
}

// Reads a snapshot file written by core's --output-json. This is local only: the file's text has
// already been read in the browser, and nothing here fetches or sends it anywhere. A local snapshot
// is one snapshot object, not a history wrapper or a list. Values the file does not report stay
// null; none is replaced with 0.
export function parseLocalSnapshot(text: string, historyNetwork?: string): Snapshot {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Local snapshot: the file is not JSON.');
  }
  if (!isRecord(data) || Array.isArray(data) || 'snapshots' in data || !('schema_version' in data) || !('functions' in data)) {
    throw new Error('Local snapshot: expected one snapshot object written by --output-json, with "schema_version" and "functions".');
  }
  let snapshot: Snapshot;
  try {
    snapshot = parseHistory(data).snapshots[0];
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Local snapshot: ${message}`);
  }
  if (historyNetwork !== undefined && snapshot.network !== historyNetwork) {
    const local = snapshot.network || 'an unnamed network';
    const history = historyNetwork || 'an unnamed network';
    throw new Error(`Local snapshot was measured on ${local}, but the loaded history is on ${history}. Costs on different networks are not comparable.`);
  }
  return snapshot;
}

// The reason in a GitHub error response, with its documentation link when there is one.
function githubErrorMessage(body: string): string {
  try {
    const data: unknown = JSON.parse(body);
    if (isRecord(data) && typeof data.message === 'string') {
      return typeof data.documentation_url === 'string' ? `${data.message} - ${data.documentation_url}` : data.message;
    }
  } catch {
    // Not JSON: the body is the message.
  }
  return body;
}

export interface GithubRepo {
  owner: string;
  repo: string;
}

function decodeSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

// The GitHub repository a data source points to, for the two documented GitHub forms:
// github://owner/repo/ref/path and https://raw.githubusercontent.com/owner/repo/ref/path.
// Any other source has no repository to link to, so it returns null; a repo is never guessed.
export function githubRepoFromUrl(dataSourceUrl: string): GithubRepo | null {
  if (!dataSourceUrl) return null;
  try {
    const parsed = parseDataSource(dataSourceUrl);
    if (parsed.owner && parsed.repo) return { owner: parsed.owner, repo: parsed.repo };
  } catch {
    // Not a shorthand or repository page: check the full GitHub forms below.
  }
  if (dataSourceUrl.startsWith('github://')) {
    const parts = dataSourceUrl.slice('github://'.length).split('/');
    if (parts.length < 4 || parts[0] === '' || parts[1] === '') return null;
    const owner = decodeSegment(parts[0]);
    const repo = decodeSegment(parts[1]);
    return owner && repo ? { owner, repo } : null;
  }
  let url: URL;
  try {
    url = new URL(dataSourceUrl);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.hostname !== 'raw.githubusercontent.com') return null;
  const parts = url.pathname.split('/').slice(1);
  if (parts.length < 4 || parts[0] === '' || parts[1] === '') return null;
  const owner = decodeSegment(parts[0]);
  const repo = decodeSegment(parts[1]);
  return owner && repo ? { owner, repo } : null;
}

// Gzip is detected from these bytes, not from a .gz file name: a server may decompress a file on
// the fly, and a compressed file may be served under any name (#145).
const GZIP_MAGIC = [0x1f, 0x8b] as const;

function isGzip(prefix: number[]): boolean {
  return prefix[0] === GZIP_MAGIC[0] && prefix[1] === GZIP_MAGIC[1];
}

function joinBytes(chunks: Uint8Array[], total: number): Uint8Array<ArrayBuffer> {
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return joined;
}

// Decompresses with the browser's own DecompressionStream, without a library. The output is read
// in chunks so a damaged file or a gzip bomb is stopped before the whole result is held in memory.
async function decompressGzip(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot read compressed histories because it does not support DecompressionStream. Use a recent browser, or open an uncompressed history.json file.');
  }
  const source = new ReadableStream({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    reader = source.pipeThrough(new DecompressionStream('gzip')).getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_HISTORY_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new HistoryTooLargeError(true);
      }
      chunks.push(value);
    }
  } catch (error: unknown) {
    if (error instanceof HistoryTooLargeError) throw error;
    throw new Error('The compressed history is damaged or is not valid gzip data. Check the file and try again.');
  } finally {
    reader?.releaseLock();
  }
  return new TextDecoder().decode(joinBytes(chunks, total));
}

// Reads a response as text while keeping at most MAX_HISTORY_BYTES of raw and decompressed data in
// memory. The read stops as soon as a chunk crosses the limit, also when the server sent no
// content-length (#110). Plain JSON is decoded as it arrives; gzip is detected from its first two
// bytes and decompressed before the usual JSON check.
async function readTextLimited(source: string, response: Response, onProgress?: ProgressCallback): Promise<string> {
  const declaredHeader = response.headers.get('content-length');
  const declared = declaredHeader !== null && /^\d+$/.test(declaredHeader) ? Number(declaredHeader) : null;
  if (declared !== null && declared > MAX_HISTORY_BYTES) throw new HistoryTooLargeError();

  if (!response.body) {
    const text = await response.text();
    const received = new TextEncoder().encode(text).byteLength;
    if (received > MAX_HISTORY_BYTES) throw new HistoryTooLargeError();
    reportProgress(source, onProgress, received, received);
    return text;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  const magic: number[] = [];
  let received = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > MAX_HISTORY_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new HistoryTooLargeError();
      }
      chunks.push(value);
      if (magic.length < GZIP_MAGIC.length) {
        for (const byte of value) {
          magic.push(byte);
          if (magic.length === GZIP_MAGIC.length) break;
        }
      }
      reportProgress(source, onProgress, received, declared);
    }
  } finally {
    reader.releaseLock();
  }
  if (isGzip(magic)) return decompressGzip(joinBytes(chunks, received));

  const decoder = new TextDecoder();
  let text = '';
  for (const chunk of chunks) text += decoder.decode(chunk, { stream: true });
  return text + decoder.decode();
}

// The Contents API address of a file. Each name is encoded, so one with a space, "#" or "?" works.
function contentsUrl(owner: string, repo: string, ref: string, path: string): string {
  const [o, r, p, q] = [owner, repo, path, ref].map(encodeURIComponent);
  return `https://api.github.com/repos/${o}/${r}/contents/${p}?ref=${q}`;
}

// A github:// read costs one of the 60 unauthenticated requests per hour, even when GitHub
// answers 304 Not Modified (checked 2026-10-28), so a result is reused for as long as the
// response's Cache-Control max-age says it is fresh (60 s on the Contents API), not asked again.
interface GithubCacheEntry {
  data: unknown;
  fetchedAt: number;
  freshUntil: number;
}

const githubCache = new Map<string, GithubCacheEntry>();

// Seconds a response may be reused, from its Cache-Control header; 0 when it may not be.
export function maxAgeSeconds(cacheControl: string | null | undefined): number {
  if (!cacheControl || /no-store|no-cache/i.test(cacheControl)) return 0;
  const match = /(?:^|[,\s])max-age=(\d+)/i.exec(cacheControl);
  return match ? Number(match[1]) : 0;
}

// When a github:// URL was last fetched, and until when that result is reused.
export function githubFetchInfo(dataSourceUrl: string): { fetchedAt: Date; freshUntil: Date } | null {
  let key = dataSourceUrl;
  try {
    key = resolveDataSource(dataSourceUrl);
  } catch {
    // Keep the given key; an invalid source has nothing cached.
  }
  const entry = githubCache.get(key);
  return entry ? { fetchedAt: new Date(entry.fetchedAt), freshUntil: new Date(entry.freshUntil) } : null;
}

export function clearGithubCache(): void {
  githubCache.clear();
  githubTagCache.clear();
}

export interface GithubTag {
  name: string;
  commit: string;
}

interface GithubTagCacheEntry {
  tags: GithubTag[];
  fetchedAt: number;
  freshUntil: number;
}

const githubTagCache = new Map<string, GithubTagCacheEntry>();

// Lists a repository's tags with their commit SHAs. Only called when the reader asks for release
// markers, since an unauthenticated GitHub request costs one of 60 an hour. The result is kept
// for as long as the response's Cache-Control max-age says it is fresh (#137).
export async function fetchGithubTags(owner: string, repo: string, now: () => number = Date.now): Promise<GithubTag[]> {
  const key = `${owner}/${repo}`;
  const cached = githubTagCache.get(key);
  if (cached && now() < cached.freshUntil) return cached.tags;

  let response: Response;
  try {
    response = await fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/tags?per_page=100`, {
      headers: { Accept: 'application/vnd.github+json' },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not load release tags: ${message}`);
  }
  const body = await response.text();
  if (!response.ok) {
    const message = githubErrorMessage(body);
    throw rateLimitFrom(response.status, name => response.headers.get(name), message)
      ?? new Error(`Could not load release tags: ${message}`);
  }

  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    throw new Error('GitHub did not return a JSON list of release tags.');
  }
  if (!Array.isArray(data)) throw new Error('GitHub did not return a JSON list of release tags.');
  const tags: GithubTag[] = data.flatMap(item => {
    if (isRecord(item) && typeof item.name === 'string' && isRecord(item.commit) && typeof item.commit.sha === 'string') {
      return [{ name: item.name, commit: item.commit.sha }];
    }
    return [];
  });
  const fetchedAt = now();
  githubTagCache.set(key, { tags, fetchedAt, freshUntil: fetchedAt + maxAgeSeconds(response.headers.get('cache-control')) * 1000 });
  return tags;
}

// A URL that serves a web page or another file instead of JSON would otherwise surface the
// parser's own message ("Unexpected token '<'"), which does not say what to fix.
function parseJson(text: string, contentType?: string | null): unknown {
  try {
    return JSON.parse(text);
  } catch {
    if (/^\s*text\/html\b/i.test(contentType ?? '')) {
      throw new Error('The data source did not return JSON. It answered with a web page (HTML): check that the address points to the history.json file itself, not to a page that shows it.');
    }
    throw new Error('The data source did not return JSON. Check that the URL points to a history or snapshot JSON file.');
  }
}

function browserOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

function failureContext(address: string, error: unknown, policyBlocked: boolean): FailureContext {
  const cause = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return {
    address,
    cause,
    online: browserOnline(),
    policyBlocked,
    pageOrigin: typeof location === 'undefined' ? '' : location.origin,
    userAgent: typeof navigator === 'undefined' ? undefined : navigator.userAgent,
  };
}

interface SourceRead {
  data: unknown;
  fetchedAt: number;
  freshUntil: number;
}

async function readSourceJson(dataSourceUrl: string, now: () => number, onProgress?: ProgressCallback, signal?: AbortSignal): Promise<SourceRead> {
  const resolved = parseDataSource(dataSourceUrl);
  // Handle GitHub API integration
  // Expected format: github://owner/repo/branch/path/to/history.json
  if (resolved.url.startsWith('github://')) {
    const parts = resolved.url.replace('github://', '').split('/');
    if (parts.length >= 4) {
      const owner = parts[0];
      const repo = parts[1];
      const ref = parts[2];
      const path = parts.slice(3).join('/');

      const cached = githubCache.get(resolved.url);
      if (cached && now() < cached.freshUntil) {
        return { data: cached.data, fetchedAt: cached.fetchedAt, freshUntil: cached.freshUntil };
      }

      let content: string;
      let cacheControl: string | null;
      try {
        // The raw media type returns the file itself. The default JSON response leaves `content`
        // empty for files over 1 MB, which a long history of a contract with many functions
        // reaches (checked 2026-10-28).
        const response = await fetch(contentsUrl(owner, repo, ref, path), {
          headers: { Accept: 'application/vnd.github.v3.raw' },
          ...(signal ? { signal } : {}),
        });
        if (!response.ok) {
          const message = githubErrorMessage(await response.text());
          const rateLimit = rateLimitFrom(response.status, name => response.headers.get(name), message);
          if (rateLimit) throw rateLimit;
          if (resolved.shorthand && response.status === 404) {
            throw new RepoHistoryNotFoundError(
              `No ${DEFAULT_HISTORY_FILE} was found in ${owner}/${repo} on branch "${DEFAULT_HISTORY_BRANCH}". The Budget Gate Action writes this file there when history-branch is ${DEFAULT_HISTORY_BRANCH}: run the Action on that repository to create the branch and file, or use github://${owner}/${repo}/<branch>/<path> for another branch or path.`,
            );
          }
          throw new Error(message);
        }
        // A file arrives with the raw media type; a directory still arrives as its JSON listing.
        if (/^application\/json\b/i.test(response.headers.get('content-type') ?? '')) {
          throw new Error('Not a valid file');
        }
        cacheControl = response.headers.get('cache-control');
        content = await readTextLimited(resolved.url, response, onProgress);
      } catch (error: unknown) {
        if (signal?.aborted) throw error;
        if (error instanceof RateLimitError || error instanceof RepoHistoryNotFoundError) throw error;
        // Only a request the browser stopped is a TypeError; being offline is then the one cause it reports.
        if (error instanceof TypeError && !browserOnline()) throw explainFailedRequest(failureContext(contentsUrl(owner, repo, ref, path), error, false));
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`GitHub API fetch failed: ${message}`);
      }
      const data = parseJson(content);
      const fetchedAt = now();
      return { data, fetchedAt, freshUntil: fetchedAt + maxAgeSeconds(cacheControl) * 1000 };
    } else {
      throw new Error('Invalid github:// URL format. Expected github://owner/repo/branch/path');
    }
  }

  // Standard fetch for normal URLs. A request the browser stops gives a bare TypeError; the
  // reason is worked out as far as the browser allows (#107).
  const policy = watchPolicyViolations(resolved.url);
  let response: Response;
  try {
    response = await fetch(resolved.url, signal ? { signal } : undefined);
  } catch (error: unknown) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    const blocked = await policy.blocked();
    throw explainFailedRequest(failureContext(resolved.url, error, blocked));
  } finally {
    policy.stop();
  }
  if (!response.ok) {
    const rateLimit = rateLimitFrom(response.status, name => response.headers.get(name), response.statusText);
    if (rateLimit) throw rateLimit;
    // HTTP/2 responses have no status text, so the status code is always shown.
    const status = response.statusText ? `HTTP ${response.status} ${response.statusText}` : `HTTP ${response.status}`;
    const hint = response.status === 404 ? notFoundHint(resolved.url) : null;
    throw new Error(`Failed to fetch history: ${status}${hint ? `. ${hint}` : ''}`);
  }
  const contentType = response.headers.get('content-type');
  const text = await readTextLimited(resolved.url, response, onProgress);
  // A redirect that ends on a web page is what a sign-in page looks like.
  if (response.redirected && /^\s*text\/html\b/i.test(contentType ?? '')) {
    let isJson = true;
    try {
      JSON.parse(text);
    } catch {
      isJson = false;
    }
    if (!isJson) {
      throw loginRedirectError({ ...failureContext(resolved.url, new Error('redirected to a web page'), false), finalAddress: response.url, contentType: contentType ?? '' });
    }
  }
  return { data: parseJson(text, contentType), fetchedAt: now(), freshUntil: 0 };
}

function keepGithubResult(dataSourceUrl: string, read: SourceRead, data: unknown): void {
  const resolved = parseDataSource(dataSourceUrl);
  if (!resolved.url.startsWith('github://')) return;
  githubCache.set(resolved.url, { data, fetchedAt: read.fetchedAt, freshUntil: read.freshUntil });
}

export async function fetchSnapshotHistory(dataSourceUrl?: string, now: () => number = Date.now, onProgress?: ProgressCallback, signal?: AbortSignal): Promise<SnapshotHistory> {
  const resolved = parseDataSource(dataSourceUrl ?? '');
  if (!resolved.url) {
    // No data source yet: show the sample history (the page labels it as sample data)
    return parseHistory(SAMPLE_HISTORY);
  }

  const read = await readSourceJson(dataSourceUrl ?? '', now, onProgress, signal);
  const history = parseHistory(read.data);
  keepGithubResult(dataSourceUrl ?? '', read, history);
  return history;
}

// A source is an index when its file name is index.json (with or without a query or fragment).
// The body still decides: a history served under that name keeps working as a history.
export function isIndexSource(dataSourceUrl: string): boolean {
  if (!dataSourceUrl) return false;
  let name: string;
  if (dataSourceUrl.startsWith('github://')) {
    name = dataSourceUrl.slice('github://'.length).split(/[/?#]/).filter(Boolean).pop() ?? '';
  } else {
    try {
      name = new URL(dataSourceUrl).pathname.split('/').filter(Boolean).pop() ?? '';
    } catch {
      name = dataSourceUrl.split(/[?#]/)[0].split('/').filter(Boolean).pop() ?? '';
    }
  }
  try {
    name = decodeURIComponent(name);
  } catch {
    // A name that cannot be decoded cannot be index.json either.
  }
  return name.toLowerCase() === 'index.json';
}

function isIndexEntry(value: unknown): value is HistoryIndexEntry {
  return isRecord(value)
    && typeof value.name === 'string' && value.name.trim() !== ''
    && typeof value.path === 'string' && value.path.trim() !== '';
}

function indexEntries(entries: unknown[]): HistoryIndex {
  if (!entries.every(isIndexEntry)) {
    throw new Error('index.json: every entry needs a non-empty "name" and "path".');
  }
  return { entries: entries.map(entry => ({ name: entry.name, path: entry.path })) };
}

// Accepts the two documented forms: a list of entries, or { version: 1, entries: [...] }. A plain
// list is not an index when it is empty or holds snapshots, so those stay valid histories.
export function parseHistoryIndex(data: unknown): HistoryIndex | null {
  if (Array.isArray(data)) {
    // An empty list is a valid empty history, and a list of snapshots is a history. A list whose
    // items look like entries is meant as an index, so a missing name or path is an error here.
    return data.length > 0 && data.every(item => isRecord(item) && ('name' in item || 'path' in item))
      ? indexEntries(data)
      : null;
  }
  if (isRecord(data) && Array.isArray(data.entries)) {
    if (data.version !== 1) {
      throw new Error(`index.json has version ${typeof data.version === 'string' ? `"${data.version}"` : String(data.version)}; this dashboard supports version 1.`);
    }
    return { version: 1, ...indexEntries(data.entries) };
  }
  return null;
}

const PATH_SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const PATH_PUNCTUATION = /[\\?#]/;
const BAD_PATH = 'index.json: expected a relative file path inside the index directory.';

// Checks a path as written and after decoding, so %2e%2e%2f and %5c cannot slip through. A scheme,
// a backslash, a query, a fragment or a control character is never a relative file path here.
function checkPathText(path: string): void {
  const control = Array.from(path).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
  if (!path || control || PATH_PUNCTUATION.test(path) || PATH_SCHEME.test(path) || path.startsWith('/')) {
    throw new Error(BAD_PATH);
  }
}

function decodedPathPart(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    throw new Error(BAD_PATH);
  }
}

// Resolves an entry's relative path against the index file's directory, without ever leaving it.
// For an https:// index the browser resolves the URL and the result must keep the same origin and
// stay under the index's directory. A github:// index has no URL resolver, so its directory parts
// are counted and any ".." that goes above them is refused.
export function resolveIndexEntryPath(dataSourceUrl: string, path: string): string {
  if (typeof path !== 'string' || !path.trim()) throw new Error(BAD_PATH);
  checkPathText(path);
  const parts = path.split('/').map(decodedPathPart);
  for (const part of parts) {
    checkPathText(part);
    // An encoded slash (%2f) inside one segment is never part of a file name here.
    if (part.includes('/')) throw new Error(BAD_PATH);
  }

  if (dataSourceUrl.startsWith('github://')) {
    const sourceParts = dataSourceUrl.slice('github://'.length).split('/');
    if (sourceParts.length < 4) throw new Error('Invalid github:// index URL. Expected github://owner/repo/branch/dir/index.json');
    const [owner, repo, ref] = sourceParts;
    const dir = sourceParts.slice(3, -1).map(decodedPathPart);
    const joined = [...dir];
    for (const part of parts) {
      if (part === '.') continue;
      if (part === '..') {
        if (joined.length <= dir.length) throw new Error(BAD_PATH);
        joined.pop();
      } else {
        joined.push(part);
      }
    }
    if (joined.length === dir.length) throw new Error(BAD_PATH);
    return `github://${owner}/${repo}/${ref}/${joined.join('/')}`;
  }

  // A relative source (as used by the self-hosted container) resolves against the page itself.
  const base = new URL(dataSourceUrl, typeof location === 'undefined' ? 'http://localhost/' : location.href);
  const baseDir = base.pathname.slice(0, base.pathname.lastIndexOf('/') + 1);
  const resolved = new URL(path, base);
  if (resolved.origin !== base.origin || resolved.protocol !== base.protocol || !resolved.pathname.startsWith(baseDir)) {
    throw new Error(BAD_PATH);
  }
  if (resolved.pathname === baseDir) throw new Error(BAD_PATH);
  return resolved.href;
}

function contractLoad(name: string, path: string, outcome: PromiseSettledResult<{ source: string; history: SnapshotHistory }>): ContractLoad {
  if (outcome.status === 'fulfilled') {
    const { source, history } = outcome.value;
    const ready = history.snapshots.length > 0;
    return {
      name,
      path,
      source,
      status: ready ? 'ready' : 'empty',
      history: ready ? history : null,
      error: null,
      fetchInfo: source.startsWith('github://') ? githubFetchInfo(source) : null,
    };
  }
  const reason: unknown = outcome.reason;
  return {
    name,
    path,
    // The path may have failed before it was resolved; never put a bad address in the UI.
    source: '',
    status: reason instanceof RateLimitError ? 'rate-limited' : 'failed',
    history: null,
    error: reason instanceof Error ? reason : new Error(String(reason)),
    fetchInfo: null,
  };
}

// Loads a source: a single history as before, or an index whose entries are each fetched on their
// own. Promise.allSettled keeps one damaged, unreadable or unsafe history from hiding the others.
export async function fetchHistorySet(dataSourceUrl?: string, now: () => number = Date.now, signal?: AbortSignal): Promise<HistorySet> {
  if (!dataSourceUrl || !isIndexSource(dataSourceUrl)) {
    return { kind: 'history', history: await fetchSnapshotHistory(dataSourceUrl, now, undefined, signal) };
  }

  const read = await readSourceJson(dataSourceUrl, now, undefined, signal);
  const index = parseHistoryIndex(read.data);
  if (!index) {
    // A history called index.json is still a history; the name alone never invents entries.
    const history = parseHistory(read.data);
    keepGithubResult(dataSourceUrl, read, history);
    return { kind: 'history', history };
  }
  keepGithubResult(dataSourceUrl, read, read.data);

  const settled = await Promise.allSettled(index.entries.map(async entry => {
    const source = resolveIndexEntryPath(dataSourceUrl, entry.path);
    return { source, history: await fetchSnapshotHistory(source, now, undefined, signal) };
  }));
  return {
    kind: 'index',
    index,
    contracts: settled.map((outcome, i) => contractLoad(index.entries[i].name, index.entries[i].path, outcome)),
  };
}
