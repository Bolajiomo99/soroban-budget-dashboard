// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { anchorsOf, checkInside, markdownLinks, REPOSITORY_URL, SITE_URL, sourceLinks } from './links.ts';

const FILES: Record<string, string> = {
  'README.md': '# Title\n\n## A `code` heading (new)\n\n## Same\n\n## Same\n',
  'docs/guide.md': '# Guide\n',
  'public/favicon.svg': '',
  '.github/workflows/ci.yml': '',
  '.github/ISSUE_TEMPLATE/01-bug.yml': '',
  LICENSE: '',
};
const repository = { files: new Set(Object.keys(FILES)), read: (file: string) => FILES[file] };
const check = (target: string, file = 'docs/guide.md') => checkInside({ file, line: 1, target }, repository);

describe('markdownLinks', () => {
  it('finds every form of link with its line, and none in code or comments', () => {
    const markdown = [
      '[a](x.md) and ![b](y.png "Title")', '<https://a.test/one>, https://a.test/two.', '[ref]: z.md', '<img src="i.png">',
      '`[no](no.md)`', '```bash', 'curl https://no.test', '```', '<!-- [no](no.md) -->', '[last](end.md#x)',
    ].join('\n');
    expect(markdownLinks('f.md', markdown).map(link => [link.line, link.target])).toEqual([
      [1, 'x.md'], [1, 'y.png'], [10, 'end.md#x'], [3, 'z.md'], [4, 'i.png'], [2, 'https://a.test/one'], [2, 'https://a.test/two'],
    ]);
  });
});

describe('sourceLinks', () => {
  it('finds addresses in code and leaves out placeholders and format names', () => {
    const source = ["const A = 'https://github.com/a/b';", '// See https://site.io/page.', "'https://github.com/${owner}/x'", "'https://raw.githubusercontent.com/<owner>/x'", "'http://www.w3.org/2000/svg'", "'https://example.com/x'"].join('\n');
    expect(sourceLinks('f.ts', source).map(link => link.target)).toEqual(['https://github.com/a/b', 'https://site.io/page']);
  });
});

describe('anchorsOf', () => {
  it('follows GitHub: punctuation dropped, a repeated heading numbered', () => {
    expect([...anchorsOf(FILES['README.md'])]).toEqual(['title', 'a-code-heading-new', 'same', 'same-1']);
  });
});

describe('checkInside', () => {
  it.each([
    '../README.md', '../README.md#same-1', '#guide', '../docs', '/LICENSE', 'mailto:a@b.c', SITE_URL, `${SITE_URL}/?source=a/b`, `${SITE_URL}/favicon.svg`,
    `${REPOSITORY_URL}/blob/main/LICENSE`, `${REPOSITORY_URL}/blob/main/README.md#title`,
    `${REPOSITORY_URL}/actions/workflows/ci.yml/badge.svg`, `${REPOSITORY_URL}/issues/new?template=01-bug.yml`,
  ])('accepts %s', target => {
    expect(check(target)).toBeNull();
  });

  it.each([
    ['README.md', 'no such file: docs/README.md'],
    ['../README.md#nope', 'no heading #nope in README.md'],
    ['#nope', 'no heading #nope in docs/guide.md'],
    ['../../x.md', 'leads out of the repository'],
    [`${REPOSITORY_URL}/blob/main/GONE.md`, 'no such file: GONE.md'],
    [`${REPOSITORY_URL}/actions/workflows/gone.yml`, 'no such file: .github/workflows/gone.yml'],
    [`${REPOSITORY_URL}/issues/new?template=gone.yml`, 'no such file: .github/ISSUE_TEMPLATE/gone.yml'],
    [`${SITE_URL}/docs`, 'the site has no page /docs'],
  ])('reports %s', (target, problem) => {
    expect(check(target)).toBe(problem);
  });

  it('leaves other sites to the weekly check', () => {
    expect(check('https://github.com/BudgetGate/docs')).toBe('outside');
  });
});
