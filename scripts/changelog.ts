// Reads and checks CHANGELOG.md. The site's "what is new" (vite.config.ts) reads the same file.
//
//   node scripts/changelog.ts                     checks the format, the order of dates and the links
//   node scripts/changelog.ts --reminder <base>   says when the site changed since <base> without an entry
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { NewsEntry } from '../src/newsEntry.ts';

export const KINDS = ['New', 'Changed', 'Fixed'];
const PULL_URL = 'https://github.com/BudgetGate/soroban-budget-dashboard/pull/';

function isDate(text: string): boolean {
  const time = Date.parse(`${text}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(text);
}

export function parseChangelog(markdown: string, today = new Date()): { entries: NewsEntry[]; problems: string[] } {
  const entries: NewsEntry[] = [];
  const problems: string[] = [];
  // A day of room, since the date is the author's.
  const latest = new Date(today.getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  let date = '';
  let kind = '';
  let kindsOfDate: string[] = [];
  // The last heading, until something follows it.
  let empty = '';
  const lines = markdown.split(/\r?\n/);
  if (lines[0] !== '# Changelog') problems.push('line 1: must be "# Changelog"');

  lines.forEach((line, index) => {
    const problem = (text: string) => problems.push(`line ${index + 1}: ${text}`);
    // A group may directly follow its date, but nothing else may follow an empty heading.
    if (/^##/.test(line)) {
      if (empty !== '' && !(empty === date && line.startsWith('### '))) problem(`"${empty}" above has no entries`);
      empty = line.replace(/^#+ */, '');
    }
    if (line.startsWith('## ')) {
      const next = line.slice(3);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(next) || !isDate(next)) problem(`"${next}" is not a date such as 2026-12-22`);
      else if (next > latest) problem(`${next} is in the future`);
      else if (date !== '' && next >= date) problem(`${next} must be older than ${date} above it`);
      date = next;
      kind = '';
      kindsOfDate = [];
    } else if (line.startsWith('### ')) {
      const next = line.slice(4);
      const order = KINDS.indexOf(next);
      if (order < 0) problem(`"${next}" is not one of ${KINDS.join(', ')}`);
      else if (kindsOfDate.some(earlier => KINDS.indexOf(earlier) >= order)) problem(`"${next}" is repeated or out of order (${KINDS.join(', ')})`);
      if (date === '') problem(`"${next}" is not under a date`);
      kind = next;
      kindsOfDate.push(next);
    } else if (line.startsWith('- ')) {
      empty = '';
      if (kind === '') problem('an entry must be under New, Changed or Fixed');
      const match = /^- (.+) \(\[#(\d+)\]\((\S+)\)\)$/.exec(line);
      if (!match) problem(`an entry must end with its pull request, as in ([#1](${PULL_URL}1))`);
      else if (match[3] !== `${PULL_URL}${match[2]}`) problem(`#${match[2]} links to ${match[3]}`);
      else entries.push({ date, kind, text: match[1].replace(/\*\*|`/g, ''), pr: Number(match[2]) });
    } else if (date !== '' && line.trim() !== '') {
      problem('only headings and one-line entries belong under a date');
    }
  });
  if (empty !== '') problems.push(`"${empty}" at the end has no entries`);
  return { entries, problems };
}

// Whether a changed file can change what a visitor sees.
export function isVisibleChange(file: string): boolean {
  if (/\.test\.tsx?$/.test(file) || file.startsWith('src/testdata/')) return false;
  return /^(src|public)\//.test(file) || /^[^/]+\.html$/.test(file);
}

export function needsReminder(changed: string[]): boolean {
  return changed.some(isVisibleChange) && !changed.includes('CHANGELOG.md');
}

function main(args: string[]): void {
  if (args[0] === '--reminder') {
    const changed = execFileSync('git', ['diff', '--name-only', args[1] ?? 'HEAD^1', 'HEAD'], { encoding: 'utf8' }).split('\n').filter(Boolean);
    if (!needsReminder(changed)) {
      console.log('No reminder needed.');
      return;
    }
    const text = 'The site changed without an entry in CHANGELOG.md. Add one if a visitor can notice the change; otherwise ignore this. See "Changelog" in CONTRIBUTING.md.';
    console.log(`::warning title=Changelog::${text}`);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Changelog\n\n${text}\n`);
    return;
  }
  const { entries, problems } = parseChangelog(readFileSync('CHANGELOG.md', 'utf8'));
  for (const problem of problems) console.error(`CHANGELOG.md, ${problem}`);
  if (problems.length > 0) process.exitCode = 1;
  else console.log(`CHANGELOG.md: ${entries.length} entries, no problems.`);
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) main(process.argv.slice(2));
