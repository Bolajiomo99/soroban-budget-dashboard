// Explains a request for a data source that the browser stopped without an answer (#107). fetch()
// then throws a bare TypeError ("Failed to fetch"), the same for being offline, a wrong host and a
// server that does not let other websites read the file: the browser does not say which it was.
// What the page can know is told apart here: whether the browser says it is offline, whether this
// site's own Content Security Policy blocked the address, whether the address is on the reader's
// own computer or network, and, after an answer, whether it was a redirect to a sign-in page.
// HTTP errors and rate limits keep their own messages in api.ts.

export type FetchFailureKind =
  // navigator.onLine is false.
  | 'offline'
  // This site's policy (or the browser's rule against http on an https page) stopped the request.
  | 'blocked-by-policy'
  // localhost, a private IP address or a .local name.
  | 'local-address'
  // Any other request the browser stopped: offline without saying so, a wrong address, or a server
  // without Access-Control-Allow-Origin.
  | 'cross-origin'
  // The answer came after a redirect and is a web page, which is what a sign-in page looks like.
  | 'login-redirect';

// Hosts that send Access-Control-Allow-Origin: * for public files (checked 2026-12-22).
export const WORKING_HOSTS = 'raw.githubusercontent.com, gist.githubusercontent.com, GitHub Pages (<user>.github.io), or a github://owner/repo/branch/path address';

export class SourceFetchError extends Error {
  readonly kind: FetchFailureKind;
  // A plain-text report for a bug report, without the query, fragment or user info of any address.
  readonly technical: string;

  constructor(kind: FetchFailureKind, message: string, technical: string) {
    super(message);
    this.name = 'SourceFetchError';
    this.kind = kind;
    this.technical = technical;
  }
}

function ipv4(hostname: string): number[] | null {
  const parts = hostname.split('.');
  if (parts.length !== 4 || !parts.every(part => /^\d{1,3}$/.test(part))) return null;
  const numbers = parts.map(Number);
  return numbers.every(n => n <= 255) ? numbers : null;
}

// Whether a host name points to the reader's own computer or local network.
export function isLocalAddress(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (host === '::1' || host === '::' || /^f[cd][0-9a-f]{2}:/.test(host) || /^fe[89ab][0-9a-f]:/.test(host)) return true;
  const ip = ipv4(host);
  if (!ip) return false;
  const [a, b] = ip;
  return a === 127 || a === 10 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

// An address as it may go into a report or on screen: scheme, host, port and path only, so a
// token in the query, the fragment or the user info never leaves the page.
export function addressForReport(address: string): string {
  try {
    const url = new URL(address);
    return `${url.protocol}//${url.host}${url.pathname}${url.search || url.hash ? ' (query and fragment left out)' : ''}`;
  } catch {
    return '(not a valid address)';
  }
}

export interface FailureContext {
  address: string;
  // The browser's own message, e.g. "TypeError: Failed to fetch".
  cause: string;
  online: boolean;
  // This site's Content Security Policy reported that it blocked the address.
  policyBlocked: boolean;
  // The page's own origin, e.g. https://budgetgate-dashboard.vercel.app.
  pageOrigin: string;
  // Where a redirect ended, and what it answered, for a login redirect.
  finalAddress?: string;
  contentType?: string;
  now?: Date;
  userAgent?: string;
}

export function technicalReport(kind: string, context: FailureContext): string {
  const lines = [
    `Kind: ${kind}`,
    `Browser message: ${context.cause}`,
    `Address: ${addressForReport(context.address)}`,
  ];
  if (context.finalAddress) lines.push(`Redirected to: ${addressForReport(context.finalAddress)}`);
  if (context.contentType !== undefined) lines.push(`Content type: ${context.contentType || '(none)'}`);
  lines.push(
    `Browser online: ${context.online ? 'yes' : 'no'}`,
    `Blocked by this site's policy: ${context.policyBlocked ? 'yes' : 'not reported'}`,
    `Page: ${context.pageOrigin || '(unknown)'}`,
    `Time: ${(context.now ?? new Date()).toISOString()}`,
  );
  if (context.userAgent) lines.push(`Browser: ${context.userAgent}`);
  return lines.join('\n');
}

function hostOf(address: string): { protocol: string; host: string; hostname: string } | null {
  try {
    const url = new URL(address);
    return { protocol: url.protocol, host: url.host, hostname: url.hostname };
  } catch {
    return null;
  }
}

// The error for a request that the browser stopped without an answer.
export function explainFailedRequest(context: FailureContext): SourceFetchError {
  const target = hostOf(context.address);
  const host = target?.host ?? 'the data source';
  const pageHttps = context.pageOrigin.startsWith('https:');
  const report = (kind: FetchFailureKind) => technicalReport(kind, context);

  if (!context.online) {
    return new SourceFetchError('offline', 'Your browser reports that it is offline. Connect to the internet and load the data again.', report('offline'));
  }
  if (context.policyBlocked || (pageHttps && target?.protocol === 'http:')) {
    return new SourceFetchError(
      'blocked-by-policy',
      `This dashboard blocked the request to ${host} before it was sent: its security policy only lets it read https:// addresses${pageHttps && target?.protocol === 'http:' ? ', and browsers do not let an https page read an http address' : ''}. Serve the file over https, for example from ${WORKING_HOSTS}.${target && isLocalAddress(target.hostname) ? ' For a file on your own computer, run the dashboard there (npm run dev, or the Docker image, which serves a folder at /histories/).' : ''}`,
      report('blocked-by-policy'),
    );
  }
  if (target && isLocalAddress(target.hostname)) {
    return new SourceFetchError(
      'local-address',
      `${host} is on your own computer or local network. The browser could not read it: nothing may be listening there, or the server does not allow other websites to read it. Browsers only let a public website read a local address when that server sends Access-Control-Allow-Origin (and, in Chrome, allows private network access). Simpler: run the dashboard on the same computer (npm run dev, or the Docker image, which serves a folder at /histories/), or publish the file, for example on raw.githubusercontent.com.`,
      report('local-address'),
    );
  }
  return new SourceFetchError(
    'cross-origin',
    `The browser could not read ${host}, and it does not say why. Likely causes: you are offline; the address is wrong (the host does not exist or is down); the address forwards to a sign-in page; or the server does not allow other websites to read the file, because it does not send the Access-Control-Allow-Origin header. Hosts known to work: ${WORKING_HOSTS}.`,
    report('cross-origin'),
  );
}

// The error for an answer that came after a redirect and is a web page, as a sign-in page is.
export function loginRedirectError(context: FailureContext): SourceFetchError {
  const final = context.finalAddress ? hostOf(context.finalAddress) : null;
  return new SourceFetchError(
    'login-redirect',
    `The server sent the request on to ${final ? final.host : 'another page'} and answered with a web page instead of the file. That is usually a sign-in page: the file is private, or the address needs a login. The dashboard reads public files only, without signing in.`,
    technicalReport('login-redirect', context),
  );
}

// Listens for this site's Content Security Policy blocking an address while a request runs. The
// browser fires securitypolicyviolation as a separate task, so `blocked()` waits a moment.
export function watchPolicyViolations(address: string): { blocked: () => Promise<boolean>; stop: () => void } {
  if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') {
    return { blocked: async () => false, stop: () => {} };
  }
  let seen = false;
  let origin = '';
  try {
    origin = new URL(address).origin;
  } catch {
    // Not a valid address; fetch fails on its own.
  }
  const listener = (event: Event) => {
    const blockedURI = (event as SecurityPolicyViolationEvent).blockedURI ?? '';
    if (blockedURI === address || (origin && blockedURI.startsWith(origin))) seen = true;
  };
  document.addEventListener('securitypolicyviolation', listener);
  return {
    blocked: () => new Promise(resolve => setTimeout(() => resolve(seen), 50)),
    stop: () => document.removeEventListener('securitypolicyviolation', listener),
  };
}

// The technical text for any error shown on the error screen: a SourceFetchError's own report, or
// the error's name and message with every address replaced (it may hold a token).
export function errorReport(error: Error, now: Date = new Date()): string {
  if (error instanceof SourceFetchError) return error.technical;
  const message = `${error.name}: ${error.message}`.replace(/(?:https?|github):\/\/[^\s"'`<>)]+/gi, '[address left out]');
  return `${message}\nTime: ${now.toISOString()}`;
}
