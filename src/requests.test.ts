import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import vercel from '../vercel.json';
import selfHosting from '../docs/self-hosting.md?raw';
import readme from '../README.md?raw';
import { clearGithubCache, fetchGithubTags, fetchHistorySet, fetchSnapshotHistory } from './api';
import { dictionaries } from './i18n/core';
import { LINKED_HOSTS, NOT_REQUESTS, PRIVACY_DATE, REQUESTS } from './requests';

const code = import.meta.glob<string>(
  ['./**/*.{ts,tsx}', '!./**/*.test.{ts,tsx}', '../public/*.js', '../index.html', '../embed.html'],
  { query: '?raw', import: 'default', eager: true },
);
// The style sheet is not here, because Vitest gives an empty text for it; scripts/fonts.test.ts reads it.
const REQUEST_HOSTS = REQUESTS.flatMap(request => request.host ?? []);
// Names in an XML document, not addresses.
const NAMESPACES = ['www.w3.org'];
// The site's own address, for shared links and search engines.
const OWN_HOST = 'budgetgate-dashboard.vercel.app';

function withoutComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
}

describe('the list of requests', () => {
  it('names every host the code mentions', () => {
    const known = new Set([...REQUEST_HOSTS, ...LINKED_HOSTS, ...NAMESPACES, OWN_HOST]);
    const unknown: string[] = [];
    for (const [file, text] of Object.entries(code)) {
      for (const match of withoutComments(text).matchAll(/(?:https?:|wss?:|["'`(])\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi)) {
        if (!known.has(match[1].toLowerCase())) unknown.push(`${file}: ${match[1]}`);
      }
    }
    expect(unknown).toEqual([]);
  });

  it('knows the only file that requests data, and that it names no other host', () => {
    const requesting = Object.entries(code)
      .filter(([, text]) => /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|importScripts/.test(withoutComments(text)))
      .map(([file]) => file)
      .sort();
    expect(requesting).toEqual(['./api.ts', './useNewVersion.ts']);
    const hosts = new Set([...withoutComments(code['./api.ts']).matchAll(/https:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi)].map(m => m[1]));
    // github.com is only an example in a message.
    hosts.delete('github.com');
    expect([...hosts]).toEqual(REQUEST_HOSTS);
  });

  it('is exactly what the Content Security Policy allows', () => {
    const allowed: Record<string, Set<string>> = {};
    for (const policy of [...REQUESTS.map(request => request.policy), NOT_REQUESTS]) {
      for (const [directive, sources] of Object.entries(policy)) {
        allowed[directive] = new Set([...(allowed[directive] ?? []), ...sources]);
      }
    }
    for (const rule of vercel.headers) {
      const csp = rule.headers.find(header => header.key === 'Content-Security-Policy')?.value ?? '';
      const loading = Object.fromEntries(csp.split(';').map(part => part.trim().split(/\s+/))
        .filter(([name]) => name.endsWith('-src') && name !== 'object-src')
        .map(([name, ...sources]) => [name, new Set(sources)]));
      expect(loading).toEqual(allowed);
      // The self-hosting guide gives the same policy.
      expect(selfHosting).toContain(csp);
    }
  });

  it('is in the self-hosting guide and linked from the README', () => {
    const section = /## What the site requests([\s\S]*?)\n## /.exec(selfHosting)?.[1] ?? '';
    for (const host of REQUEST_HOSTS) expect(section).toContain(host);
    for (const { id } of REQUESTS) expect(section.toLowerCase()).toContain(dictionaries.en[`privacy.${id}.name`].toLowerCase());
    expect(section.match(/^\| (?!Host|---)/gm)).toHaveLength(REQUESTS.length);
    expect(readme).toContain('https://budgetgate-dashboard.vercel.app/#privacy');
  });

  it('has a date and texts in every language', () => {
    expect(PRIVACY_DATE).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    for (const language of Object.values(dictionaries)) {
      for (const { id } of REQUESTS) {
        for (const part of ['name', 'when', 'sees']) expect(language[`privacy.${id}.${part}`]).toBeTruthy();
      }
    }
  });
});

describe('an address the reader enters', () => {
  const requested: { url: string; init?: RequestInit }[] = [];
  const body = JSON.stringify({ snapshots: [] });

  beforeEach(() => {
    requested.length = 0;
    clearGithubCache();
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      requested.push({ url: String(url), init });
      const text = String(url).endsWith('index.json') ? JSON.stringify([{ name: 'Token', path: 'token/history.json' }])
        : String(url).includes('/tags') ? '[]' : body;
      return new Response(text, { headers: { 'content-type': 'application/vnd.github.v3.raw' } });
    }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['https://example.com/a/history.json?token=secret', 'example.com'],
    ['http://localhost:8000/history.json', 'localhost:8000'],
    ['github://owner/repo/main/history.json', 'api.github.com'],
    ['owner/repo', 'api.github.com'],
    ['https://github.com/owner/repo', 'api.github.com'],
  ])('%s is sent to %s only', async (address, host) => {
    await fetchSnapshotHistory(address);
    expect(requested.map(r => new URL(r.url).host)).toEqual([host]);
    // Nothing is added to the request: no body, no credentials for another site.
    for (const { init } of requested) {
      expect(init?.body).toBeUndefined();
      expect(init?.credentials).toBeUndefined();
    }
  });

  it('sends the paths of an index.json to its own host only', async () => {
    await fetchHistorySet('https://example.com/data/index.json');
    expect(requested.map(r => r.url)).toEqual(['https://example.com/data/index.json', 'https://example.com/data/token/history.json']);
  });

  it('asks GitHub for release tags by repository only', async () => {
    await fetchGithubTags('owner', 'repo');
    expect(requested.map(r => r.url)).toEqual(['https://api.github.com/repos/owner/repo/tags?per_page=100']);
  });

  it('requests nothing for the sample data', async () => {
    await fetchSnapshotHistory('');
    expect(requested).toEqual([]);
  });
});
