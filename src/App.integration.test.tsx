import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { clearGithubCache } from './api';
import type { Snapshot, SnapshotFunction, SnapshotHistory } from './api';
import { TIME_SETTINGS_KEY } from './time';

// Recharts' ResponsiveContainer needs ResizeObserver, which jsdom does not provide. Charts are not
// measured here (jsdom has no layout); the other test file keeps its own chart-render mock.
globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const fetchMock = vi.fn<typeof fetch>();

const GITHUB_URL = 'github://o/r/main/history.json';
const GITHUB_API = 'https://api.github.com/repos/o/r/contents/history.json?ref=main';
const HTTPS_URL = 'https://example.test/history.json';

function fn(name: string, cpu: number): SnapshotFunction {
  return {
    name,
    fixture_id: `${name}_fixture`,
    cpu_instructions: cpu,
    memory_bytes: 0,
    read_bytes: 0,
    write_bytes: 0,
    pct_of_network_cap: 0,
  };
}

function snapshot(commit: string, functions: SnapshotFunction[]): Snapshot {
  return {
    schema_version: '2.0',
    network: 'testnet',
    generated_at: '2026-12-01T12:00:00Z',
    commit_sha: commit,
    functions,
  };
}

function history(): SnapshotHistory {
  return {
    snapshots: [
      snapshot('aaaaaaa', [fn('mint', 100), fn('burn', 50)]),
      snapshot('bbbbbbb', [fn('mint', 120), fn('burn', 50)]),
    ],
  };
}

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status: 200,
    ...init,
    headers: { 'content-type': 'application/vnd.github.v3.raw', ...init.headers },
  });
}

function applySource(url: string) {
  fireEvent.change(screen.getByPlaceholderText('Data source URL'), { target: { value: url } });
  fireEvent.click(screen.getByRole('button', { name: 'Refresh Data' }));
}

describe('dashboard wired to the real api module (#73)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    window.localStorage.setItem(TIME_SETTINGS_KEY, JSON.stringify({ zone: 'utc', style: 'sortable' }));
    vi.stubGlobal('fetch', fetchMock);
    clearGithubCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    clearGithubCache();
    fetchMock.mockReset();
  });

  it('shows the fetch time from the real cache after loading a github:// source', async () => {
    const t0 = Date.UTC(2026, 11, 21, 12, 0, 0);
    vi.spyOn(Date, 'now').mockReturnValue(t0);
    fetchMock.mockResolvedValue(jsonResponse(history(), { headers: { 'content-type': 'application/vnd.github.v3.raw', 'cache-control': 'public, max-age=60' } }));

    render(<App />);
    await screen.findByText('Resource use');
    applySource(GITHUB_URL);

    const status = await screen.findByRole('status', { name: 'Fetch time' });
    expect(status).toHaveTextContent('Fetched from GitHub at 2026-12-21 12:00:00 UTC');
    expect(status).toHaveTextContent('Refreshing before 2026-12-21 12:01:00 UTC');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(GITHUB_API);
  });

  it('reuses the cached github:// history within max-age and refetches after it', async () => {
    const t0 = Date.UTC(2026, 11, 21, 12, 0, 0);
    const now = vi.spyOn(Date, 'now').mockReturnValue(t0);
    fetchMock.mockImplementation(async () => jsonResponse(history(), {
      headers: { 'content-type': 'application/vnd.github.v3.raw', 'cache-control': 'public, max-age=60' },
    }));

    render(<App />);
    await screen.findByText('Resource use');
    applySource(GITHUB_URL);
    await screen.findByRole('status', { name: 'Fetch time' });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    applySource(GITHUB_URL);
    await waitFor(() => expect(screen.getByRole('status', { name: 'Refresh' })).toBeEmptyDOMElement());
    expect(fetchMock).toHaveBeenCalledTimes(1);

    now.mockReturnValue(t0 + 61_000);
    await act(async () => { applySource(GITHUB_URL); });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it('shows the rate-limited screen with the retry time for a real 429 response', async () => {
    const reset = Date.UTC(2026, 11, 21, 13, 0, 0) / 1000;
    fetchMock.mockResolvedValue(jsonResponse({ message: 'API rate limit exceeded' }, {
      status: 429,
      headers: {
        'content-type': 'application/json',
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': String(reset),
      },
    }));

    render(<App />);
    await screen.findByText('Resource use');
    applySource(HTTPS_URL);

    expect(await screen.findByText('Too many requests')).toBeInTheDocument();
    expect(screen.getByText('The data source is rate-limiting requests (HTTP 429).')).toBeInTheDocument();
    expect(screen.getByText('Too many requests').parentElement).toHaveTextContent('Try again after 2026-12-21 13:00:00 UTC');
  });

  it('surfaces the parse error for an unsupported schema version in the error screen', async () => {
    fetchMock.mockResolvedValue(jsonResponse({
      snapshots: [{ ...snapshot('abc1234', []), schema_version: '3.0' }],
    }));

    render(<App />);
    await screen.findByText('Resource use');
    applySource(HTTPS_URL);

    expect(await screen.findByText('The data could not be loaded')).toBeInTheDocument();
    expect(screen.getAllByText(/schema_version "3\.0", which this dashboard does not support/).length).toBeGreaterThan(0);
  });

  it('loads an https history through the real fetch path', async () => {
    fetchMock.mockResolvedValue(jsonResponse(history(), { headers: { 'content-type': 'application/json' } }));

    render(<App />);
    await screen.findByText('Resource use');
    applySource(HTTPS_URL);

    expect(await screen.findByRole('status', { name: 'Loaded data source' })).toHaveTextContent('https://example.test/history.json');
    expect(await screen.findByRole('region', { name: 'Functions' })).toHaveTextContent('mint');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(HTTPS_URL);
    expect(fetchMock.mock.calls[0][1]).toEqual({ signal: expect.any(AbortSignal) });
  });
});
