import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchSnapshotHistory, RateLimitError } from './api';
import { addressForReport, errorReport, explainFailedRequest, isLocalAddress, SourceFetchError } from './fetchFailure';
import type { FailureContext } from './fetchFailure';

const NOW = new Date('2026-12-22T10:00:00Z');

function context(extra: Partial<FailureContext> = {}): FailureContext {
  return {
    address: 'https://files.example.test/history.json',
    cause: 'TypeError: Failed to fetch',
    online: true,
    policyBlocked: false,
    pageOrigin: 'https://budgetgate-dashboard.vercel.app',
    now: NOW,
    ...extra,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('isLocalAddress', () => {
  it.each(['localhost', 'app.localhost', '127.0.0.1', '127.8.0.1', '10.0.0.5', '172.16.0.1', '172.31.255.255', '192.168.1.20', '169.254.1.1', '0.0.0.0', '[::1]', 'fd12:3456::1', 'fe80::1', 'printer.local', 'nas.internal'])(
    '%s is local', host => expect(isLocalAddress(host)).toBe(true));

  it.each(['raw.githubusercontent.com', '172.32.0.1', '172.15.0.1', '192.169.0.1', '8.8.8.8', '1.2.3', 'localhost.example.com', '999.1.1.1'])(
    '%s is not local', host => expect(isLocalAddress(host)).toBe(false));
});

describe('addressForReport', () => {
  it('leaves out the query, fragment and user info', () => {
    expect(addressForReport('https://user:pass@files.example.test:8443/a/history.json?token=SECRET#x'))
      .toBe('https://files.example.test:8443/a/history.json (query and fragment left out)');
    expect(addressForReport('https://files.example.test/history.json')).toBe('https://files.example.test/history.json');
    expect(addressForReport('nonsense')).toBe('(not a valid address)');
  });
});

describe('explainFailedRequest', () => {
  it('mentions only being offline when the browser says it is offline', () => {
    const error = explainFailedRequest(context({ online: false }));
    expect(error.kind).toBe('offline');
    expect(error.message).toBe('Your browser reports that it is offline. Connect to the internet and load the data again.');
    expect(error.message).not.toMatch(/Access-Control|address is wrong/);
  });

  it('names the likely causes and hosts that work for any other stopped request', () => {
    const error = explainFailedRequest(context());
    expect(error.kind).toBe('cross-origin');
    expect(error.message).toMatch(/could not read files\.example\.test/);
    expect(error.message).toMatch(/you are offline/);
    expect(error.message).toMatch(/the address is wrong/);
    expect(error.message).toMatch(/does not allow other websites/);
    expect(error.message).toMatch(/Access-Control-Allow-Origin/);
    expect(error.message).toMatch(/raw\.githubusercontent\.com/);
  });

  it('says when this site\'s own policy blocked the address', () => {
    const error = explainFailedRequest(context({ policyBlocked: true, address: 'ftp-ish.example.test' }));
    expect(error.kind).toBe('blocked-by-policy');
    expect(error.message).toMatch(/security policy only lets it read https:\/\/ addresses/);
  });

  it('treats http on an https page as blocked, and adds the local advice for a local address', () => {
    const error = explainFailedRequest(context({ address: 'http://localhost:8080/history.json' }));
    expect(error.kind).toBe('blocked-by-policy');
    expect(error.message).toMatch(/browsers do not let an https page read an http address/);
    expect(error.message).toMatch(/run the dashboard there/);
  });

  it('explains an address on the reader\'s own network', () => {
    const error = explainFailedRequest(context({ address: 'https://192.168.1.20/history.json' }));
    expect(error.kind).toBe('local-address');
    expect(error.message).toMatch(/192\.168\.1\.20 is on your own computer or local network/);
  });

  it('explains a local address on a page that is itself served over http', () => {
    const error = explainFailedRequest(context({ address: 'http://localhost:9000/history.json', pageOrigin: 'http://localhost:5173' }));
    expect(error.kind).toBe('local-address');
  });

  it('keeps tokens out of the message and the technical report', () => {
    const error = explainFailedRequest(context({ address: 'https://me:pw@files.example.test/history.json?token=SECRET', userAgent: 'TestBrowser/1' }));
    expect(error.message).not.toMatch(/SECRET|pw/);
    expect(error.technical).not.toMatch(/SECRET|pw@/);
    expect(error.technical).toBe([
      'Kind: cross-origin',
      'Browser message: TypeError: Failed to fetch',
      'Address: https://files.example.test/history.json (query and fragment left out)',
      'Browser online: yes',
      'Blocked by this site\'s policy: not reported',
      'Page: https://budgetgate-dashboard.vercel.app',
      'Time: 2026-12-22T10:00:00.000Z',
      'Browser: TestBrowser/1',
    ].join('\n'));
  });
});

describe('errorReport', () => {
  it('replaces any address in another error\'s message', () => {
    const report = errorReport(new Error('Failed at https://x.test/h.json?token=SECRET and github://o/r/b/p'), NOW);
    expect(report).toBe('Error: Failed at [address left out] and [address left out]\nTime: 2026-12-22T10:00:00.000Z');
  });
});

describe('fetchSnapshotHistory failures (#107)', () => {
  const failed = () => vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));

  it('explains a request the browser stopped', async () => {
    vi.stubGlobal('fetch', failed());
    const error = await fetchSnapshotHistory('https://files.example.test/history.json').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SourceFetchError);
    expect((error as SourceFetchError).kind).toBe('cross-origin');
    expect((error as Error).message).toMatch(/Access-Control-Allow-Origin/);
  });

  it('says only "offline" when the browser reports it', async () => {
    vi.stubGlobal('fetch', failed());
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const error = await fetchSnapshotHistory('https://files.example.test/history.json').catch((e: unknown) => e);
    expect((error as SourceFetchError).kind).toBe('offline');
  });

  it('says "offline" for a github:// read too, and keeps the GitHub message otherwise', async () => {
    vi.stubGlobal('fetch', failed());
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const offline = await fetchSnapshotHistory('github://o/r/main/offline.json').catch((e: unknown) => e);
    expect((offline as SourceFetchError).kind).toBe('offline');
    vi.restoreAllMocks();
    const online = await fetchSnapshotHistory('github://o/r/main/online.json').catch((e: unknown) => e);
    expect((online as Error).message).toBe('GitHub API fetch failed: Failed to fetch');
  });

  it('recognises a block reported by this site\'s security policy', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (address: string) => {
      const event = new Event('securitypolicyviolation');
      Object.defineProperty(event, 'blockedURI', { value: address });
      document.dispatchEvent(event);
      throw new TypeError('Failed to fetch');
    }));
    const error = await fetchSnapshotHistory('https://blocked.example.test/history.json').catch((e: unknown) => e);
    expect((error as SourceFetchError).kind).toBe('blocked-by-policy');
  });

  it('explains a local address', async () => {
    vi.stubGlobal('fetch', failed());
    const error = await fetchSnapshotHistory('https://127.0.0.1:8443/history.json').catch((e: unknown) => e);
    expect((error as SourceFetchError).kind).toBe('local-address');
  });

  it('recognises a redirect to a sign-in page', async () => {
    const response = new Response('<!doctype html><title>Sign in</title>', { headers: { 'content-type': 'text/html; charset=utf-8' } });
    Object.defineProperty(response, 'redirected', { value: true });
    Object.defineProperty(response, 'url', { value: 'https://login.example.test/sign-in?next=%2Fhistory.json' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
    const error = await fetchSnapshotHistory('https://files.example.test/history.json').catch((e: unknown) => e);
    expect((error as SourceFetchError).kind).toBe('login-redirect');
    expect((error as Error).message).toMatch(/login\.example\.test/);
    expect((error as Error).message).toMatch(/sign-in page/);
    expect((error as SourceFetchError).technical).toMatch(/Redirected to: https:\/\/login\.example\.test\/sign-in \(query and fragment left out\)/);
  });

  it('still reads JSON that arrives after a redirect', async () => {
    const body = JSON.stringify({ snapshots: [] });
    const response = new Response(body, { headers: { 'content-type': 'text/html' } });
    Object.defineProperty(response, 'redirected', { value: true });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
    await expect(fetchSnapshotHistory('https://files.example.test/history.json')).resolves.toEqual({ snapshots: [] });
  });

  it('says that a web page came back instead of JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html></html>', { headers: { 'content-type': 'text/html' } })));
    await expect(fetchSnapshotHistory('https://files.example.test/history.json')).rejects.toThrow(
      'The data source did not return JSON. It answered with a web page (HTML)');
  });

  it('keeps HTTP errors and rate limits as they were', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 500, statusText: 'Server Error' })));
    await expect(fetchSnapshotHistory('https://files.example.test/history.json')).rejects.toThrow('Failed to fetch history: HTTP 500 Server Error');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 429 })));
    await expect(fetchSnapshotHistory('https://files.example.test/history.json')).rejects.toBeInstanceOf(RateLimitError);
  });
});
