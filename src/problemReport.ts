// What "Report a problem" fills in on the bug form. The kind of source is named, never its address.
import { resolveDataSource } from './api';
import { BUG_FORM_URL } from './siteLinks';

// The options of .github/ISSUE_TEMPLATE/01-bug.yml, word for word, or GitHub ignores them
// (src/problemReport.test.ts compares them).
export const SOURCE_KINDS = {
  sample: 'Built-in sample data (no address entered)',
  https: 'An https:// address that returns JSON',
  github: 'A github://owner/repo/branch/path address',
  localhost: 'A file served over http://localhost',
  other: 'Something else, or not sure',
} as const;
export const PLACES = {
  live: 'The live site, budgetgate-dashboard.vercel.app',
  preview: 'A pull request preview on Vercel',
  dev: 'A local development server (npm run dev)',
  own: 'A local or self-hosted production build',
} as const;

export type SourceKind = keyof typeof SOURCE_KINDS;

export function sourceKind(source: string): SourceKind {
  let url: string;
  try {
    url = resolveDataSource(source);
  } catch {
    return 'other';
  }
  if (url === '') return 'sample';
  if (url.startsWith('github://')) return 'github';
  if (/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/i.test(url)) return 'localhost';
  return /^https:\/\//i.test(url) ? 'https' : 'other';
}

export function placeOf(hostname: string, dev: boolean): keyof typeof PLACES {
  if (dev) return 'dev';
  if (hostname === 'budgetgate-dashboard.vercel.app') return 'live';
  return hostname.endsWith('.vercel.app') ? 'preview' : 'own';
}

export interface ProblemReport {
  version: string;
  browser: string;
  source: string;
  place: string;
}

export function reportUrl(report: ProblemReport): string {
  const url = new URL(BUG_FORM_URL);
  url.searchParams.set('version', report.version);
  url.searchParams.set('browser', report.browser);
  url.searchParams.set('source-kind', report.source);
  url.searchParams.set('where-seen', report.place);
  return url.toString();
}
