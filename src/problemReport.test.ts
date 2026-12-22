import { describe, expect, it } from 'vitest';
import bugForm from '../.github/ISSUE_TEMPLATE/01-bug.yml?raw';
import { PLACES, placeOf, reportUrl, SOURCE_KINDS, sourceKind } from './problemReport';

const normalizedBugForm = bugForm.replaceAll('\r\n', '\n');

// The options of one dropdown in the form.
function options(id: string): string[] {
  const field = normalizedBugForm.split(/^ {2}- type: /m).find(part => part.includes(`id: ${id}\n`)) ?? '';
  return [...field.matchAll(/^ {8}- (.+)$/gm)].map(match => match[1]);
}

describe('problem report', () => {
  it('uses the options and field names of the bug form', () => {
    expect(Object.values(SOURCE_KINDS)).toEqual(options('source-kind'));
    expect(Object.values(PLACES)).toEqual(options('where-seen'));
    const url = new URL(reportUrl({ version: 'v', browser: 'b', source: 's', place: 'p' }));
    expect(url.searchParams.get('template')).toBe('01-bug.yml');
    for (const id of [...url.searchParams.keys()].filter(key => key !== 'template')) expect(normalizedBugForm).toContain(`    id: ${id}\n`);
  });

  it.each([
    ['', 'sample'],
    ['owner/repo', 'github'],
    ['github://owner/repo/branch/history.json', 'github'],
    ['https://user:secret@example.com/h.json?token=x', 'https'],
    ['http://localhost:8000/h.json', 'localhost'],
    ['http://127.0.0.1/h.json', 'localhost'],
    ['https://localhost.example.com/h.json', 'https'],
    ['http://example.com/h.json', 'other'],
    ['not an address', 'other'],
  ])('names the kind of %j: %s', (source, kind) => {
    expect(sourceKind(source)).toBe(kind);
  });

  it('knows where the page runs', () => {
    expect(placeOf('budgetgate-dashboard.vercel.app', false)).toBe('live');
    expect(placeOf('budget-gate-git-x.vercel.app', false)).toBe('preview');
    expect(placeOf('dashboard.internal', false)).toBe('own');
    expect(placeOf('localhost', true)).toBe('dev');
  });
});
