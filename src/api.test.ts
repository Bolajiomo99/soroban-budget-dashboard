import { describe, it, expect, vi, afterEach } from 'vitest';
import { clearGithubCache, fetchGithubTags, fetchHistorySet, fetchSnapshotHistory, githubFetchInfo, githubRepoFromUrl, isIndexSource, MAX_HISTORY_BYTES, maxAgeSeconds, parseDataSource, parseHistory, parseHistoryIndex, parseHistoryText, parseLocalSnapshot, rateLimitFrom, RateLimitError, resolveDataSource, resolveIndexEntryPath, subscribeHistoryProgress } from './api';
import { historyOrderInfo } from './snapshotOrder';

// Stands in for the network on github:// reads; a response body can be read only once, so each
// call gets a new Response.
const githubFetch = vi.fn<typeof fetch>();

function githubResponds(body: string | Uint8Array<ArrayBuffer>, headers: Record<string, string> = {}, status = 200) {
  vi.stubGlobal('fetch', githubFetch);
  const init = { status, headers: { 'content-type': 'application/vnd.github.v3.raw; charset=utf-8', ...headers } };
  githubFetch.mockImplementation(async () => typeof body === 'string' ? new Response(body, init) : bytesResponse(body, init));
}

function bytesResponse(bytes: Uint8Array<ArrayBuffer>, init?: ResponseInit): Response {
  return new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  }), init);
}

// Makes real gzip bytes with the browser's own compressor, so the tests need no extra dependency.
async function gzip(body: string | Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  const raw = typeof body === 'string' ? new TextEncoder().encode(body) : new Uint8Array(body);
  const source = new ReadableStream({
    start(controller) {
      controller.enqueue(raw);
      controller.close();
    },
  });
  const compressed = source.pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(compressed).arrayBuffer());
}

function headers(values: Record<string, string | undefined>) {
  return (name: string) => values[name] ?? null;
}

function snapshot(version: unknown, extra: Record<string, unknown> = {}) {
  return { schema_version: version, network: 'testnet', generated_at: '', commit_sha: 'abcdef0123', functions: [], ...extra };
}

function validFn(extra: Record<string, unknown> = {}) {
  return {
    name: 'mint',
    fixture_id: 'test1',
    cpu_instructions: 1000,
    memory_bytes: 500,
    read_bytes: 200,
    write_bytes: 100,
    pct_of_network_cap: 0.05,
    ...extra,
  };
}

describe('parseHistory', () => {
  it.each([
    { name: 'accepts a history with schema 1.0', data: { snapshots: [snapshot('1.0')] } },
    { name: 'accepts a history with schema 2.0', data: { snapshots: [snapshot('2.0')] } },
    { name: 'accepts schema 1.0', data: { snapshots: [snapshot('1.0', { functions: [validFn({ memory_bytes: 0 })] })] } },
    { name: 'accepts schema 2.0 with null memory_bytes and omitted entry counts', data: { snapshots: [snapshot('2.0', { functions: [validFn({ memory_bytes: null })] })] } },
    { name: 'accepts schema 2.0 with null or numeric entry counts', data: { snapshots: [snapshot('2.0', { functions: [validFn({ read_entries: null, write_entries: 0 })] })] } },
    { name: 'accepts an empty history', data: { snapshots: [] } },
  ])('$name', ({ data }) => {
    expect(parseHistory(data)).toBe(data);
  });

  it.each([
    { name: 'a schema 1.0 snapshot', version: '1.0' },
    { name: 'a schema 2.0 snapshot', version: '2.0' },
  ])('accepts $name as a one-entry history', ({ version }) => {
    const single = snapshot(version);
    expect(parseHistory(single)).toEqual({ snapshots: [single] });
  });

  it('keeps the file order of a list when any snapshot has no valid time', () => {
    const later = snapshot('2.0', { generated_at: '2026-10-27T14:07:44Z', commit_sha: 'later' });
    const earlier = snapshot('2.0', { generated_at: '2026-10-27T14:07:42Z', commit_sha: 'earlier' });
    const undated = snapshot('1.0', { generated_at: '', commit_sha: 'undated' });

    const parsed = parseHistory([later, undated, earlier]);

    expect(parsed.snapshots.map(s => s.commit_sha)).toEqual(['later', 'undated', 'earlier']);
    expect(historyOrderInfo(parsed)).toEqual({ allTimes: false, reordered: false, repeated: [] });
  });

  it('orders a list by generated_at when every time is valid and says it reordered', () => {
    const later = snapshot('2.0', { generated_at: '2026-10-27T14:07:44Z', commit_sha: 'later' });
    const earlier = snapshot('2.0', { generated_at: '2026-10-27T14:07:42Z', commit_sha: 'earlier' });

    const parsed = parseHistory([later, earlier]);

    expect(parsed.snapshots.map(s => s.commit_sha)).toEqual(['earlier', 'later']);
    expect(historyOrderInfo(parsed)?.reordered).toBe(true);
  });

  it('orders a history object by generated_at when every time is valid, keeping other fields', () => {
    const later = snapshot('2.0', { generated_at: '2026-10-27T14:07:44Z', commit_sha: 'later' });
    const earlier = snapshot('2.0', { generated_at: '2026-10-27T14:07:42Z', commit_sha: 'earlier' });
    const data = { snapshots: [later, earlier], dashboard_note: { not_measured: 'sample' } };

    const parsed = parseHistory(data);

    expect(parsed.snapshots.map(s => s.commit_sha)).toEqual(['earlier', 'later']);
    expect(parsed.dashboard_note).toEqual({ not_measured: 'sample' });
    expect(historyOrderInfo(parsed)?.reordered).toBe(true);
  });

  it('keeps the last copy of a repeated commit and records which measurement counts', () => {
    const first = snapshot('1.0', { generated_at: '2026-10-27T14:07:40Z', commit_sha: 'aaaaaaa', functions: [validFn({ cpu_instructions: 1000 })] });
    const earlier = snapshot('1.0', { generated_at: '2026-10-27T14:07:42Z', commit_sha: 'bbbbbbb', functions: [validFn({ cpu_instructions: 1100 })] });
    const later = snapshot('1.0', { generated_at: '2026-10-27T14:07:44Z', commit_sha: 'bbbbbbb', functions: [validFn({ cpu_instructions: 1200 })] });

    const parsed = parseHistory({ snapshots: [first, earlier, later] });

    expect(parsed.snapshots).toEqual([first, later]);
    const repeated = historyOrderInfo(parsed)?.repeated ?? [];
    expect(repeated).toHaveLength(1);
    expect(repeated[0].commit).toBe('bbbbbbb');
    expect(repeated[0].kept).toBe(later);
    expect(repeated[0].dropped).toEqual([earlier]);
    expect(repeated[0].different).toBe(true);
  });

  it('accepts an empty list as an empty history', () => {
    expect(parseHistory([])).toEqual({ snapshots: [] });
  });

  it.each([
    { name: 'rejects a non-history object', data: { foo: 1 }, error: /expected an object with a "snapshots" array, a single snapshot, or a list of snapshots/ },
    { name: 'rejects a missing snapshots array', data: { snapshots: {} }, error: /expected an object with a "snapshots" array/ },
    { name: 'rejects a snapshot that is not an object in a history', data: { snapshots: ['x'] }, error: /^Snapshot 1 is not an object/ },
    { name: 'rejects a snapshot that is not an object in a single snapshot list', data: ['x'], error: /^Snapshot 1 is not an object/ },
    { name: 'rejects a missing schema_version in a history', data: { snapshots: [snapshot(undefined)] }, error: /^Snapshot 1 \(commit abcdef0\) has no schema_version\. Supported versions: 1\.0, 2\.0\./ },
    { name: 'rejects a missing schema_version in a single snapshot', data: snapshot(undefined), error: /^Snapshot 1 \(commit abcdef0\) has no schema_version/ },
    { name: 'rejects a numeric schema_version', data: { snapshots: [snapshot(2)] }, error: /has no schema_version/ },
    { name: 'rejects an unknown schema_version in a history', data: { snapshots: [snapshot('2.0'), snapshot('3.0')] }, error: /^Snapshot 2 \(commit abcdef0\) has schema_version "3\.0", which this dashboard does not support/ },
    { name: 'rejects an unknown schema_version in a single snapshot', data: snapshot('3.0'), error: /^Snapshot 1 \(commit abcdef0\) has schema_version "3\.0", which this dashboard does not support/ },
    { name: 'rejects an unknown schema_version in a list', data: [snapshot('2.0'), snapshot('3.0')], error: /^Snapshot 2 \(commit abcdef0\) has schema_version "3\.0", which this dashboard does not support/ },
    { name: 'rejects a missing functions array in a history', data: { snapshots: [snapshot('2.0', { functions: null })] }, error: /has no "functions" array/ },
    { name: 'rejects a missing functions array in a single snapshot', data: snapshot('2.0', { functions: null }), error: /has no "functions" array/ },
    { name: 'rejects non-string commit_sha', data: { snapshots: [snapshot('2.0', { commit_sha: 123 })] }, error: /^Snapshot 1 has invalid "commit_sha"/ },
    { name: 'rejects non-string generated_at', data: { snapshots: [snapshot('2.0', { generated_at: null })] }, error: /^Snapshot 1 \(commit abcdef0\) has invalid "generated_at"/ },
    { name: 'rejects a function entry that is not an object', data: { snapshots: [snapshot('2.0', { functions: ['bad'] })] }, error: /^Snapshot 1 \(commit abcdef0\), function 1 is not an object/ },
    { name: 'rejects a function entry with empty name', data: { snapshots: [snapshot('2.0', { functions: [validFn({ name: '   ' })] })] }, error: /^Snapshot 1 \(commit abcdef0\), function 1 has invalid "name"/ },
    { name: 'rejects negative cpu_instructions', data: { snapshots: [snapshot('2.0', { functions: [validFn({ cpu_instructions: -1 })] })] }, error: /^Snapshot 1 \(commit abcdef0\), function "mint" has invalid "cpu_instructions"/ },
    { name: 'rejects non-finite pct_of_network_cap', data: { snapshots: [snapshot('2.0', { functions: [validFn({ pct_of_network_cap: Number.NaN })] })] }, error: /^Snapshot 1 \(commit abcdef0\), function "mint" has invalid "pct_of_network_cap"/ },
    { name: 'rejects negative memory_bytes', data: { snapshots: [snapshot('2.0', { functions: [validFn({ memory_bytes: -5 })] })] }, error: /^Snapshot 1 \(commit abcdef0\), function "mint" has invalid "memory_bytes"/ },
    { name: 'rejects string read_entries', data: { snapshots: [snapshot('2.0', { functions: [validFn({ read_entries: '3' })] })] }, error: /^Snapshot 1 \(commit abcdef0\), function "mint" has invalid "read_entries"/ },
  ])('$name', ({ data, error }) => {
    expect(() => parseHistory(data)).toThrow(error);
  });
});

describe('githubRepoFromUrl', () => {
  it.each([
    { name: 'a github:// history', url: 'github://BudgetGate/budgetgate-action-test/budgetgate-history/history.json', want: { owner: 'BudgetGate', repo: 'budgetgate-action-test' } },
    { name: 'a raw.githubusercontent.com history', url: 'https://raw.githubusercontent.com/BudgetGate/budgetgate-action-test/budgetgate-history/history.json', want: { owner: 'BudgetGate', repo: 'budgetgate-action-test' } },
    { name: 'percent-encoded segments', url: 'github://own%20er/re%2Fpo/main/history.json', want: { owner: 'own er', repo: 're/po' } },
    { name: 'another https host', url: 'https://example.test/BudgetGate/repo/main/history.json', want: null },
    { name: 'a raw URL over http', url: 'http://raw.githubusercontent.com/o/r/main/history.json', want: null },
    { name: 'a github.com page URL', url: 'https://github.com/o/r/blob/main/history.json', want: null },
    { name: 'github:// without enough parts', url: 'github://owner/repo', want: null },
    { name: 'github:// with an empty owner', url: 'github:///repo/main/history.json', want: null },
    { name: 'a raw URL with too few segments', url: 'https://raw.githubusercontent.com/owner/repo', want: null },
    { name: 'a raw URL without a ref', url: 'https://raw.githubusercontent.com/owner/repo/', want: null },
    { name: 'an empty string', url: '', want: null },
    { name: 'a malformed URL', url: 'not a url', want: null },
  ])('$name → $want', ({ url, want }) => {
    expect(githubRepoFromUrl(url)).toEqual(want);
  });
});

describe('rateLimitFrom', () => {
  const now = Date.UTC(2026, 9, 27, 12, 0, 0);

  it.each([
    { name: 'primary limit: 403 with remaining 0 uses the reset time', status: 403, h: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1793102400' }, message: 'API rate limit exceeded', retryAt: new Date(1793102400 * 1000) },
    { name: 'primary limit on 429', status: 429, h: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1793102400' }, message: '', retryAt: new Date(1793102400 * 1000) },
    { name: 'secondary limit with retry-after', status: 403, h: { 'retry-after': '60' }, message: 'You have exceeded a secondary rate limit', retryAt: new Date(now + 60_000) },
    { name: 'secondary limit without retry-after', status: 403, h: {}, message: 'You have exceeded a secondary rate limit', retryAt: null },
    { name: '429 without headers', status: 429, h: {}, message: 'Too Many Requests', retryAt: null },
  ])('$name', ({ status, h, message, retryAt }) => {
    const result = rateLimitFrom(status, headers(h), message, now);
    expect(result).toBeInstanceOf(RateLimitError);
    expect(result?.retryAt).toEqual(retryAt);
    expect(result?.message).toBe(`The data source is rate-limiting requests (HTTP ${status}).`);
  });

  it.each([
    { name: 'a 403 that is not a rate limit', status: 403, h: { 'x-ratelimit-remaining': '42' }, message: 'Resource not accessible' },
    { name: 'a 404', status: 404, h: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1793102400' }, message: 'Not Found' },
  ])('ignores $name', ({ status, h, message }) => {
    expect(rateLimitFrom(status, headers(h), message, now)).toBeNull();
  });
});

describe('fetchSnapshotHistory', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    githubFetch.mockReset();
    clearGithubCache();
  });

  it('returns the sample history without a made-up wait', async () => {
    vi.useFakeTimers();
    try {
      const history = fetchSnapshotHistory();
      // Nothing scheduled, and it settles with no time passing at all.
      expect(vi.getTimerCount()).toBe(0);
      await expect(history).resolves.toMatchObject({ snapshots: expect.any(Array) });
      expect((await history).snapshots.length).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('turns a rate-limited fetch into a RateLimitError', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', {
      status: 403,
      statusText: 'Forbidden',
      headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1793102400' },
    })));

    const error = await fetchSnapshotHistory('https://example.test/history.json').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RateLimitError);
    expect((error as RateLimitError).retryAt).toEqual(new Date(1793102400 * 1000));
  });

  // HTTP/2 responses have no status text, so the status code is always shown.
  it.each([
    { name: 'HTTP/1 with status text', statusText: 'Not Found', expected: 'Failed to fetch history: HTTP 404 Not Found' },
    { name: 'HTTP/2 without status text', statusText: '', expected: 'Failed to fetch history: HTTP 404' },
  ])('keeps other HTTP errors as plain errors ($name)', async ({ statusText, expected }) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 404, statusText })));

    const error = await fetchSnapshotHistory('https://example.test/history.json').catch((e: unknown) => e);
    expect(error).not.toBeInstanceOf(RateLimitError);
    expect((error as Error).message).toBe(expected);
  });

  it('says plainly when a URL returns something other than JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<!DOCTYPE html><html></html>')));

    await expect(fetchSnapshotHistory('https://example.test/')).rejects.toThrow(
      'The data source did not return JSON. Check that the URL points to a history or snapshot JSON file.');
  });

  it('says plainly when a GitHub file is not JSON', async () => {
    githubResponds('# README');

    await expect(fetchSnapshotHistory('github://owner/repo/main/README.md')).rejects.toThrow(
      'The data source did not return JSON. Check that the URL points to a history or snapshot JSON file.');
  });

  it('rejects a fetched history with an unknown schema_version', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ snapshots: [snapshot('3.0')] }))));

    await expect(fetchSnapshotHistory('https://example.test/history.json')).rejects.toThrow(/schema_version "3\.0"/);
  });

  it('loads a single snapshot as a one-entry history', async () => {
    const single = snapshot('2.0');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(single))));

    await expect(fetchSnapshotHistory('https://example.test/snapshot.json')).resolves.toEqual({ snapshots: [single] });
  });

  it('loads a list of snapshots ordered by generated_at', async () => {
    const later = snapshot('2.0', { generated_at: '2026-10-27T14:07:44Z', commit_sha: 'bbbbbbb' });
    const earlier = snapshot('2.0', { generated_at: '2026-10-27T14:07:42Z', commit_sha: 'aaaaaaa' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify([later, earlier]))));

    const history = await fetchSnapshotHistory('https://example.test/snapshots.json');
    expect(history.snapshots.map(s => s.commit_sha)).toEqual(['aaaaaaa', 'bbbbbbb']);
  });

  it('turns a rate-limited GitHub request into a RateLimitError', async () => {
    githubResponds(
      JSON.stringify({ message: 'API rate limit exceeded for 203.0.113.1.' }),
      { 'content-type': 'application/json; charset=utf-8', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1793102400' },
      403,
    );

    const error = await fetchSnapshotHistory('github://owner/repo/main/history.json').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RateLimitError);
  });

  it('reads and checks a history file from GitHub as raw content', async () => {
    const history = { snapshots: [snapshot('2.0')] };
    githubResponds(JSON.stringify(history));

    await expect(fetchSnapshotHistory('github://owner/repo/main/history.json')).resolves.toEqual(history);
    expect(githubFetch).toHaveBeenCalledExactlyOnceWith(
      'https://api.github.com/repos/owner/repo/contents/history.json?ref=main',
      { headers: { Accept: 'application/vnd.github.v3.raw' } },
    );
  });

  it.each([
    { name: 'folders', url: 'github://o/r/main/a/b/history.json', want: 'o/r/contents/a%2Fb%2Fhistory.json?ref=main' },
    { name: 'a space, # and ?', url: 'github://o/r/main/my runs/a#1?.json', want: 'o/r/contents/my%20runs%2Fa%231%3F.json?ref=main' },
    { name: 'a percent sign', url: 'github://o/r/main/100%.json', want: 'o/r/contents/100%25.json?ref=main' },
    { name: 'letters outside ASCII', url: 'github://o/r/main/é.json', want: 'o/r/contents/%C3%A9.json?ref=main' },
    { name: '& and + in the branch', url: 'github://o/r/a&b+c/h.json', want: 'o/r/contents/h.json?ref=a%26b%2Bc' },
  ])('encodes $name in a GitHub address', async ({ url, want }) => {
    githubResponds(JSON.stringify({ snapshots: [] }));

    await fetchSnapshotHistory(url);
    expect(githubFetch.mock.calls[0][0]).toBe(`https://api.github.com/repos/${want}`);
  });

  it('keeps GitHub\'s own reason for other errors', async () => {
    githubResponds(
      JSON.stringify({ message: 'Not Found', documentation_url: 'https://docs.github.com/rest', status: '404' }),
      { 'content-type': 'application/json; charset=utf-8' },
      404,
    );

    await expect(fetchSnapshotHistory('github://owner/repo/main/history.json')).rejects.toThrow(
      /^GitHub API fetch failed: Not Found - https:\/\/docs\.github\.com\/rest$/);
  });

  it('says when GitHub cannot be reached', async () => {
    vi.stubGlobal('fetch', githubFetch);
    githubFetch.mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(fetchSnapshotHistory('github://owner/repo/main/history.json')).rejects.toThrow('GitHub API fetch failed: Failed to fetch');
  });

  // GitHub's JSON form of a file over 1 MB: no content (checked on a 2.4 MB file, 2026-10-28).
  // The raw form has its own content type, so JSON can only come back for something that is not a file.
  it.each([
    { name: 'a directory listing', data: [{ type: 'file', name: 'history.json' }] },
    { name: 'a JSON file object without content', data: { type: 'file', encoding: 'none', content: '' } },
  ])('rejects $name', async ({ data }) => {
    githubResponds(JSON.stringify(data), { 'content-type': 'application/json; charset=utf-8' });

    await expect(fetchSnapshotHistory('github://owner/repo/main/history')).rejects.toThrow('GitHub API fetch failed: Not a valid file');
  });

  describe('reusing GitHub reads', () => {
    const url = 'github://owner/repo/main/history.json';
    const history = { snapshots: [snapshot('2.0')] };
    // The Contents API's own header (checked 2026-10-28).
    const fresh60 = { 'cache-control': 'public, max-age=60, s-maxage=60' };

    it('reuses a result for its max-age and fetches again after it', async () => {
      githubResponds(JSON.stringify(history), fresh60);
      const t0 = Date.UTC(2026, 9, 29, 12, 0, 0);

      await fetchSnapshotHistory(url, () => t0);
      await expect(fetchSnapshotHistory(url, () => t0 + 59_999)).resolves.toEqual(history);
      expect(githubFetch).toHaveBeenCalledTimes(1);
      expect(githubFetchInfo(url)).toEqual({ fetchedAt: new Date(t0), freshUntil: new Date(t0 + 60_000) });

      await fetchSnapshotHistory(url, () => t0 + 60_000);
      expect(githubFetch).toHaveBeenCalledTimes(2);
      expect(githubFetchInfo(url)?.fetchedAt).toEqual(new Date(t0 + 60_000));
    });

    it('fetches every time when the response has no max-age', async () => {
      githubResponds(JSON.stringify(history));

      await fetchSnapshotHistory(url, () => 1000);
      await fetchSnapshotHistory(url, () => 1001);
      expect(githubFetch).toHaveBeenCalledTimes(2);
    });

    it('keeps each URL separately', async () => {
      githubResponds(JSON.stringify(history), fresh60);

      await fetchSnapshotHistory(url, () => 1000);
      await fetchSnapshotHistory('github://owner/repo/main/other.json', () => 1001);
      expect(githubFetch).toHaveBeenCalledTimes(2);
    });

    it('does not keep a history that fails its checks', async () => {
      githubResponds(JSON.stringify({ snapshots: [snapshot('3.0')] }), fresh60);

      await expect(fetchSnapshotHistory(url, () => 1000)).rejects.toThrow(/schema_version "3\.0"/);
      expect(githubFetchInfo(url)).toBeNull();
    });
  });
});

describe('parseDataSource', () => {
  const repoUrl = 'github://BudgetGate/budgetgate-action-test/budgetgate-history/history.json';
  it.each([
    { name: 'owner/repo', input: 'BudgetGate/budgetgate-action-test', want: { url: repoUrl, shorthand: true, owner: 'BudgetGate', repo: 'budgetgate-action-test' } },
    { name: 'owner/repo with spaces around it', input: '  BudgetGate/budgetgate-action-test  ', want: { url: repoUrl, shorthand: true, owner: 'BudgetGate', repo: 'budgetgate-action-test' } },
    { name: 'https://github.com/owner/repo', input: 'https://github.com/BudgetGate/budgetgate-action-test', want: { url: repoUrl, shorthand: true, owner: 'BudgetGate', repo: 'budgetgate-action-test' } },
    { name: 'https://github.com/owner/repo/', input: 'https://github.com/BudgetGate/budgetgate-action-test/', want: { url: repoUrl, shorthand: true, owner: 'BudgetGate', repo: 'budgetgate-action-test' } },
    { name: 'https://github.com/owner/repo.git', input: 'https://github.com/BudgetGate/budgetgate-action-test.git', want: { url: repoUrl, shorthand: true, owner: 'BudgetGate', repo: 'budgetgate-action-test' } },
    { name: 'a full github:// address', input: 'github://owner/repo/main/custom.json', want: { url: 'github://owner/repo/main/custom.json', shorthand: false } },
    { name: 'a raw GitHub address', input: 'https://raw.githubusercontent.com/o/r/main/history.json', want: { url: 'https://raw.githubusercontent.com/o/r/main/history.json', shorthand: false } },
    { name: 'another https address', input: 'https://example.test/history.json', want: { url: 'https://example.test/history.json', shorthand: false } },
    { name: 'an empty string', input: '', want: { url: '', shorthand: false } },
  ])('$name', ({ input, want }) => {
    expect(parseDataSource(input)).toEqual(want);
    expect(resolveDataSource(input)).toBe(want.url);
  });

  it.each([
    { name: 'a plain word', input: 'not-a-source' },
    { name: 'too many parts', input: 'owner/repo/extra' },
    { name: 'an unsupported scheme', input: 'ftp://example.test/history.json' },
    { name: 'a relative path', input: 'history.json' },
    { name: 'a token-like owner', input: 'own er/repo' },
  ])('rejects $name', ({ input }) => {
    expect(() => parseDataSource(input)).toThrow(/Enter a GitHub repository as owner\/repo or https:\/\/github.com\/owner\/repo/);
  });
});

describe('repository shorthand in fetchSnapshotHistory', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    githubFetch.mockReset();
    clearGithubCache();
  });

  it('loads history.json from the budgetgate-history branch for owner/repo', async () => {
    githubResponds(JSON.stringify({ snapshots: [] }));

    await fetchSnapshotHistory('BudgetGate/budgetgate-action-test');
    expect(githubFetch).toHaveBeenCalledExactlyOnceWith(
      'https://api.github.com/repos/BudgetGate/budgetgate-action-test/contents/history.json?ref=budgetgate-history',
      { headers: { Accept: 'application/vnd.github.v3.raw' } },
    );
    expect(githubFetchInfo('BudgetGate/budgetgate-action-test')).not.toBeNull();
  });

  it('turns a missing shorthand history into a message naming the branch, file and how to create them', async () => {
    githubResponds(JSON.stringify({ message: 'Not Found' }), { 'content-type': 'application/json' }, 404);

    const error = await fetchSnapshotHistory('BudgetGate/budgetgate-action-test').catch((e: unknown) => e);
    expect((error as Error).message).toContain('No history.json was found in BudgetGate/budgetgate-action-test on branch "budgetgate-history"');
    expect((error as Error).message).toContain('history-branch is budgetgate-history');
    expect((error as Error).message).toContain('github://BudgetGate/budgetgate-action-test/<branch>/<path>');
  });

  it('rejects input that is neither a repository nor an address with a clear message', async () => {
    await expect(fetchSnapshotHistory('not a source')).rejects.toThrow(/Enter a GitHub repository as owner\/repo/);
  });
});

describe('history size limit and progress', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    githubFetch.mockReset();
    clearGithubCache();
  });

  it('refuses a response whose content-length is over the limit before reading it', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', {
      headers: { 'content-length': String(MAX_HISTORY_BYTES + 1) },
    })));

    await expect(fetchSnapshotHistory('https://example.test/huge.json')).rejects.toThrow(/larger than the 10 MiB limit/);
  });

  it('stops reading while streaming when the server sends no size', async () => {
    let chunksPulled = 0;
    const chunk = new Uint8Array(1024 * 1024).fill(32);
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksPulled += 1;
        controller.enqueue(chunk);
        if (chunksPulled > 50) controller.close();
      },
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(stream)));

    await expect(fetchSnapshotHistory('https://example.test/huge.json')).rejects.toThrow(/larger than the 10 MiB limit.*Use a shorter history/);
    expect(chunksPulled).toBeLessThan(15);
  });

  it('reports progress for a streamed response', async () => {
    const body = JSON.stringify({ snapshots: [] });
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(body));
        controller.close();
      },
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(stream)));
    const seen: { received: number; total: number | null }[] = [];
    const unsubscribe = subscribeHistoryProgress((source, received, total) => {
      if (source === 'https://example.test/history.json') seen.push({ received, total });
    });
    try {
      await fetchSnapshotHistory('https://example.test/history.json');
    } finally {
      unsubscribe();
    }
    expect(seen.at(-1)).toEqual({ received: new TextEncoder().encode(body).byteLength, total: null });
  });
});

describe('compressed histories', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    githubFetch.mockReset();
    clearGithubCache();
  });

  it('reads a gzipped history from an https:// URL', async () => {
    const history = { snapshots: [snapshot('2.0', { functions: [validFn()] })] };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(bytesResponse(await gzip(JSON.stringify(history)))));

    await expect(fetchSnapshotHistory('https://example.test/history.json.gz')).resolves.toEqual(history);
  });

  it('reads a gzipped history from a github:// URL', async () => {
    const history = { snapshots: [snapshot('2.0')] };
    githubResponds(await gzip(JSON.stringify(history)), { 'content-type': 'application/octet-stream', 'cache-control': 'public, max-age=60' });

    await expect(fetchSnapshotHistory('github://owner/repo/main/history.json.gz')).resolves.toEqual(history);
    expect(githubFetch).toHaveBeenCalledExactlyOnceWith(
      'https://api.github.com/repos/owner/repo/contents/history.json.gz?ref=main',
      { headers: { Accept: 'application/vnd.github.v3.raw' } },
    );
  });

  it.each([
    { name: 'plain JSON from a .gz URL', url: 'https://example.test/history.json.gz', plain: true },
    { name: 'gzip bytes from a .json URL', url: 'https://example.test/history.json', plain: false },
  ])('detects compression by magic bytes: $name', async ({ url, plain }) => {
    const body = JSON.stringify({ snapshots: [] });
    const bytes = plain ? new Uint8Array(new TextEncoder().encode(body)) : await gzip(body);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(bytesResponse(bytes)));

    await expect(fetchSnapshotHistory(url)).resolves.toEqual({ snapshots: [] });
  });

  it('detects magic bytes split across response chunks', async () => {
    const bytes = await gzip('{"snapshots":[]}');
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(bytes.slice(0, 1));
        controller.enqueue(bytes.slice(1));
        controller.close();
      },
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(stream)));

    await expect(fetchSnapshotHistory('https://example.test/history.json')).resolves.toEqual({ snapshots: [] });
  });

  it.each([
    { name: 'truncated gzip', damaged: async () => {
      const bytes = await gzip('{"snapshots":[]}');
      return bytes.slice(0, bytes.length - 8);
    } },
    { name: 'a gzip header followed by garbage', damaged: async () => new Uint8Array([0x1f, 0x8b, 0, 0, 0, 0, 0, 0, 0, 0]) },
  ])('reports damaged gzip data: $name', async ({ damaged }) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(bytesResponse(await damaged())));

    await expect(fetchSnapshotHistory('https://example.test/history.json.gz')).rejects.toThrow(/damaged or is not valid gzip data/);
  });

  it('reports a damaged gzip history read from github://', async () => {
    const bytes = await gzip('{"snapshots":[]}');
    githubResponds(bytes.slice(0, bytes.length - 8));

    await expect(fetchSnapshotHistory('github://owner/repo/main/history.json.gz')).rejects.toThrow(/GitHub API fetch failed: The compressed history is damaged/);
  });

  it('stops when the decompressed history exceeds the limit', async () => {
    const compressed = await gzip(new Uint8Array(MAX_HISTORY_BYTES + 1).fill(32));
    expect(compressed.byteLength).toBeLessThan(MAX_HISTORY_BYTES);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(bytesResponse(compressed)));

    await expect(fetchSnapshotHistory('https://example.test/huge.json.gz')).rejects.toThrow(/expands to more than the 10 MiB limit \(\d[\d,]* bytes\) when decompressed/);
  });

  it('explains a browser without DecompressionStream support', async () => {
    vi.stubGlobal('DecompressionStream', undefined);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(bytesResponse(await gzip('{"snapshots":[]}'))));

    await expect(fetchSnapshotHistory('https://example.test/history.json.gz')).rejects.toThrow(/does not support DecompressionStream/);
  });
});

describe('fetchGithubTags', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    githubFetch.mockReset();
    clearGithubCache();
  });

  it('lists tags with their commits and reuses the result for max-age', async () => {
    githubResponds(JSON.stringify([
      { name: 'v1.4.0', commit: { sha: 'abcdef0123456789' } },
      { name: 'v1.3.0', commit: { sha: '0123456789abcdef' } },
    ]), { 'content-type': 'application/json', 'cache-control': 'public, max-age=60' });
    const t0 = Date.UTC(2026, 11, 20, 12, 0, 0);

    await expect(fetchGithubTags('owner', 'repo', () => t0)).resolves.toEqual([
      { name: 'v1.4.0', commit: 'abcdef0123456789' },
      { name: 'v1.3.0', commit: '0123456789abcdef' },
    ]);
    await fetchGithubTags('owner', 'repo', () => t0 + 59_999);
    expect(githubFetch).toHaveBeenCalledTimes(1);
    expect(githubFetch.mock.calls[0][0]).toBe('https://api.github.com/repos/owner/repo/tags?per_page=100');

    await fetchGithubTags('owner', 'repo', () => t0 + 60_000);
    expect(githubFetch).toHaveBeenCalledTimes(2);
  });

  it('keeps rate limits as RateLimitError so the page can explain them', async () => {
    githubResponds(
      JSON.stringify({ message: 'API rate limit exceeded for 203.0.113.1.' }),
      { 'content-type': 'application/json', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1793102400' },
      403,
    );

    const error = await fetchGithubTags('owner', 'repo').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RateLimitError);
    expect((error as RateLimitError).retryAt).toEqual(new Date(1793102400 * 1000));
  });

  it('rejects a response that is not a list of tags', async () => {
    githubResponds(JSON.stringify({ message: 'Not Found' }), { 'content-type': 'application/json' }, 404);
    await expect(fetchGithubTags('owner', 'repo')).rejects.toThrow('Could not load release tags: Not Found');
  });
});

describe('maxAgeSeconds', () => {
  it.each([
    { header: 'public, max-age=60, s-maxage=60', want: 60 },
    { header: 'max-age=300', want: 300 },
    { header: 'private, max-age=60', want: 60 },
    { header: 'no-cache', want: 0 },
    { header: 'max-age=60, no-store', want: 0 },
    { header: 's-maxage=60', want: 0 },
    { header: '', want: 0 },
    { header: undefined, want: 0 },
  ])('$header → $want', ({ header, want }) => {
    expect(maxAgeSeconds(header)).toBe(want);
  });
});

describe('parseLocalSnapshot', () => {
  const local = snapshot('2.0', {
    generated_at: '2026-12-01T10:00:00Z',
    commit_sha: 'local001',
    functions: [validFn({ memory_bytes: null, read_entries: null, write_entries: undefined })],
  });

  it('reads a single --output-json snapshot without fetching anything', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    try {
      expect(parseLocalSnapshot(JSON.stringify(local), 'testnet')).toEqual(local);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps unknown values unknown instead of turning them into 0', () => {
    const parsed = parseLocalSnapshot(JSON.stringify(local), 'testnet');
    const fn = parsed.functions[0];
    expect(fn.memory_bytes).toBeNull();
    expect(fn.read_entries).toBeNull();
    expect(fn.write_entries).toBeUndefined();
    expect(fn.cpu_instructions).toBe(1000);
  });

  it('does not check the network when no history network is given', () => {
    expect(parseLocalSnapshot(JSON.stringify(local))).toEqual(local);
  });

  it.each([
    { name: 'text that is not JSON', text: '<html></html>', error: /Local snapshot: the file is not JSON\./ },
    { name: 'a history wrapper', text: JSON.stringify({ snapshots: [local] }), error: /expected one snapshot object written by --output-json/ },
    { name: 'a list of snapshots', text: JSON.stringify([local]), error: /expected one snapshot object written by --output-json/ },
    { name: 'an object with no functions', text: JSON.stringify({ schema_version: '2.0' }), error: /expected one snapshot object written by --output-json/ },
    { name: 'an unsupported version', text: JSON.stringify(snapshot('3.0')), error: /Local snapshot: .*schema_version "3\.0".*Supported versions: 1\.0, 2\.0\./ },
    { name: 'a snapshot with an invalid function', text: JSON.stringify(snapshot('2.0', { functions: [validFn({ cpu_instructions: -1 })] })), error: /Local snapshot: .*invalid "cpu_instructions"/ },
  ])('rejects $name', ({ text, error }) => {
    expect(() => parseLocalSnapshot(text, 'testnet')).toThrow(error);
  });

  it.each([
    { name: 'a different named network', localNetwork: 'mainnet', historyNetwork: 'testnet', error: /measured on mainnet, but the loaded history is on testnet/ },
    { name: 'an unnamed local network', localNetwork: '', historyNetwork: 'testnet', error: /measured on an unnamed network, but the loaded history is on testnet/ },
    { name: 'an unnamed history network', localNetwork: 'testnet', historyNetwork: '', error: /measured on testnet, but the loaded history is on an unnamed network/ },
  ])('rejects $name', ({ localNetwork, historyNetwork, error }) => {
    const text = JSON.stringify(snapshot('2.0', { network: localNetwork }));
    expect(() => parseLocalSnapshot(text, historyNetwork)).toThrow(error);
  });
});

describe('isIndexSource', () => {
  it.each([
    { name: 'an https index', url: 'https://example.test/histories/index.json', want: true },
    { name: 'an index with a query', url: 'https://example.test/index.json?v=2', want: true },
    { name: 'a github index', url: 'github://o/r/main/histories/index.json', want: true },
    { name: 'an encoded index name', url: 'https://example.test/INDEX%2Ejson', want: true },
    { name: 'a history', url: 'https://example.test/histories/history.json', want: false },
    { name: 'a raw GitHub history', url: 'https://raw.githubusercontent.com/o/r/main/history.json', want: false },
    { name: 'an empty source', url: '', want: false },
  ])('$name → $want', ({ url, want }) => {
    expect(isIndexSource(url)).toBe(want);
  });
});

describe('parseHistoryIndex', () => {
  it.each([
    { name: 'a bare list of entries', data: [{ name: 'Token', path: 'token/history.json' }] },
    { name: 'a version 1 object', data: { version: 1, entries: [{ name: 'AMM', path: 'amm/history.json' }] } },
    { name: 'an empty version 1 object', data: { version: 1, entries: [] } },
  ])('accepts $name', ({ data }) => {
    expect(parseHistoryIndex(data)).toEqual(Array.isArray(data) ? { entries: data } : data);
  });

  it.each([
    { name: 'an empty list (a valid empty history)', data: [] },
    { name: 'a history object', data: { snapshots: [] } },
    { name: 'a snapshot list', data: [snapshot('2.0')] },
    { name: 'an object without entries', data: { version: 1 } },
  ])('does not claim $name is an index', ({ data }) => {
    expect(parseHistoryIndex(data)).toBeNull();
  });

  it.each([
    { name: 'an unsupported version', data: { version: 2, entries: [{ name: 'A', path: 'a.json' }] }, error: /supports version 1/ },
    { name: 'an entry without a path', data: [{ name: 'A' }], error: /needs a non-empty "name" and "path"/ },
    { name: 'an entry with a numeric name', data: [{ name: 7, path: 'a.json' }], error: /needs a non-empty "name" and "path"/ },
    { name: 'an entry with an empty path', data: [{ name: 'A', path: '  ' }], error: /needs a non-empty "name" and "path"/ },
    { name: 'a malformed entries list', data: { version: 1, entries: ['a.json'] }, error: /needs a non-empty "name" and "path"/ },
  ])('rejects $name', ({ data, error }) => {
    expect(() => parseHistoryIndex(data)).toThrow(error);
  });
});

describe('resolveIndexEntryPath', () => {
  const httpsBase = 'https://example.test/histories/index.json';
  const githubBase = 'github://o/r/main/histories/index.json';

  it.each([
    { name: 'a file beside the index', base: httpsBase, path: 'token.json', want: 'https://example.test/histories/token.json' },
    { name: 'a nested file', base: httpsBase, path: 'token/history.json', want: 'https://example.test/histories/token/history.json' },
    { name: 'a dot segment', base: httpsBase, path: './token.json', want: 'https://example.test/histories/token.json' },
    { name: 'a return inside the base', base: httpsBase, path: 'token/../history.json', want: 'https://example.test/histories/history.json' },
    { name: 'a github file beside the index', base: githubBase, path: 'token.json', want: 'github://o/r/main/histories/token.json' },
    { name: 'a github file in a folder', base: githubBase, path: 'token/history.json', want: 'github://o/r/main/histories/token/history.json' },
    { name: 'a github return inside the base', base: githubBase, path: 'token/../history.json', want: 'github://o/r/main/histories/history.json' },
    { name: 'a decoded github name', base: githubBase, path: 'my%20contract/history.json', want: 'github://o/r/main/histories/my contract/history.json' },
  ])('resolves $name', ({ base, path, want }) => {
    expect(resolveIndexEntryPath(base, path)).toBe(want);
  });

  it.each([
    { name: 'an https URL', path: 'https://evil.test/h.json' },
    { name: 'an http URL', path: 'http://evil.test/h.json' },
    { name: 'a protocol-relative URL', path: '//evil.test/h.json' },
    { name: 'a javascript URL', path: 'javascript:alert(1)' },
    { name: 'a data URL', path: 'data:text/plain,x' },
    { name: 'a github URL', path: 'github://o/other/main/h.json' },
    { name: 'a percent-encoded scheme', path: 'https:%2f%2fevil.test%2fh.json' },
    { name: 'a backslash', path: 'a\\b.json' },
    { name: 'an encoded backslash', path: 'a%5cb.json' },
    { name: 'traversal', path: '../secret.json' },
    { name: 'traversal after a folder', path: 'a/../../secret.json' },
    { name: 'encoded traversal', path: '%2e%2e/secret.json' },
    { name: 'an encoded slash in traversal', path: '..%2fsecret.json' },
    { name: 'an absolute path', path: '/secret.json' },
    { name: 'a query', path: 'h.json?token=secret' },
    { name: 'a fragment', path: 'h.json#part' },
    { name: 'a control character', path: 'h.json\u0000' },
    { name: 'an invalid percent escape', path: '%zz.json' },
    { name: 'an empty path', path: '' },
    { name: 'only the index directory', path: 'a/..' },
  ])('rejects $path on an https index', ({ path }) => {
    expect(() => resolveIndexEntryPath(httpsBase, path)).toThrow();
  });

  it('resolves a relative source against the page, as the self-hosted container uses', () => {
    expect(resolveIndexEntryPath('/histories/index.json', 'token/history.json'))
      .toBe(new URL('/histories/token/history.json', location.href).href);
  });

  it.each([
    'https://evil.test/h.json',
    '//evil.test/h.json',
    'javascript:alert(1)',
    'github://o/other/main/h.json',
    '..%2fsecret.json',
    'a\\b.json',
    '/secret.json',
    '../../secret.json',
  ])('rejects %s on a github index', path => {
    expect(() => resolveIndexEntryPath(githubBase, path)).toThrow();
  });
});

describe('fetchHistorySet', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    clearGithubCache();
  });

  // Answers by address, and remembers every read so the tests can check where paths resolved to.
  function route(responses: Record<string, { body?: string; status?: number; contentType?: string }>) {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      const answer = responses[url];
      if (!answer) throw new Error(`Unexpected fetch: ${url}`);
      return new Response(answer.body ?? '', {
        status: answer.status ?? 200,
        headers: { 'content-type': answer.contentType ?? 'application/json' },
      });
    }));
    return calls;
  }

  const index = 'https://example.test/histories/index.json';
  const indexBody = JSON.stringify({ version: 1, entries: [
    { name: 'Token', path: 'token/history.json' },
    { name: 'AMM', path: 'amm/history.json' },
    { name: 'Vault', path: 'vault/history.json' },
  ] });
  function history(commit: string) {
    return JSON.stringify({ snapshots: [snapshot('2.0', { commit_sha: commit, generated_at: '2026-12-01T00:00:00Z' })] });
  }

  it('resolves each path against the index and loads all three histories', async () => {
    const calls = route({
      [index]: { body: indexBody },
      'https://example.test/histories/token/history.json': { body: history('aaaaaaa') },
      'https://example.test/histories/amm/history.json': { body: history('bbbbbbb') },
      'https://example.test/histories/vault/history.json': { body: history('ccccccc') },
    });

    const set = await fetchHistorySet(index);
    expect(set.kind).toBe('index');
    if (set.kind !== 'index') return;
    expect(set.index.entries.map(e => e.name)).toEqual(['Token', 'AMM', 'Vault']);
    expect(set.contracts.map(c => [c.name, c.status])).toEqual([
      ['Token', 'ready'], ['AMM', 'ready'], ['Vault', 'ready'],
    ]);
    expect(set.contracts.map(c => c.history?.snapshots[0].commit_sha)).toEqual(['aaaaaaa', 'bbbbbbb', 'ccccccc']);
    expect(calls).toEqual([
      index,
      'https://example.test/histories/token/history.json',
      'https://example.test/histories/amm/history.json',
      'https://example.test/histories/vault/history.json',
    ]);
  });

  it('keeps the healthy histories when one is damaged, one fails and one is unsafe', async () => {
    const calls = route({
      [index]: { body: JSON.stringify({ version: 1, entries: [
        { name: 'Good', path: 'good/history.json' },
        { name: 'Broken', path: 'broken/history.json' },
        { name: 'Missing', path: 'missing/history.json' },
        { name: 'Unsafe', path: 'https://evil.test/history.json' },
        { name: 'Also good', path: 'also-good/history.json' },
      ] }) },
      'https://example.test/histories/good/history.json': { body: history('aaaaaaa') },
      'https://example.test/histories/broken/history.json': { body: '{not json' },
      'https://example.test/histories/missing/history.json': { status: 404 },
      'https://example.test/histories/also-good/history.json': { body: history('ddddddd') },
    });

    const set = await fetchHistorySet(index);
    expect(set.kind).toBe('index');
    if (set.kind !== 'index') return;
    expect(set.contracts.map(c => c.status)).toEqual(['ready', 'failed', 'failed', 'failed', 'ready']);
    expect(set.contracts[1].error?.message).toMatch(/did not return JSON/);
    expect(set.contracts[2].error?.message).toMatch(/HTTP 404/);
    expect(set.contracts[3].error?.message).toMatch(/relative file path/);
    expect(set.contracts[3].source).toBe('');
    expect(set.contracts[0].history?.snapshots[0].commit_sha).toBe('aaaaaaa');
    expect(set.contracts[4].history?.snapshots[0].commit_sha).toBe('ddddddd');
    expect(calls.some(url => url.startsWith('https://evil.test'))).toBe(false);
  });

  it('treats a history served as index.json as a single history', async () => {
    route({ [index]: { body: history('aaaaaaa') } });

    const set = await fetchHistorySet(index);
    expect(set).toEqual({ kind: 'history', history: { snapshots: [snapshot('2.0', { commit_sha: 'aaaaaaa', generated_at: '2026-12-01T00:00:00Z' })] } });
  });

  it('leaves an ordinary history source loaded exactly as before', async () => {
    const url = 'https://example.test/history.json';
    route({ [url]: { body: history('aaaaaaa') } });

    const set = await fetchHistorySet(url);
    expect(set.kind).toBe('history');
    expect(await fetchSnapshotHistory(url)).toEqual(set.kind === 'history' ? set.history : null);
  });

  it('reads a github index and its entries from the Contents API', async () => {
    const raw = 'application/vnd.github.v3.raw';
    const calls = route({
      'https://api.github.com/repos/o/r/contents/histories%2Findex.json?ref=main': { body: indexBody, contentType: raw },
      'https://api.github.com/repos/o/r/contents/histories%2Ftoken%2Fhistory.json?ref=main': { body: history('aaaaaaa'), contentType: raw },
      'https://api.github.com/repos/o/r/contents/histories%2Famm%2Fhistory.json?ref=main': { body: history('bbbbbbb'), contentType: raw },
      'https://api.github.com/repos/o/r/contents/histories%2Fvault%2Fhistory.json?ref=main': { body: history('ccccccc'), contentType: raw },
    });

    const set = await fetchHistorySet('github://o/r/main/histories/index.json');
    expect(set.kind).toBe('index');
    if (set.kind !== 'index') return;
    expect(set.contracts.filter(c => c.status === 'ready')).toHaveLength(3);
    expect(set.contracts[0].fetchInfo).not.toBeNull();
    expect(calls).toHaveLength(4);
  });
});

describe('parseHistoryText', () => {
  it('applies the same checks and messages as a loaded history', () => {
    expect(() => parseHistoryText('not json')).toThrow('The data source did not return JSON.');
    expect(() => parseHistoryText('{"snapshots": []}')).not.toThrow();
    expect(() => parseHistoryText('{"snapshots": [{"schema_version": "9.9", "functions": []}]}')).toThrow(/version/i);
  });
});

describe('request abort signal (#109)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    clearGithubCache();
  });

  it('passes the signal to fetch for https and github:// sources', async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ snapshots: [] }), {
      status: 200,
      headers: { 'content-type': 'application/vnd.github.v3.raw', 'cache-control': 'max-age=60' },
    }));
    vi.stubGlobal('fetch', fetchMock);

    await fetchSnapshotHistory('https://example.test/history.json', Date.now, undefined, controller.signal);
    expect(fetchMock.mock.calls[0][1]).toEqual({ signal: controller.signal });

    await fetchSnapshotHistory('github://o/r/main/history.json', Date.now, undefined, controller.signal);
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ signal: controller.signal });
  });
});
