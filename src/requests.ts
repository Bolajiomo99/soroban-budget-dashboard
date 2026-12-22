// Every host the site's code contacts (#168). The privacy panel, docs/self-hosting.md and the
// Content Security Policy are compared with this list by src/requests.test.ts, and the browser
// tests record what is really requested. A new host has to be added here first.

export interface SiteRequest {
  // The texts are in i18n/privacy.ts: privacy.<id>.when and privacy.<id>.sees.
  id: 'site' | 'source' | 'github';
  // A fixed host, or null: this site's own host, or the host the reader enters.
  host: string | null;
  // The sources the Content Security Policy needs for it, by directive.
  policy: Record<string, string[]>;
}

export const REQUESTS: SiteRequest[] = [
  {
    id: 'site',
    host: null,
    policy: {
      'default-src': ["'self'"],
      'script-src': ["'self'"],
      'style-src': ["'self'"],
      'font-src': ["'self'"],
      'img-src': ["'self'"],
      'connect-src': ["'self'"],
    },
  },
  // Any https host, because the reader chooses it.
  { id: 'source', host: null, policy: { 'connect-src': ['https:'] } },
  // Allowed by https: above; named because the code contacts it for a repository.
  { id: 'github', host: 'api.github.com', policy: {} },
];

// Pictures the page makes itself (the tab icon, a saved chart). Nothing is requested for them.
export const NOT_REQUESTS: Record<string, string[]> = { 'img-src': ['data:'] };

// Hosts the page only links to. They are contacted when the reader opens the link, not before.
export const LINKED_HOSTS = ['budgetgate.github.io', 'github.com', 'vercel.com', 'docs.github.com', 'raw.githubusercontent.com', 'gist.githubusercontent.com', 'gitlab.com'];

export const HOST_POLICY_URL = 'https://vercel.com/legal/privacy-policy';
export const GITHUB_POLICY_URL = 'https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement';

// Change the date with the texts in i18n/privacy.ts. The history link shows every earlier version.
export const PRIVACY_DATE = '2026-12-22';
export const PRIVACY_HISTORY_URL = 'https://github.com/BudgetGate/soroban-budget-dashboard/commits/main/src/i18n/privacy.ts';
