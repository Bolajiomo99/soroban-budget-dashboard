import { githubRepoFromUrl } from './api';
import type { MetricKey, SeriesRow } from './metrics';

// One metric column of the exported CSV; the header carries the unit.
export interface CsvColumn {
  key: string;
  header: string;
}

export const CSV_METRIC_COLUMNS: CsvColumn[] = [
  { key: 'cpu_instructions', header: 'cpu_instructions (instructions)' },
  { key: 'read_bytes', header: 'read_bytes (bytes)' },
  { key: 'write_bytes', header: 'write_bytes (bytes)' },
  { key: 'read_entries', header: 'read_entries (entries)' },
  { key: 'write_entries', header: 'write_entries (entries)' },
];

export const CSV_METRIC_UNITS: Record<MetricKey, string> = {
  cpu_instructions: 'instructions',
  read_bytes: 'bytes',
  write_bytes: 'bytes',
  read_entries: 'entries',
  write_entries: 'entries',
};

// RFC-4180 quoting for anything that contains a comma, a quote or a line break.
function csvField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

// CSV of the charted rows: the commit label, then one cell per column, in snapshot order.
// A null or missing value is an empty field; a real 0 stays "0".
// `networks`, when given, holds each point's network and adds a network column (#113).
export function buildChartCsv(points: SeriesRow[], columns: CsvColumn[], networks?: string[]): string {
  const withNetwork = networks !== undefined && networks.length === points.length;
  const lines = [['commit', ...(withNetwork ? ['network'] : []), ...columns.map(column => column.header)].map(csvField).join(',')];
  for (const [index, point] of points.entries()) {
    const cells = [String(point.commit ?? ''), ...(withNetwork ? [networks[index]] : [])];
    for (const column of columns) {
      const value = point[column.key];
      cells.push(typeof value === 'number' ? String(value) : '');
    }
    lines.push(cells.map(csvField).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

// A filename-safe piece of a name; other characters become hyphens.
export function safeSlug(text: string): string {
  const slug = text.trim().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return slug || 'source';
}

// The data source part of an export filename: owner-repo for a GitHub source,
// "sample" when no data source URL is applied, and the host name for other URLs.
export function csvSourceSlug(dataSourceUrl: string): string {
  const repo = githubRepoFromUrl(dataSourceUrl);
  if (repo) return `${safeSlug(repo.owner)}-${safeSlug(repo.repo)}`;
  if (!dataSourceUrl) return 'sample';
  try {
    return safeSlug(new URL(dataSourceUrl).hostname);
  } catch {
    return 'source';
  }
}

// e.g. budgetgate-BudgetGate-repo-all.csv, or budgetgate-sample-mint.csv.
export function chartCsvFilename(dataSourceUrl: string, selection: string[]): string {
  const scope = selection.length === 0 ? 'all' : selection.map(safeSlug).join('_');
  return `budgetgate-${csvSourceSlug(dataSourceUrl)}-${safeSlug(scope)}.csv`;
}

// Browser-only: starts a file download through a temporary anchor.
export function triggerDownload(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
