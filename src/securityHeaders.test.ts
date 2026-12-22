import { describe, it, expect } from 'vitest';
import vercel from '../vercel.json';

// The headers Vercel sends for a path: those of every rule whose source matches it.
function headersFor(path: string): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const rule of vercel.headers) {
    if (!new RegExp(`^${rule.source}$`).test(path)) continue;
    for (const header of rule.headers) headers[header.key] = header.value;
  }
  return headers;
}

function cspDirectives(value: string): Map<string, string[]> {
  const directives = new Map<string, string[]>();
  for (const part of value.split(';')) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    if (tokens.length > 0) directives.set(tokens[0].toLowerCase(), tokens.slice(1));
  }
  return directives;
}

// The policy must keep the protections the site relies on, and must not be weakened.
describe('security headers in vercel.json', () => {
  const headers = headersFor('/');

  it('applies the main headers to every path but the embeddable chart page', () => {
    expect(vercel.headers.map(rule => rule.source)).toEqual(['/((?!embed\\.html).*)', '/embed.html']);
    for (const path of ['/', '/index.html', '/assets/main.js', '/embed', '/embedded', '/embeds/x']) {
      expect(headersFor(path)).toEqual(headers);
    }
  });

  it('lets only embed.html be framed, with the same policy otherwise', () => {
    const embed = headersFor('/embed.html');
    expect(embed['X-Frame-Options']).toBeUndefined();
    const embedCsp = cspDirectives(embed['Content-Security-Policy'] ?? '');
    const mainCsp = cspDirectives(headers['Content-Security-Policy'] ?? '');
    expect(embedCsp.get('frame-ancestors')).toEqual(['*']);
    embedCsp.delete('frame-ancestors');
    mainCsp.delete('frame-ancestors');
    expect(embedCsp).toEqual(mainCsp);
    for (const key of ['X-Content-Type-Options', 'Referrer-Policy', 'Permissions-Policy']) {
      expect(embed[key]).toBe(headers[key]);
    }
  });

  it('sends X-Frame-Options, nosniff, the referrer policy and the permissions policy', () => {
    expect(headers['X-Frame-Options']).toBe('DENY');
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['Referrer-Policy']).toBe('no-referrer');
    expect(headers['Permissions-Policy']).toBe('camera=(), microphone=(), geolocation=()');
  });

  it('keeps the Content Security Policy from weakening', () => {
    const csp = cspDirectives(headers['Content-Security-Policy'] ?? '');
    expect(csp.get('default-src')).toEqual(["'self'"]);
    expect(csp.get('script-src')).toEqual(["'self'"]);
    expect(csp.get('object-src')).toEqual(["'none'"]);
    expect(csp.get('base-uri')).toEqual(["'self'"]);
    expect(csp.get('form-action')).toEqual(["'self'"]);
    expect(csp.get('frame-ancestors')).toEqual(["'none'"]);
    expect(csp.get('font-src')).toEqual(["'self'"]);
    expect(csp.get('img-src')).toEqual(["'self'", 'data:']);
    expect(csp.get('connect-src')).toEqual(["'self'", 'https:']);

    // No 'unsafe-inline': React and Recharts set styles from code, which the policy does not limit.
    expect(csp.get('style-src')).toEqual(["'self'"]);

    for (const tokens of csp.values()) {
      expect(tokens).not.toContain("'unsafe-eval'");
      expect(tokens).not.toContain("'unsafe-inline'");
      expect(tokens).not.toContain('*');
      expect(tokens).not.toContain('http:');
    }
  });
});
