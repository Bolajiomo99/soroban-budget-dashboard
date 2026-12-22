import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from './api';
import type { ContractLoad, SnapshotHistory } from './api';
import { useHistory, useSecondHistory } from './useHistory';

vi.mock('./api', async () => {
  const actual = await vi.importActual<typeof import('./api')>('./api');
  return { ...actual, fetchSnapshotHistory: vi.fn(), fetchHistorySet: vi.fn(), githubFetchInfo: vi.fn() };
});

const fetchHistory = vi.mocked(api.fetchSnapshotHistory);
const fetchSet = vi.mocked(api.fetchHistorySet);
const info = { fetchedAt: new Date(1000), freshUntil: new Date(61_000) };

function historyOf(commit: string): SnapshotHistory {
  return { snapshots: [{ schema_version: '2.0', network: 'testnet', generated_at: '', commit_sha: commit, functions: [] }] };
}

// Answers each request only when the test says so, in any order.
function controlledFetches() {
  const requests: { resolve: (history: SnapshotHistory) => void; reject: (error: Error) => void }[] = [];
  fetchHistory.mockImplementation(() => new Promise((resolve, reject) => {
    requests.push({ resolve, reject });
  }));
  return requests;
}

describe('useHistory', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(api.githubFetchInfo).mockReturnValue(info);
  });

  it('loads the sample data first', async () => {
    const history = historyOf('a');
    fetchHistory.mockResolvedValue(history);
    const { result } = renderHook(() => useHistory());

    expect(result.current).toMatchObject({ source: '', state: { status: 'loading' } });
    await waitFor(() => expect(result.current.state).toEqual({ status: 'ready', history, fetchInfo: null }));
    expect(fetchHistory).toHaveBeenCalledExactlyOnceWith('', undefined, undefined, expect.any(AbortSignal));
  });

  const rateLimit = new api.RateLimitError('limited', null);
  const failure = new Error('broken');
  it.each([
    { name: 'an empty history', answer: () => Promise.resolve({ snapshots: [] }), want: { status: 'empty' } },
    { name: 'a rate limit', answer: () => Promise.reject(rateLimit), want: { status: 'rate-limited', error: rateLimit } },
    { name: 'an error', answer: () => Promise.reject(failure), want: { status: 'failed', error: failure } },
    { name: 'a thrown value that is not an error', answer: () => Promise.reject('text'), want: { status: 'failed', error: new Error('text') } },
  ])('reports $name', async ({ answer, want }) => {
    fetchHistory.mockImplementation(answer);
    const { result } = renderHook(() => useHistory());

    await waitFor(() => expect(result.current.state).toEqual(want));
  });

  it('gives the fetch time for a github:// source only', async () => {
    const history = historyOf('a');
    fetchHistory.mockResolvedValue(history);
    const { result } = renderHook(() => useHistory());

    act(() => result.current.load('github://o/r/main/h.json'));
    await waitFor(() => expect(result.current.state).toEqual({ status: 'ready', history, fetchInfo: info }));

    act(() => result.current.load('https://example.test/h.json'));
    await waitFor(() => expect(result.current.state).toEqual({ status: 'ready', history, fetchInfo: null }));
  });

  it('drops the old error at once when another source is loaded', async () => {
    fetchHistory.mockRejectedValueOnce(failure).mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useHistory());
    await waitFor(() => expect(result.current.state.status).toBe('failed'));

    act(() => result.current.load('https://example.test/h.json'));
    expect(result.current.state).toEqual({ status: 'loading' });
  });

  it('loads the same source again', async () => {
    const requests = controlledFetches();
    const { result } = renderHook(() => useHistory());
    await act(async () => requests[0].resolve(historyOf('old')));

    act(() => result.current.load(''));
    expect(result.current.state).toMatchObject({ status: 'ready', history: historyOf('old') });
    expect(result.current.refresh).toEqual({ status: 'refreshing' });
    await act(async () => requests[1].resolve(historyOf('new')));
    expect(result.current.state).toMatchObject({ status: 'ready', history: historyOf('new') });
    expect(result.current.refresh).toBeNull();
  });

  it.each([failure, rateLimit])('keeps the loaded history when a refresh fails: $message', async error => {
    const requests = controlledFetches();
    const { result } = renderHook(() => useHistory());
    await act(async () => requests[0].resolve(historyOf('old')));

    act(() => result.current.load(''));
    await act(async () => requests[1].reject(error));
    expect(result.current.state).toMatchObject({ status: 'ready', history: historyOf('old') });
    expect(result.current.refresh).toEqual({ status: 'failed', error, failedAt: expect.any(Date), loadedAt: expect.any(Date) });

    // A second try starts from the same old data.
    act(() => result.current.load(''));
    expect(result.current.state).toMatchObject({ status: 'ready', history: historyOf('old') });
    expect(result.current.refresh).toEqual({ status: 'refreshing' });
    await act(async () => requests[2].resolve(historyOf('new')));
    expect(result.current.state).toMatchObject({ status: 'ready', history: historyOf('new') });
    expect(result.current.refresh).toBeNull();
  });

  it('never shows the old history for another source, also when that one fails', async () => {
    const requests = controlledFetches();
    const { result } = renderHook(() => useHistory());
    await act(async () => requests[0].resolve(historyOf('old')));

    act(() => result.current.load('https://example.test/b.json'));
    expect(result.current.state).toEqual({ status: 'loading' });
    expect(result.current.refresh).toBeNull();
    await act(async () => requests[1].reject(failure));
    expect(result.current.state).toEqual({ status: 'failed', error: failure });
    expect(result.current.refresh).toBeNull();

    // Nor when the first source is asked for again: its history was dropped.
    act(() => result.current.load(''));
    expect(result.current.state).toEqual({ status: 'loading' });
  });

  it('shows a refresh that finds an empty history as empty', async () => {
    const requests = controlledFetches();
    const { result } = renderHook(() => useHistory());
    await act(async () => requests[0].resolve(historyOf('old')));
    act(() => result.current.load(''));
    await act(async () => requests[1].resolve({ snapshots: [] }));
    expect(result.current.state).toEqual({ status: 'empty' });

    act(() => result.current.load(''));
    await act(async () => requests[2].reject(failure));
    expect(result.current.state).toEqual({ status: 'failed', error: failure });
  });

  it('ignores an old answer that arrives before the newer one', async () => {
    const requests = controlledFetches();
    const { result } = renderHook(() => useHistory());
    act(() => result.current.load('https://example.test/b.json'));
    act(() => result.current.load('https://example.test/c.json'));

    await act(async () => requests[0].resolve(historyOf('a')));
    await act(async () => requests[1].reject(failure));
    expect(result.current.state).toEqual({ status: 'loading' });

    await act(async () => requests[2].resolve(historyOf('c')));
    expect(result.current.state).toMatchObject({ status: 'ready', history: historyOf('c') });
  });

  it('ignores an old answer that arrives after the newer one', async () => {
    const requests = controlledFetches();
    const { result } = renderHook(() => useHistory());
    act(() => result.current.load('https://example.test/b.json'));

    await act(async () => requests[1].resolve(historyOf('b')));
    await act(async () => requests[0].resolve(historyOf('a')));
    expect(result.current.source).toBe('https://example.test/b.json');
    expect(result.current.state).toMatchObject({ status: 'ready', history: historyOf('b') });
  });

  describe('timeout and cancel (#109)', () => {
    it('passes an abort signal for https and github sources', async () => {
      fetchHistory.mockResolvedValue(historyOf('a'));
      const { result } = renderHook(() => useHistory());
      await waitFor(() => expect(result.current.state.status).toBe('ready'));

      act(() => result.current.load('github://o/r/main/h.json'));
      await waitFor(() => expect(result.current.state.status).toBe('ready'));
      act(() => result.current.load('https://example.test/h.json'));
      await waitFor(() => expect(result.current.state.status).toBe('ready'));

      const signals = fetchHistory.mock.calls.map(call => call[3]);
      expect(signals).toHaveLength(3);
      for (const signal of signals) expect(signal).toBeInstanceOf(AbortSignal);
      // Each new load cancels the one before it.
      expect(signals.map(signal => signal instanceof AbortSignal && signal.aborted)).toEqual([true, true, false]);
    });

    it('ends a request that takes too long with a clear message', () => {
      vi.useFakeTimers();
      try {
        controlledFetches();
        const { result } = renderHook(() => useHistory());
        const signal = fetchHistory.mock.calls[0][3] as AbortSignal;
        expect(signal.aborted).toBe(false);

        act(() => { vi.advanceTimersByTime(api.REQUEST_TIMEOUT_MS); });

        expect(signal.aborted).toBe(true);
        expect(result.current.state.status).toBe('failed');
        expect((result.current.state as { error: Error }).error.message).toContain('Loading took longer than 30 seconds');
      } finally {
        vi.useRealTimers();
      }
    });

    it('cancels the running request and shows a cancel message', () => {
      const requests = controlledFetches();
      const { result } = renderHook(() => useHistory());
      const signal = fetchHistory.mock.calls[0][3] as AbortSignal;

      act(() => result.current.cancel());

      expect(signal.aborted).toBe(true);
      expect(result.current.state.status).toBe('failed');
      expect((result.current.state as { error: Error }).error.message).toBe('Loading was cancelled.');
      // A late answer or error from the cancelled request changes nothing.
      return act(async () => requests[0].reject(new Error('aborted'))).then(() => {
        expect((result.current.state as { error: Error }).error.message).toBe('Loading was cancelled.');
      });
    });

    it('cancels the old request when another source is loaded and never shows its error', async () => {
      const requests = controlledFetches();
      const { result } = renderHook(() => useHistory());
      const first = fetchHistory.mock.calls[0][3] as AbortSignal;
      act(() => result.current.load('github://o/r/main/h.json'));
      const second = fetchHistory.mock.calls[1][3] as AbortSignal;
      expect(first.aborted).toBe(true);
      expect(second.aborted).toBe(false);

      await act(async () => requests[0].reject(new Error('aborted')));
      expect(result.current.state).toEqual({ status: 'loading' });
      await act(async () => requests[1].resolve(historyOf('new')));
      expect(result.current.state).toMatchObject({ status: 'ready', history: historyOf('new') });
    });

    it('cancels the running request when the page unmounts', () => {
      controlledFetches();
      const { result, unmount } = renderHook(() => useHistory());
      const signal = fetchHistory.mock.calls[0][3] as AbortSignal;
      act(() => result.current.load('https://example.test/b.json'));
      const next = fetchHistory.mock.calls[1][3] as AbortSignal;
      expect(signal.aborted).toBe(true);
      expect(next.aborted).toBe(false);
      unmount();
      expect(next.aborted).toBe(true);
    });
  });
});

describe('useSecondHistory', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(api.githubFetchInfo).mockReturnValue(info);
  });

  it('loads nothing until a source is given', () => {
    const { result } = renderHook(() => useSecondHistory());
    expect(result.current).toMatchObject({ source: null, state: null });
    expect(fetchHistory).not.toHaveBeenCalled();
  });

  it('loads a source, keeps a failure to itself, and clears', async () => {
    const requests = controlledFetches();
    const { result } = renderHook(() => useSecondHistory());

    act(() => result.current.load('https://example.test/b.json'));
    expect(result.current).toMatchObject({ source: 'https://example.test/b.json', state: { status: 'loading' } });
    await act(async () => requests[0].reject(new Error('broken')));
    expect(result.current.state).toMatchObject({ status: 'failed', error: { message: 'broken' } });

    act(() => result.current.load('https://example.test/c.json'));
    await act(async () => requests[1].resolve(historyOf('c')));
    expect(result.current.state).toEqual({ status: 'ready', history: historyOf('c'), fetchInfo: null });

    act(() => result.current.clear());
    expect(result.current).toMatchObject({ source: null, state: null });
    expect(fetchHistory).toHaveBeenCalledTimes(2);
  });

  it('ignores an answer that arrives after clearing', async () => {
    const requests = controlledFetches();
    const { result } = renderHook(() => useSecondHistory());
    act(() => result.current.load('https://example.test/b.json'));
    act(() => result.current.clear());
    await act(async () => requests[0].resolve(historyOf('b')));
    expect(result.current.state).toBeNull();
  });
});

describe('useHistory with an index', () => {
  const entries = [{ name: 'Token', path: 'token/history.json' }];
  const contracts: ContractLoad[] = [{
    name: 'Token',
    path: 'token/history.json',
    source: 'https://example.test/token/history.json',
    status: 'ready',
    history: historyOf('aaaaaaa'),
    error: null,
    fetchInfo: null,
  }];
  const set = { kind: 'index' as const, index: { entries }, contracts };

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(api.githubFetchInfo).mockReturnValue(info);
    fetchHistory.mockResolvedValue(historyOf('sample'));
  });

  it('loads an index source through fetchHistorySet, not the single-history loader', async () => {
    fetchSet.mockResolvedValue(set);
    const { result } = renderHook(() => useHistory());

    act(() => result.current.load('https://example.test/index.json'));
    await waitFor(() => expect(result.current.state).toEqual({
      status: 'index', index: set.index, contracts, fetchInfo: null,
    }));
    expect(fetchSet).toHaveBeenCalledExactlyOnceWith('https://example.test/index.json', undefined, expect.any(AbortSignal));
    // Only the sample data loaded on mount went through the single-history loader.
    expect(fetchHistory).toHaveBeenCalledExactlyOnceWith('', undefined, undefined, expect.any(AbortSignal));
  });

  it('keeps the index on screen while it reloads', async () => {
    let resolve: (value: typeof set) => void = () => {};
    fetchSet.mockImplementation(() => new Promise(res => { resolve = res; }));
    const { result } = renderHook(() => useHistory());
    act(() => result.current.load('https://example.test/index.json'));
    await act(async () => resolve(set));

    act(() => result.current.load('https://example.test/index.json'));
    expect(result.current.state).toMatchObject({ status: 'index', contracts });
    expect(result.current.refresh).toEqual({ status: 'refreshing' });
    await act(async () => resolve({ ...set, contracts: [] }));
    expect(result.current.state).toMatchObject({ status: 'index', contracts: [] });
    expect(result.current.refresh).toBeNull();
  });

  it('drops the index at once when another source is loaded', async () => {
    fetchSet.mockResolvedValue(set);
    fetchHistory.mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useHistory());
    act(() => result.current.load('https://example.test/index.json'));
    await waitFor(() => expect(result.current.state.status).toBe('index'));

    act(() => result.current.load('https://example.test/history.json'));
    expect(result.current.state).toEqual({ status: 'loading' });
  });
});
