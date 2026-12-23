import { describe, expect, it } from 'vitest';
import { EXAMPLE_PARAM, exampleById, exampleForSource, exampleFromSearch, LIVE_EXAMPLES, repositoryUrl, searchWithExample } from './examples';
import { parseDataSource } from './api';
import { convertSourceLink } from './sourceLinks';

describe('live examples', () => {
  it('has unique ids and public raw GitHub addresses pinned or on a named branch', () => {
    expect(LIVE_EXAMPLES.length).toBeGreaterThanOrEqual(2);
    expect(new Set(LIVE_EXAMPLES.map(e => e.id)).size).toBe(LIVE_EXAMPLES.length);
    for (const example of LIVE_EXAMPLES) {
      const url = new URL(example.source);
      expect(url.protocol).toBe('https:');
      expect(url.hostname).toBe('raw.githubusercontent.com');
      expect(url.search).toBe('');
      expect(url.pathname.startsWith(`/${example.repository}/`)).toBe(true);
      // Loaded exactly as written: no conversion or token removal applies.
      expect(convertSourceLink(example.source)).toEqual({ kind: 'unchanged', url: example.source });
      expect(parseDataSource(example.source).url).toBe(example.source);
      expect(example.summary.length).toBeGreaterThan(0);
      expect(example.guide.length).toBeGreaterThan(0);
    }
  });

  it('finds an example by id, by address and by page address', () => {
    const [first] = LIVE_EXAMPLES;
    expect(exampleById(first.id)).toBe(first);
    expect(exampleById('nope')).toBeNull();
    expect(exampleById(null)).toBeNull();
    expect(exampleForSource(first.source)).toBe(first);
    expect(exampleForSource('')).toBeNull();
    expect(exampleFromSearch(`?${EXAMPLE_PARAM}=${first.id}`)).toBe(first);
    expect(exampleFromSearch('?example=unknown')).toBeNull();
    expect(exampleFromSearch('')).toBeNull();
    expect(repositoryUrl(first)).toBe(`https://github.com/${first.repository}`);
  });

  it('puts the example into the page address and takes it out, keeping other parameters', () => {
    const [first] = LIVE_EXAMPLES;
    expect(searchWithExample('', first)).toBe(`?example=${first.id}`);
    expect(searchWithExample('?view=table', first)).toBe(`?view=table&example=${first.id}`);
    expect(searchWithExample(`?view=table&example=${first.id}`, null)).toBe('?view=table');
    expect(searchWithExample(`?example=${first.id}`, null)).toBe('');
  });
});
