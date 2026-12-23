// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildCommit } from './build-info.ts';
import { headersFor, redirectFor } from './site-rules.ts';
import type { VercelConfig } from './site-rules.ts';

const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as VercelConfig;
const DOCS = 'https://budgetgate.github.io/docs/dashboard/';

describe('vercel.json', () => {
  it.each(['/docs', '/docs/', '/docs/core', '/docs/core/usage'])('sends %s to the documentation', path => {
    expect(redirectFor(vercel, path)).toEqual({ status: 307, location: DOCS });
  });

  it.each(['/', '/docsx', '/a/docs', '/embed.html'])('leaves %s alone', path => {
    expect(redirectFor(vercel, path)).toBeNull();
  });

  it('sends the security headers for an unknown address', () => {
    expect(headersFor(vercel, '/no/such/page')).toEqual(headersFor(vercel, '/'));
    expect(headersFor(vercel, '/no/such/page').get('X-Frame-Options')).toBe('DENY');
  });
});

describe('buildCommit', () => {
  let folder = '';
  beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'build-info-')); });
  afterEach(() => rmSync(folder, { recursive: true }));
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.test', ...args], { cwd: folder, encoding: 'utf8' }).trim();

  it('prefers a given commit, and ignores one that is not a commit', () => {
    expect(buildCommit(folder, { BUDGETGATE_COMMIT: 'ABCDEF1', VERCEL_GIT_COMMIT_SHA: '1234567' })).toBe('abcdef1');
    expect(buildCommit(folder, { BUDGETGATE_COMMIT: '', VERCEL_GIT_COMMIT_SHA: '1234567' })).toBe('1234567');
    expect(buildCommit(folder, { VERCEL_GIT_COMMIT_SHA: 'main"><script>' })).toBeNull();
  });

  it('is unknown without Git information', () => {
    expect(buildCommit(folder, {})).toBeNull();
  });

  it('reads the checked-out commit, but not that of a repository around an unpacked archive', () => {
    git('init', '-q');
    git('commit', '-q', '--allow-empty', '-m', 'x');
    expect(buildCommit(folder, {})).toBe(git('rev-parse', 'HEAD'));
    mkdirSync(join(folder, 'archive'));
    expect(buildCommit(join(folder, 'archive'), {})).toBeNull();
  });
});
