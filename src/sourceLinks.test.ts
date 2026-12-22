import { describe, expect, it } from 'vitest';
import { convertSourceLink, notFoundHint } from './sourceLinks';
import { parseDataSource } from './api';

describe('convertSourceLink', () => {
  it.each([
    {
      name: 'GitHub file page',
      input: 'https://github.com/BudgetGate/budgetgate-action-test/blob/budgetgate-history/history.json',
      url: 'https://raw.githubusercontent.com/BudgetGate/budgetgate-action-test/budgetgate-history/history.json',
      form: 'github-file-page',
    },
    {
      name: 'GitHub file page with a line anchor and ?plain=1',
      input: 'https://github.com/o/r/blob/main/data/history.json?plain=1#L3',
      url: 'https://raw.githubusercontent.com/o/r/main/data/history.json',
      form: 'github-file-page',
    },
    {
      name: 'GitHub file page with ?raw=true',
      input: 'https://github.com/o/r/blob/main/history.json?raw=true',
      url: 'https://raw.githubusercontent.com/o/r/main/history.json',
      form: 'github-file-page',
    },
    {
      name: 'www.github.com and surrounding spaces',
      input: '  https://www.github.com/o/r/blob/main/history.json ',
      url: 'https://raw.githubusercontent.com/o/r/main/history.json',
      form: 'github-file-page',
    },
    {
      name: 'a branch with a slash, passed on as it is',
      input: 'https://github.com/o/r/blob/feat/costs/history.json',
      url: 'https://raw.githubusercontent.com/o/r/feat/costs/history.json',
      form: 'github-file-page',
    },
    {
      name: 'a file at a commit',
      input: 'https://github.com/o/r/blob/db46827613cc1938521984babc6ccc4e1131fd2f/history.json',
      url: 'https://raw.githubusercontent.com/o/r/db46827613cc1938521984babc6ccc4e1131fd2f/history.json',
      form: 'github-file-page',
    },
    {
      name: 'a file at a tag',
      input: 'https://github.com/o/r/blob/v1.2.0/history.json',
      url: 'https://raw.githubusercontent.com/o/r/v1.2.0/history.json',
      form: 'github-file-page',
    },
    {
      name: 'an encoded name stays encoded',
      input: 'https://github.com/o/r/blob/main/my%20costs/history.json',
      url: 'https://raw.githubusercontent.com/o/r/main/my%20costs/history.json',
      form: 'github-file-page',
    },
    {
      name: 'GitHub raw redirect',
      input: 'https://github.com/o/r/raw/main/history.json',
      url: 'https://raw.githubusercontent.com/o/r/main/history.json',
      form: 'github-raw-redirect',
    },
    {
      name: 'GitHub raw redirect with refs/heads',
      input: 'https://github.com/o/r/raw/refs/heads/main/history.json',
      url: 'https://raw.githubusercontent.com/o/r/refs/heads/main/history.json',
      form: 'github-raw-redirect',
    },
    {
      name: 'GitHub folder',
      input: 'https://github.com/o/r/tree/budgetgate-history',
      url: 'https://raw.githubusercontent.com/o/r/budgetgate-history/history.json',
      form: 'github-folder',
    },
    {
      name: 'GitHub sub-folder',
      input: 'https://github.com/o/r/tree/main/costs/',
      url: 'https://raw.githubusercontent.com/o/r/main/costs/history.json',
      form: 'github-folder',
    },
    {
      name: 'gist page',
      input: 'https://gist.github.com/someone/0123abcd',
      url: 'https://gist.githubusercontent.com/someone/0123abcd/raw',
      form: 'gist',
    },
    {
      name: 'gist page with a file anchor',
      input: 'https://gist.github.com/someone/0123abcd#file-history-json',
      url: 'https://gist.githubusercontent.com/someone/0123abcd/raw',
      form: 'gist',
    },
    {
      name: 'gist raw redirect with a file',
      input: 'https://gist.github.com/someone/0123abcd/raw/history.json',
      url: 'https://gist.githubusercontent.com/someone/0123abcd/raw/history.json',
      form: 'gist',
    },
    {
      name: 'GitLab file page',
      input: 'https://gitlab.com/group/project/-/blob/main/history.json',
      url: 'https://gitlab.com/api/v4/projects/group%2Fproject/repository/files/history.json/raw?ref=main',
      form: 'gitlab-file-page',
    },
    {
      name: 'GitLab raw page in a subgroup and folder',
      input: 'https://gitlab.com/group/sub/project/-/raw/v2/costs/history.json?inline=false',
      url: 'https://gitlab.com/api/v4/projects/group%2Fsub%2Fproject/repository/files/costs%2Fhistory.json/raw?ref=v2',
      form: 'gitlab-file-page',
    },
    {
      name: 'GitLab folder',
      input: 'https://gitlab.com/group/project/-/tree/main/costs',
      url: 'https://gitlab.com/api/v4/projects/group%2Fproject/repository/files/costs%2Fhistory.json/raw?ref=main',
      form: 'gitlab-folder',
    },
  ])('converts a $name', ({ input, url, form }) => {
    const link = convertSourceLink(input);
    expect(link).toMatchObject({ kind: 'converted', url, form, tokenRemoved: false });
  });

  it('removes a token from a copied raw link and says so', () => {
    const link = convertSourceLink('https://raw.githubusercontent.com/o/private/main/history.json?token=GHSAT0AAAAAexampleexample');
    expect(link).toMatchObject({ kind: 'converted', form: 'raw-token', tokenRemoved: true, url: 'https://raw.githubusercontent.com/o/private/main/history.json' });
    if (link.kind !== 'converted') throw new Error('expected a conversion');
    expect(link.url).not.toMatch(/GHSAT|token/);
    expect(link.note).not.toMatch(/GHSAT/);
    expect(link.note).toMatch(/token, which was removed/);
  });

  it('keeps other query parameters when it removes a token', () => {
    const link = convertSourceLink('https://raw.githubusercontent.com/o/r/main/history.json?v=2&TOKEN=abc');
    expect(link).toMatchObject({ kind: 'converted', url: 'https://raw.githubusercontent.com/o/r/main/history.json?v=2' });
  });

  it.each([
    ['a commit', 'https://github.com/o/r/commit/db46827', /address of a GitHub commit/],
    ['a commit list', 'https://github.com/o/r/commits/main', /address of a GitHub commit/],
    ['a release tag page', 'https://github.com/o/r/releases/tag/v1.0.0', /release or tag page/],
    ['a tag list', 'https://github.com/o/r/tags', /release or tag page/],
    ['a file in a pull request', 'https://github.com/o/r/pull/12/files', /pull request/],
    ['an issue', 'https://github.com/o/r/issues/1', /GitHub page, not of a file/],
    ['a file page without a path', 'https://github.com/o/r/blob/main', /GitHub page, not of a file/],
    ['a gist without its owner', 'https://gist.github.com/0123abcd', /no owner name/],
    ['a GitLab page that is not a file', 'https://gitlab.com/group/project/-/issues/3', /GitLab page/],
  ])('explains %s instead of guessing', (_name, input, message) => {
    const link = convertSourceLink(input);
    expect(link.kind).toBe('unsupported');
    if (link.kind === 'unsupported') expect(link.message).toMatch(message);
  });

  it.each([
    'https://raw.githubusercontent.com/o/r/main/history.json',
    'https://gist.githubusercontent.com/someone/0123abcd/raw/history.json',
    'https://example.com/blob/main/history.json',
    'https://github.com/o/r',
    'https://gitlab.com/group/project',
    'https://gitlab.com/api/v4/projects/group%2Fproject/repository/files/history.json/raw?ref=main',
    'github://o/r/main/history.json',
    'o/r',
    'not a url',
    '',
  ])('leaves %s unchanged', input => {
    expect(convertSourceLink(input)).toEqual({ kind: 'unchanged', url: input });
  });
});

describe('parseDataSource with page links', () => {
  it('loads the file of a GitHub page link and keeps the conversion', () => {
    const resolved = parseDataSource('https://github.com/o/r/blob/main/history.json');
    expect(resolved.url).toBe('https://raw.githubusercontent.com/o/r/main/history.json');
    expect(resolved.link?.form).toBe('github-file-page');
  });

  it('still reads a repository address as the shorthand', () => {
    expect(parseDataSource('https://github.com/o/r')).toMatchObject({ shorthand: true, owner: 'o', repo: 'r' });
  });

  it('fails with the explanation for a page that cannot point to a file', () => {
    expect(() => parseDataSource('https://github.com/o/r/pull/12/files')).toThrow(/pull request/);
  });
});

describe('notFoundHint', () => {
  it.each([
    'https://raw.githubusercontent.com/o/r/main/history.json',
    'https://gist.githubusercontent.com/u/1/raw',
    'https://gitlab.com/api/v4/projects/a%2Fb/repository/files/history.json/raw?ref=main',
  ])('mentions a private repository for %s', address => {
    expect(notFoundHint(address)).toMatch(/private repository/);
  });

  it('says nothing for other hosts', () => {
    expect(notFoundHint('https://example.com/history.json')).toBeNull();
    expect(notFoundHint('nonsense')).toBeNull();
  });
});
