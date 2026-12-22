import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchHistorySet, fetchSnapshotHistory, githubFetchInfo, isIndexSource, RateLimitError, REQUEST_TIMEOUT_MS, resolveDataSource, subscribeHistoryProgress } from './api';
import type { ContractLoad, FetchInfo, HistoryIndex, HistorySet, LoadProgress, SnapshotHistory } from './api';

export type { FetchInfo } from './api';

export type HistoryState =
  | { status: 'loading' }
  // At least one snapshot. fetchInfo is null unless the source is a github:// URL.
  | { status: 'ready'; history: SnapshotHistory; fetchInfo: FetchInfo | null }
  // An index loaded. Each contract has its own state, so a bad one does not hide the rest.
  | { status: 'index'; index: HistoryIndex; contracts: ContractLoad[]; fetchInfo: FetchInfo | null }
  | { status: 'empty' }
  | { status: 'rate-limited'; error: RateLimitError }
  | { status: 'failed'; error: Error };

// What happened to a reload of the history on the page, which stays in `state` meanwhile.
export type RefreshState =
  | { status: 'refreshing' }
  // loadedAt is when the history still on the page was loaded.
  | { status: 'failed'; error: Error; failedAt: Date; loadedAt: Date };

type KeptState = Extract<HistoryState, { status: 'ready' | 'index' }>;

const LOADING: HistoryState = { status: 'loading' };
const REFRESHING: RefreshState = { status: 'refreshing' };

function fetchInfoFor(source: string): FetchInfo | null {
  return source.startsWith('github://') ? githubFetchInfo(source) : null;
}

function loadedState(source: string, result: HistorySet): HistoryState {
  if (result.kind === 'index') {
    return { status: 'index', index: result.index, contracts: result.contracts, fetchInfo: fetchInfoFor(source) };
  }
  const { history } = result;
  if (history.snapshots.length === 0) return { status: 'empty' };
  let resolved = source;
  try {
    resolved = resolveDataSource(source);
  } catch {
    // An invalid source fails inside fetchSnapshotHistory and never reaches this state.
  }
  return { status: 'ready', history, fetchInfo: resolved.startsWith('github://') ? githubFetchInfo(resolved) : null };
}

function failedState(error: unknown): HistoryState {
  if (error instanceof RateLimitError) return { status: 'rate-limited', error };
  return { status: 'failed', error: error instanceof Error ? error : new Error(String(error)) };
}

const CANCELLED_MESSAGE = 'Loading was cancelled.';
const TIMEOUT_MESSAGE = `Loading took longer than ${REQUEST_TIMEOUT_MS / 1000} seconds and stopped. Check the data source address and your connection, then try again.`;

interface Loaded {
  source: string;
  state: KeptState;
  loadedAt: Date;
}

// Every load is a new object, and a result counts only for the load it belongs to, so an old
// answer can never be shown for a newer request. A null request loads nothing.
function useHistoryRequest(initial: { source: string } | null) {
  const [request, setRequest] = useState(initial);
  const [result, setResult] = useState<{ request: object; state: HistoryState; at: Date } | null>(null);
  // The last history that loaded, for as long as its source is the current one.
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  // Download progress while the current request reads its body (#110).
  const [progress, setProgress] = useState<LoadProgress | null>(null);
  // Cancels the request that is running now (#109).
  const cancelRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (!request) return;
    let current = true;
    const controller = new AbortController();
    const finish = (state: HistoryState) => {
      if (!current) return;
      const at = new Date();
      setProgress(null);
      setResult({ request, state, at });
      if (state.status === 'ready' || state.status === 'index') setLoaded({ source: request.source, state, loadedAt: at });
      else if (state.status === 'empty') setLoaded(null);
    };
    // A timeout or a cancel stops the request and shows its own message, never the new source's error.
    const stop = (error: Error) => {
      if (!current) return;
      current = false;
      controller.abort();
      setProgress(null);
      setResult({ request, state: { status: 'failed', error }, at: new Date() });
    };
    const timer = window.setTimeout(() => stop(new Error(TIMEOUT_MESSAGE)), REQUEST_TIMEOUT_MS);
    cancelRef.current = () => stop(new Error(CANCELLED_MESSAGE));
    let expected = request.source;
    try {
      expected = resolveDataSource(request.source);
    } catch {
      // An invalid source fails before any bytes are read.
    }
    const unsubscribe = subscribeHistoryProgress((source, received, total) => {
      if (current && source === expected) setProgress({ received, total });
    });
    const loadPromise = isIndexSource(request.source)
      ? fetchHistorySet(request.source, undefined, controller.signal)
      : fetchSnapshotHistory(request.source, undefined, undefined, controller.signal).then(history => ({ kind: 'history' as const, history }));
    loadPromise.then(
      result => { if (current) window.clearTimeout(timer); finish(loadedState(request.source, result)); },
      (error: unknown) => {
        if (!current) return;
        window.clearTimeout(timer);
        finish(failedState(error));
      },
    );
    return () => {
      current = false;
      window.clearTimeout(timer);
      controller.abort();
      cancelRef.current = () => {};
      unsubscribe();
    };
  }, [request]);

  const load = useCallback((source: string) => {
    setLoaded(previous => (previous?.source === source ? previous : null));
    setProgress(null);
    setRequest({ source });
  }, []);
  const cancel = useCallback(() => cancelRef.current(), []);
  const clear = useCallback(() => {
    setLoaded(null);
    setProgress(null);
    setRequest(null);
  }, []);

  const answer = request && result?.request === request ? result : null;
  // The state of the current request alone.
  const latest = request && (answer?.state ?? LOADING);
  // The same, except that a reload of the same source keeps the history that loaded last, and
  // `refresh` says how the reload is going.
  let state = latest;
  let refresh: RefreshState | null = null;
  if (loaded && state?.status === 'loading') {
    state = loaded.state;
    refresh = REFRESHING;
  } else if (loaded && answer && (answer.state.status === 'failed' || answer.state.status === 'rate-limited')) {
    refresh = { status: 'failed', error: answer.state.error, failedAt: answer.at, loadedAt: loaded.loadedAt };
    state = loaded.state;
  }
  return { request, latest, state, refresh, load, cancel, clear, progress };
}

// Loads the history of a source: '' is the sample data, shown first unless `initialSource` names
// another (a live example opened by its address, #104). load() with the same source
// reloads it: the loaded history stays in `state` and `refresh` says how the reload is going.
// Loading another source drops the old history at once.
export function useHistory(initialSource = ''): {
  source: string;
  state: HistoryState;
  refresh: RefreshState | null;
  progress: LoadProgress | null;
  load: (source: string) => void;
  cancel: () => void;
} {
  const { request, state, refresh, load, cancel, progress } = useHistoryRequest({ source: initialSource });
  return { source: request?.source ?? '', state: state ?? LOADING, refresh, load, cancel, progress };
}

// A second, independent history, empty until a source is loaded: its loading and errors never
// touch the first. clear() empties it again.
export function useSecondHistory(): {
  source: string | null;
  state: HistoryState | null;
  load: (source: string) => void;
  clear: () => void;
} {
  const { request, latest, load, clear } = useHistoryRequest(null);
  return { source: request?.source ?? null, state: latest, load, clear };
}
