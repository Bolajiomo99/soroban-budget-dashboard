// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { needsReminder, parseChangelog } from './changelog.ts';

const TODAY = new Date('2026-12-22T12:00:00Z');
const PULL = 'https://github.com/BudgetGate/soroban-budget-dashboard/pull/';
const entry = (text: string, pr: number) => `- ${text} ([#${pr}](${PULL}${pr}))`;
const file = (...lines: string[]) => ['# Changelog', '', 'Text.', '', ...lines].join('\n');
const problems = (...lines: string[]) => parseChangelog(file(...lines), TODAY).problems;

describe('CHANGELOG.md', () => {
  it('has no problems', () => {
    const { entries, problems: found } = parseChangelog(readFileSync('CHANGELOG.md', 'utf8'));
    expect(found).toEqual([]);
    expect(entries.length).toBeGreaterThan(6);
  });
});

describe('parseChangelog', () => {
  it('reads entries newest first, without Markdown', () => {
    const { entries, problems: found } = parseChangelog(file(
      '## 2026-12-22', '', '### New', '', entry('**Bold** and `code`.', 7), '', '### Fixed', '', entry('B.', 6), '',
      '## 2026-12-20', '', '### Changed', '', entry('C.', 5),
    ), TODAY);
    expect(found).toEqual([]);
    expect(entries).toEqual([
      { date: '2026-12-22', kind: 'New', text: 'Bold and code.', pr: 7 },
      { date: '2026-12-22', kind: 'Fixed', text: 'B.', pr: 6 },
      { date: '2026-12-20', kind: 'Changed', text: 'C.', pr: 5 },
    ]);
  });

  it.each([
    ['dates out of order', ['## 2026-12-01', '### New', entry('A.', 1), '## 2026-12-02', '### New', entry('B.', 2)], /must be older than 2026-12-01/],
    ['a repeated date', ['## 2026-12-01', '### New', entry('A.', 1), '## 2026-12-01', '### New', entry('B.', 2)], /must be older/],
    ['a day that does not exist', ['## 2026-02-30', '### New', entry('A.', 1)], /is not a date/],
    ['a date in the future', ['## 2027-01-01', '### New', entry('A.', 1)], /in the future/],
    ['an unknown group', ['## 2026-12-01', '### Added', entry('A.', 1)], /"Added" is not one of/],
    ['groups out of order', ['## 2026-12-01', '### Fixed', entry('A.', 1), '### New', entry('B.', 2)], /out of order/],
    ['an entry without a link', ['## 2026-12-01', '### New', '- A.'], /must end with its pull request/],
    ['a link to another pull request', ['## 2026-12-01', '### New', `- A. ([#1](${PULL}2))`], /#1 links to/],
    ['an entry outside a group', ['## 2026-12-01', entry('A.', 1)], /must be under/],
    ['a group without entries', ['## 2026-12-01', '### New', '### Fixed', entry('A.', 1)], /"New" above has no entries/],
    ['a date without entries at the end', ['## 2026-12-01'], /"2026-12-01" at the end has no entries/],
    ['an entry on two lines', ['## 2026-12-01', '### New', entry('A.', 1), '  more'], /one-line entries/],
  ])('reports %s', (_name, lines, message) => {
    expect(problems(...lines).join('\n')).toMatch(message);
  });
});

describe('needsReminder', () => {
  it.each([
    [['src/App.tsx'], true],
    [['404.html'], true],
    [['src/App.tsx', 'CHANGELOG.md'], false],
    [['src/App.test.tsx', 'src/testdata/a.json', 'README.md'], false],
    [[], false],
  ])('%j -> %s', (files, expected) => {
    expect(needsReminder(files)).toBe(expected);
  });
});
