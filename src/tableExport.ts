// The Functions and History tables as one data structure, written out as Markdown (for GitHub
// issues and pull requests), CSV and plain text. The page and the copies use the same cell
// text, so unknown values read the same everywhere and are never written as 0.
import { isSafeToStore } from './recentSources';
import type { FunctionRow, FunctionSummary, MetricKey } from './metrics';

export const METRIC_COLUMNS: { key: MetricKey; label: string }[] = [
  { key: 'cpu_instructions', label: 'CPU instructions' },
  { key: 'read_bytes', label: 'Read bytes' },
  { key: 'write_bytes', label: 'Write bytes' },
  { key: 'read_entries', label: 'All entries' },
  { key: 'write_entries', label: 'Read-write entries' },
];

// A snapshot with two entries for one name (core before v0.2.3) does not say which is the function.
export const REPEATED_NOTE = 'Name repeated in this snapshot, not measured';
export const NOT_IN_SNAPSHOT = 'Not in this snapshot';
export const NOT_IN_LATEST = 'not in latest snapshot';
export const NOT_MEASURED = 'not measured';

const integer = new Intl.NumberFormat('en-US');

export function formatValue(value: number | null): string {
  return value === null ? 'not reported' : integer.format(value);
}

export function formatChange(change: number | null): string | null {
  if (change === null) return null;
  const rounded = Math.round(change * 10) / 10;
  if (rounded === 0) return '±0%';
  return `${rounded > 0 ? '+' : ''}${rounded}%`;
}

export function formatCommit(commit: string): string {
  return commit === '' ? 'not recorded' : commit;
}

export function formatCap(pct: number | null): string {
  return pct === null ? 'not recorded' : `${pct}%`;
}

export function formatGenerated(generatedAt: string): string {
  return generatedAt ? new Date(generatedAt).toLocaleString() : 'not recorded';
}

// A column, and the CSV columns it becomes: a metric is one column on the page and in
// Markdown, and two in CSV (the number, and its change), so a spreadsheet can use the number.
export interface ExportColumn {
  label: string;
  csv?: string[];
}

export interface ExportCell {
  text: string;
  // One entry per CSV column of this cell's column; absent means the text.
  csv?: string[];
}

export interface ExportTable {
  // Which table this is, e.g. "Functions" or "History of mint".
  title: string;
  columns: ExportColumn[];
  rows: ExportCell[][];
  // One sentence shown above the table, for a single function's history.
  summary?: string;
}

// Where the numbers come from: the data source and the latest snapshot.
export interface ExportContext {
  source: string;
  commit: string;
  generatedAt: string;
  network: string;
}

export const SAMPLE_SOURCE = 'sample-data';

// The data source as it may be shown: a URL with credentials or a token-like query loses its
// query, fragment and user part, so no token ends up in a copied table.
export function describeSource(source: string): string {
  if (source === SAMPLE_SOURCE || source === '') return 'built-in sample data (example numbers, not measurements)';
  if (isSafeToStore(source)) return source;
  try {
    const url = new URL(source);
    url.username = '';
    url.password = '';
    url.search = '';
    url.hash = '';
    return `${url.toString()} (credentials and query removed)`;
  } catch {
    return 'a data source that is not shown';
  }
}

export function provenance(ctx: ExportContext, markdown = false): string {
  const source = describeSource(ctx.source);
  // In Markdown the source is a code span, so a URL keeps its characters (an escaped _ would
  // break the link) and cannot start formatting.
  const shown = !markdown || ctx.source === SAMPLE_SOURCE || ctx.source === '' ? source : source.includes('`') ? `\`\` ${source} \`\`` : `\`${source}\``;
  const rest = `${ctx.network || 'network not recorded'}, latest commit ${formatCommit(ctx.commit)}, generated ${ctx.generatedAt || 'at an unrecorded time'}.`;
  return `Source: ${shown}, ${markdown ? escapeMarkdownCell(rest) : rest}`;
}

function metricCells(row: FunctionRow): ExportCell[] {
  return METRIC_COLUMNS.map(({ key }) => {
    const value = row.values[key];
    const change = formatChange(row.changePct[key]);
    return {
      text: change ? `${formatValue(value)} ${change}` : formatValue(value),
      csv: [value === null ? 'not reported' : String(value), change ?? ''],
    };
  });
}

// The reason goes in the first metric cell; the others say "not measured", never 0.
function unmeasuredCells(note: string): ExportCell[] {
  const cell = (text: string) => ({ text, csv: [text, ''] });
  return [cell(note), ...METRIC_COLUMNS.slice(1).map(() => cell(NOT_MEASURED)), { text: NOT_MEASURED }];
}

const METRIC_EXPORT_COLUMNS: ExportColumn[] = METRIC_COLUMNS.map(c => ({ label: c.label, csv: [c.label, `${c.label} change`] }));

export function functionsTable(summaries: FunctionSummary[], title: string): ExportTable {
  return {
    title,
    columns: [{ label: 'Function' }, { label: 'Measured at' }, ...METRIC_EXPORT_COLUMNS, { label: 'Of network cap' }],
    rows: summaries.map(({ name, latest, inLatestSnapshot }) => [
      { text: name },
      { text: inLatestSnapshot ? formatCommit(latest.commit) : `${formatCommit(latest.commit)} (${NOT_IN_LATEST})` },
      ...(latest.present ? [...metricCells(latest), { text: formatCap(latest.pctOfNetworkCap) }] : unmeasuredCells(REPEATED_NOTE)),
    ]),
  };
}

// One sentence about a function's history: how its CPU changed between its first and last
// measurement, or why that cannot be said.
export function historySummary(name: string, rows: FunctionRow[]): string {
  const measured = rows.filter(r => r.present);
  const of = `${measured.length} of ${rows.length} snapshot${rows.length === 1 ? '' : 's'}`;
  if (measured.length === 0) return `${name} was not measured in ${rows.length === 1 ? 'the 1 snapshot' : `any of these ${rows.length} snapshots`}.`;
  const first = measured[0];
  const last = measured[measured.length - 1];
  if (measured.length === 1) {
    return `${name} was measured in ${of}: CPU instructions ${formatValue(first.values.cpu_instructions)} at ${formatCommit(first.commit)}.`;
  }
  const from = first.values.cpu_instructions;
  const to = last.values.cpu_instructions;
  const change = from !== null && to !== null && from !== 0 ? formatChange(((to - from) / from) * 100) : null;
  return `${name} was measured in ${of}: CPU instructions went from ${formatValue(from)} at ${formatCommit(first.commit)} to ${formatValue(to)} at ${formatCommit(last.commit)}${change ? ` (${change})` : ''}.`;
}

// Newest first, as the page shows it. `networks` holds each row's network (oldest first, as
// `rows`); a Network column is added when they are not all the same (#113).
export function historyTable(name: string, rows: FunctionRow[], networks?: string[]): ExportTable {
  const showNetwork = networks !== undefined && networks.length === rows.length && new Set(networks).size > 1;
  const networkOf = new Map(rows.map((row, i) => [row, networks?.[i] ?? '']));
  return {
    title: `History of ${name}`,
    summary: historySummary(name, rows),
    columns: [{ label: 'Commit' }, { label: 'Generated' }, ...(showNetwork ? [{ label: 'Network' }] : []), ...METRIC_EXPORT_COLUMNS, { label: 'Of network cap' }],
    rows: [...rows].reverse().map(row => [
      { text: formatCommit(row.commit) },
      // The recorded timestamp with its offset: a copy is read in other time zones than the page.
      { text: row.generatedAt || 'not recorded' },
      ...(showNetwork ? [{ text: networkOf.get(row) ?? '' }] : []),
      ...(row.present
        ? [...metricCells(row), { text: formatCap(row.pctOfNetworkCap) }]
        : unmeasuredCells(row.repeated ? REPEATED_NOTE : NOT_IN_SNAPSHOT)),
    ]),
  };
}

// GitHub's limit for an issue or pull request comment.
export const GITHUB_COMMENT_LIMIT = 65536;

// A cell's text inside a GitHub table: no line breaks, and the characters that would end the
// cell or start formatting (|, `, *, _, [, ], <, >, ~, &, \) are escaped.
export function escapeMarkdownCell(text: string): string {
  return text.replace(/\r\n|\r|\n/g, ' ').replace(/[\\`*_[\]<>|~&]/g, '\\$&');
}

const markdownRow = (cells: string[]) => `| ${cells.join(' | ')} |`;

// A GitHub table under a line naming the source, network, commit and date. Rows that would take
// it past the comment limit are left out, and a last line says how many.
export function toMarkdown(table: ExportTable, ctx: ExportContext, limit = GITHUB_COMMENT_LIMIT): string {
  const head = [
    `**${escapeMarkdownCell(table.title)}**`,
    '',
    provenance(ctx, true),
    '',
    ...(table.summary ? [escapeMarkdownCell(table.summary), ''] : []),
    markdownRow(table.columns.map(c => escapeMarkdownCell(c.label))),
    // Name and commit (or commit and time) left, numbers right.
    markdownRow(table.columns.map((_, i) => (i < 2 ? '---' : '---:'))),
  ].join('\n');
  const lines = table.rows.map(row => markdownRow(row.map(cell => escapeMarkdownCell(cell.text))));
  const all = [head, ...lines].join('\n');
  if (all.length <= limit) return all;

  const note = (kept: number) =>
    `\n\n_${table.rows.length - kept} of ${table.rows.length} rows left out to fit in a GitHub comment (${integer.format(limit)} characters). Copy as CSV for the whole table._`;
  let text = head;
  let kept = 0;
  while (kept < lines.length && (text + '\n' + lines[kept] + note(kept + 1)).length <= limit) {
    text += '\n' + lines[kept];
    kept += 1;
  }
  return text + note(kept);
}

const PLAIN_NUMBER = /^[+-]?\d[\d,]*(\.\d+)?%?$/;

// A CSV field that a spreadsheet will not run as a formula: text starting with =, +, -, @, tab
// or carriage return gets a leading apostrophe, unless it is a plain signed number such as -12
// or +4.2%. Fields with commas, quotes, line breaks or edge spaces are quoted.
export function csvField(text: string): string {
  const safe = /^[=+\-@\t\r]/.test(text) && !PLAIN_NUMBER.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) || safe !== safe.trim() ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(table: ExportTable): string {
  const header = table.columns.flatMap(c => c.csv ?? [c.label]);
  const rows = table.rows.map(row => row.flatMap((cell, i) => {
    const width = table.columns[i]?.csv?.length ?? 1;
    const parts = cell.csv ?? [cell.text];
    return Array.from({ length: width }, (_, k) => parts[k] ?? '');
  }));
  return [header, ...rows].map(r => r.map(csvField).join(',')).join('\r\n');
}

// Columns padded to line up in a fixed-width font, under the same source line as Markdown.
export function toPlainText(table: ExportTable, ctx: ExportContext): string {
  const grid = [table.columns.map(c => c.label), ...table.rows.map(row => row.map(cell => cell.text.replace(/\r\n|\r|\n/g, ' ')))];
  const widths = table.columns.map((_, i) => Math.max(...grid.map(r => (r[i] ?? '').length)));
  const line = (cells: string[]) => cells.map((c, i) => (i === 0 ? c.padEnd(widths[i]) : c.padStart(widths[i]))).join('  ').trimEnd();
  return [
    table.title,
    provenance(ctx),
    ...(table.summary ? [table.summary] : []),
    '',
    line(grid[0]),
    line(widths.map(w => '-'.repeat(w))),
    ...grid.slice(1).map(line),
  ].join('\n');
}
