import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkPage } from './check-page.ts';
import type { ReadFile } from './check-page.ts';

const html = readFileSync('index.html', 'utf8');
const read: ReadFile = path => {
  try {
    return readFileSync(`public/${path}`);
  } catch {
    return null;
  }
};

describe('the check of the built page', () => {
  it('finds nothing wrong with the page', () => {
    expect(checkPage(html, read)).toEqual([]);
  });

  it.each([
    ['name="description"', 'meta description is missing'],
    ['property="og:title"', 'meta og:title is missing'],
    ['property="og:image"', 'meta og:image is missing'],
    ['name="twitter:card"', 'meta twitter:card is missing'],
    ['rel="canonical"', 'canonical address is not https://budgetgate-dashboard.vercel.app/'],
    ['rel="apple-touch-icon"', 'apple-touch-icon is missing'],
    ['rel="manifest"', 'manifest is missing'],
  ])('fails without %s', (attribute, problem) => {
    const line = html.split('\n').find(text => text.includes(attribute)) ?? '';
    expect(line).not.toBe('');
    expect(checkPage(html.replace(line, ''), read)).toContain(problem);
  });

  it.each(['link-preview.png', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'])('fails when %s does not exist', file => {
    const problems = checkPage(html, path => (path === file ? null : read(path)));
    expect(problems.join()).toContain(`${file} does not exist`);
  });

  it('fails when a picture has another size than the page says', () => {
    expect(checkPage(html.replace('content="1200"', 'content="1201"'), read).join()).toContain('is 1200x630, expected 1201x630');
  });

  it('fails when the text no longer agrees with the README, or robots.txt closes the site', () => {
    expect(readFileSync('README.md', 'utf8')).toMatch(/early-stage: it is not audited/);
    expect(checkPage(html.replaceAll('Early-stage and not audited', 'Ready'), read)).toHaveLength(2);
    expect(checkPage(html, path => (path === 'robots.txt' ? Buffer.from('User-agent: *\nDisallow: /\n') : read(path)))).toHaveLength(1);
  });
});
