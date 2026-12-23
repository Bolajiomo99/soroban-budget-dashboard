import { memo, useContext, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, ListTree, History, X } from 'lucide-react';
import type { GithubRepo } from '../api';
import { groupFunctionSummaries, MIN_STABILITY_MEASUREMENTS, TREND_WINDOW } from '../metrics';
import TrendLine from './TrendLine';
import type { FunctionGroup, FunctionGroupSeparator, FunctionRow, FunctionStability, FunctionSummary, MetricKey, SnapshotDetail } from '../metrics';
import {
  METRIC_COLUMNS,
  formatCommit,
  functionsTable, historyTable, toCsv, toMarkdown, toPlainText,
} from '../tableExport';
import type { ExportContext, ExportTable } from '../tableExport';
import CopyActions from './CopyActions';
import { Time } from './Time';
import { formatChange, formatDecimal, METRIC_UNITS, numberFormatter } from '../numbers';
import type { ShownNumber } from '../numbers';
import { NumberSettingsContext } from '../numberContext';
import { Num } from './Num';
import { formatChange as formatMetricChange, isSmallBase } from '../changeFormat';
import type { ChangeMode } from '../changeFormat';
import HelpTip from './HelpTip';
import { helpFor } from '../metricHelp';
import type { MetricHelp } from '../metricHelp';
import { useI18n } from '../i18n';
import { FUNCTIONS_HEADING_ID, historyHeadingId } from '../focusTargets';
import type { Translate } from '../i18n';
import { networkExportText, networkLabel } from '../networkLabel';
import type { NetworkLabel } from '../networkLabel';
import { NetworkBadge } from './NetworkBadge';
import { nextSort, parseStoredSort, sortHistoryRows, sortSummaries } from '../tableSort';
import type { HistorySortKey, MetricSortBy, SortSpec, SortState, SummarySortKey } from '../tableSort';
import { canStoreMutes } from '../mutedAlerts';
import ScrollBox from './ScrollBox';

const NOT_IN_LATEST = 'not in latest snapshot';
const NOT_IN_SNAPSHOT = 'Not in this snapshot';
const REPEATED_NOTE = 'Name repeated in this snapshot, not measured';

const COLUMNS = METRIC_COLUMNS;

interface SortColumn<K extends string> {
  key: K;
  label: string;
  right?: boolean;
  help?: MetricHelp;
}

const SUMMARY_COLUMNS: SortColumn<SummarySortKey>[] = [
  { key: 'name', label: 'Function' },
  { key: 'measured', label: 'Measured at' },
  ...COLUMNS.map(c => ({ ...c, right: true, help: helpFor(c.label) })),
  { key: 'cap', label: 'Of network cap', right: true, help: helpFor('Of network cap') },
];

const HISTORY_COLUMNS: SortColumn<HistorySortKey>[] = [
  { key: 'commit', label: 'Commit' },
  { key: 'generated', label: 'Generated' },
  ...COLUMNS.map(c => ({ ...c, right: true, help: helpFor(c.label) })),
  { key: 'cap', label: 'Of network cap', right: true, help: helpFor('Of network cap') },
];

const SORT_HINT = 'Select a heading to sort, again to reverse it, a third time for the original order. Shift-click adds another column. Unknown values stay last.';

const controlLabel = 'block text-xs text-accent font-bold uppercase tracking-widest mb-1';
const toggleClass = (active: boolean) =>
  `glass-button px-3 py-2 text-xs uppercase whitespace-nowrap ${active ? 'bg-accent/20 underline' : 'opacity-70'}`;

function sortStorageKey(sourceKey: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < sourceKey.length; i++) {
    hash ^= sourceKey.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `soroban-budget-dashboard:function-sort:${(hash >>> 0).toString(16)}-${sourceKey.length}`;
}

function readStoredSort(sourceKey: string): SortState<SummarySortKey> {
  try {
    return parseStoredSort(window.localStorage.getItem(sortStorageKey(sourceKey)), SUMMARY_COLUMNS.map(c => c.key));
  } catch {
    return { sort: [], metricBy: 'value' };
  }
}

const QUICK_FILTERS = [
  { value: 'rose', label: 'CPU rose' },
  { value: 'fell', label: 'CPU fell' },
  { value: 'missing', label: 'Not in latest snapshot' },
] as const;

type QuickFilter = (typeof QUICK_FILTERS)[number]['value'] | '';

function matchesQuickFilter(summary: FunctionSummary, filter: QuickFilter): boolean {
  const change = summary.latest.changePct.cpu_instructions;
  if (filter === 'rose') return change !== null && change > 0;
  if (filter === 'fell') return change !== null && change < 0;
  if (filter === 'missing') return !summary.inLatestSnapshot;
  return true;
}

function SortableHeader<K extends string>({
  column,
  label,
  sort,
  onSort,
}: {
  column: SortColumn<K>;
  label?: string;
  sort: SortSpec<K>[];
  onSort: (key: K, additive: boolean) => void;
}) {
  const index = sort.findIndex(spec => spec.key === column.key);
  const spec = sort[index];
  return (
    <th
      className={`${th} ${column.right ? 'text-right' : ''}`}
      scope="col"
      aria-sort={index === 0 && spec ? (spec.direction === 'asc' ? 'ascending' : 'descending') : undefined}
    >
      <button
        type="button"
        onClick={event => onSort(column.key, event.shiftKey)}
        className="inline-flex items-center gap-1 uppercase tracking-widest cursor-pointer hover:underline focus-visible:outline focus-visible:outline-accent"
      >
        {label ?? column.label}
        {spec && (
          <span aria-hidden="true">
            {spec.direction === 'asc' ? '↑' : '↓'}
            {sort.length > 1 ? index + 1 : ''}
          </span>
        )}
        {spec && sort.length > 1 && <span className="sr-only">, sort column {index + 1} of {sort.length}</span>}
      </button>
      {column.help && <HelpTip help={column.help} />}
    </th>
  );
}

function MetricSortToggle({ metricBy, onChange }: { metricBy: MetricSortBy; onChange: (next: MetricSortBy) => void }) {
  return (
    <div>
      <span className={controlLabel}>Sort metrics by</span>
      <div className="flex gap-2" role="group" aria-label="Sort metrics by">
        {([{ value: 'value', label: 'Value' }, { value: 'change', label: 'Change' }] as const).map(option => (
          <button
            key={option.value}
            type="button"
            aria-pressed={metricBy === option.value}
            onClick={() => onChange(option.value)}
            className={toggleClass(metricBy === option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function SortSelect<K extends string>({
  id,
  label,
  columns,
  sort,
  defaultLabel,
  onChange,
}: {
  id: string;
  label: string;
  columns: SortColumn<K>[];
  sort: SortSpec<K>[];
  defaultLabel: string;
  onChange: (next: SortSpec<K>[]) => void;
}) {
  const value = sort.length === 1 ? `${sort[0].key}:${sort[0].direction}` : sort.length > 1 ? 'multiple' : '';
  const handleChange = (next: string) => {
    if (next === '') return onChange([]);
    const [key, direction] = next.split(':');
    const column = columns.find(candidate => candidate.key === key);
    if (column && (direction === 'asc' || direction === 'desc')) onChange([{ key: column.key, direction }]);
  };
  return (
    <div className="md:hidden">
      <label htmlFor={id} className={controlLabel}>{label}</label>
      <select
        id={id}
        value={value}
        onChange={event => handleChange(event.target.value)}
        className="glass-input text-accent text-xs block w-full p-2 outline-none cursor-pointer font-mono"
      >
        <option value="" className="bg-surface">{defaultLabel}</option>
        {sort.length > 1 && <option value="multiple" className="bg-surface">Multiple columns</option>}
        {columns.flatMap(column =>
          (['asc', 'desc'] as const).map(direction => (
            <option key={`${column.key}:${direction}`} value={`${column.key}:${direction}`} className="bg-surface">
              {column.label}, {direction === 'asc' ? 'ascending' : 'descending'}
            </option>
          )),
        )}
      </select>
    </div>
  );
}

// Below this width each table row becomes a card, so a reader on a phone reads labelled values
// down the page instead of scrolling sideways. Matches Tailwind's `sm` breakpoint (40rem).
const SMALL_SCREEN_QUERY = '(max-width: 639px)';

function smallScreenQuery(): MediaQueryList | null {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(SMALL_SCREEN_QUERY)
    : null;
}

function subscribeSmallScreen(onChange: () => void): () => void {
  const query = smallScreenQuery();
  if (!query) return () => {};
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

function isSmallScreen(): boolean {
  return smallScreenQuery()?.matches ?? false;
}

// One layout is in the DOM at a time: cards on a phone, the table everywhere else. Nothing is
// hidden with CSS, so a screen reader gets one structure, not two copies of the same values.
function useSmallScreen(): boolean {
  return useSyncExternalStore(subscribeSmallScreen, isSmallScreen, () => false);
}

const GROUPING_OPTIONS: { value: '' | FunctionGroupSeparator; label: string }[] = [
  { value: '', label: 'Off' },
  { value: '_', label: 'Underscore (_)' },
  { value: '.', label: 'Dot (.)' },
  { value: '/', label: 'Slash (/)' },
  { value: '::', label: 'Double colon (::)' },
];

// Copy buttons for a table: Markdown for GitHub, CSV for a spreadsheet, plain text, all from
// the same rows the page shows, in the same order.
function TableCopy({ table, context }: { table: () => ExportTable; context: ExportContext }) {
  const { t } = useI18n();
  const name = table().title;
  return (
    <CopyActions
      prefix={t('tables.copyAs')}
      options={[
        { label: t('tables.markdown'), description: t('tables.copyMarkdown', { name }), text: () => toMarkdown(table(), context) },
        { label: t('tables.csv'), description: t('tables.copyCsv', { name }), text: () => toCsv(table()) },
        { label: t('tables.text'), description: t('tables.copyText', { name }), text: () => toPlainText(table(), context) },
      ]}
    />
  );
}

type ColumnFormats = Record<MetricKey, (value: number) => ShownNumber>;

// One formatter per column, over the values the table shows, so that different values in a
// column never look the same.
function useColumnFormats(rows: FunctionRow[]): ColumnFormats {
  const settings = useContext(NumberSettingsContext);
  return useMemo(
    () => Object.fromEntries(
      COLUMNS.map(c => [c.key, numberFormatter(rows.map(r => (r.present ? r.values[c.key] : null)), METRIC_UNITS[c.key], settings)]),
    ) as ColumnFormats,
    [rows, settings],
  );
}

// Memory has its own column format, like each metric's (see useColumnFormats).
function useMemoryFormat(rows: FunctionRow[]): (value: number) => ShownNumber {
  const settings = useContext(NumberSettingsContext);
  return useMemo(() => numberFormatter(rows.map(r => (r.present ? r.memory : null)), 'bytes', settings), [rows, settings]);
}

// What "Of network cap" means, so a share gives a feeling for the size of the numbers.
const CAP_NOTE = 'Of network cap: the largest share of any per-transaction network limit (CPU, read and write bytes, footprint entries) the function used, with the limits read when it was measured. 100% is the most one transaction may use.';

// The commit label, linked to its GitHub commit page when the source names a repository.
// A missing SHA or a source that is not GitHub stays plain text; a repo is never guessed.
function CommitCell({ commit, commitSha, repo }: { commit: string; commitSha: string; repo: GithubRepo | null }) {
  const label = formatCommit(commit);
  if (commit === '' || commitSha === '' || !repo) return <>{label}</>;
  const href = `https://github.com/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}/commit/${encodeURIComponent(commitSha)}`;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="underline decoration-dotted underline-offset-2 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      {label}
    </a>
  );
}

// The share on the page; exports keep tableExport's formatCap, which does not round.
function formatCap(pct: number | null, t: Translate): string {
  return pct === null ? t('common.notRecorded') : `${formatDecimal(pct, 2)}%`;
}

function functionCount(count: number, t: Translate): string {
  return t(count === 1 ? 'tables.functionCountOne' : 'tables.functionCountMany', { count });
}

function largestChangeText(group: FunctionGroup, t: Translate): string {
  if (!group.largestChange) return t('tables.largestChangeNone');
  return t('tables.largestChange', {
    function: group.largestChange.functionName,
    metric: t(`metric.${group.largestChange.metric}`),
    change: formatChange(group.largestChange.changePct) ?? '',
  });
}

function groupingStorageKey(sourceKey: string): string {
  return `soroban-budget-dashboard:function-grouping:${encodeURIComponent(sourceKey)}`;
}

function readStoredGrouping(sourceKey: string): '' | FunctionGroupSeparator {
  try {
    const stored = window.localStorage.getItem(groupingStorageKey(sourceKey));
    return GROUPING_OPTIONS.some(option => option.value === stored) ? (stored as '' | FunctionGroupSeparator) : '';
  } catch {
    return '';
  }
}

const th = 'px-4 py-3 text-left text-[10px] font-bold uppercase tracking-widest text-accent/70 whitespace-nowrap';
const td = 'px-4 py-3 text-xs whitespace-nowrap';

// What the Cost stability column measures (see functionStability in metrics.ts).
const STABILITY_HELP = {
  id: 'stability',
  label: 'Cost stability',
  text: 'How often and how much CPU instructions changed between consecutive measurements, using the last 21 changes from the same network as the latest measurement. Usual size is the median absolute percent change; a change from 0 has no percentage. The latest change is compared with the 20 changes before it. This does not say whether the code or the network caused a change. Fewer than 3 measurements is too few to say.',
};

// An unsigned percent for a magnitude: '2.5%' or '±0%'.
function formatMagnitude(pct: number): string {
  return formatChange(pct)?.replace(/^[+-]/, '') ?? '';
}

// The cell text: how often the cost changed, the usual and largest sizes, and how the latest
// change compares with the earlier ones.
function stabilityText(stability: FunctionStability): string {
  if (!stability.enough) {
    return stability.measurements === 0
      ? 'No measurements'
      : `Too few measurements (${stability.measurements} of ${MIN_STABILITY_MEASUREMENTS} needed)`;
  }
  const parts = [`Changed in ${stability.changedCount} of ${stability.changes} steps between measurements`];
  if (stability.usualAbsPct !== null) parts.push(`usual size ${formatMagnitude(stability.usualAbsPct)}`);
  if (stability.largestAbsPct !== null) parts.push(`largest ${formatMagnitude(stability.largestAbsPct)}`);
  const latest = stability.latest;
  if (latest) {
    if (!latest.changed) parts.push('latest unchanged');
    else if (latest.pct === null) parts.push('latest is a change from 0 (no percentage)');
    else {
      const change = `latest ${formatChange(latest.pct)}`;
      if (latest.largerThanAll) parts.push(`${change} is larger than any of the last ${latest.compared} changes`);
      else if (latest.compared > 0) parts.push(`${change} is larger than ${latest.smaller} of the last ${latest.compared} changes`);
      else parts.push(change);
    }
  }
  return parts.join(' · ');
}

function MetricValue({ row, metric, format, mode }: { row: FunctionRow; metric: MetricKey; format: (value: number) => ShownNumber; mode: ChangeMode }) {
  const { t } = useI18n();
  const value = row.values[metric];
  const measured = { delta: row.change[metric], pct: row.changePct[metric], base: row.base[metric] };
  const change = formatMetricChange(metric, measured, mode);
  const up = (measured.delta ?? 0) > 0;
  const small = isSmallBase({ ...measured, metric });
  return (
    <span className={`tabular-nums ${value === null ? 'text-accent/40' : 'text-ink'}`}>
      {value === null ? 'not reported' : <Num shown={format(value)} />}
      {change && (
        // The sign carries the direction; color only repeats it.
        <span className={`ml-2 ${small ? 'text-accent/40' : up ? 'text-alert' : 'text-accent/60'}`}>
          {change}
          {small && <span className="ml-1 text-[10px] uppercase" title={t('tables.smallBaseTitle')}>{t('tables.smallBase')}</span>}
        </span>
      )}
    </span>
  );
}

function MetricCell({ row, metric, format, mode }: { row: FunctionRow; metric: MetricKey; format: (value: number) => ShownNumber; mode: ChangeMode }) {
  return (
    <td className={`${td} text-right`}>
      <MetricValue row={row} metric={metric} format={format} mode={mode} />
    </td>
  );
}

// The trend column is left out on narrow screens, where the table already scrolls sideways.
const trendCell = 'hidden sm:table-cell';

// Memory, only when the history has a usable value (see usableMemory in metrics.ts).
function MemoryValue({ row, format }: { row: FunctionRow; format: (value: number) => ShownNumber }) {
  const change = formatChange(row.memoryChangePct);
  const up = (row.memoryChangePct ?? 0) > 0;
  return (
    <span className={`tabular-nums ${row.memory === null ? 'text-accent/40' : 'text-ink'}`}>
      {row.memory === null ? 'not reported' : <Num shown={format(row.memory)} />}
      {change && <span className={`ml-2 ${up ? 'text-alert' : 'text-accent/60'}`}>{change}</span>}
    </span>
  );
}

function MemoryCell({ row, format }: { row: FunctionRow; format: (value: number) => ShownNumber }) {
  return (
    <td className={`${td} text-right`}>
      <MemoryValue row={row} format={format} />
    </td>
  );
}

// One labelled value in a card: the same text the table puts under the column heading.
function CardField({ label, help, children }: { label: string; help?: MetricHelp; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1.5 border-b border-accent/10 last:border-b-0">
      <dt className="text-[10px] font-bold uppercase tracking-widest text-accent/70">
        {label}{help && <HelpTip help={help} />}
      </dt>
      <dd className="min-w-0 break-words text-right text-xs">{children}</dd>
    </div>
  );
}

interface SummaryCardProps {
  summary: FunctionSummary;
  onSelect: (name: string) => void;
  trendMetric: MetricKey | null;
  trendLabel: string;
  showMemory: boolean;
  formats: ColumnFormats;
  memoryFormat: (value: number) => ShownNumber;
  mode: ChangeMode;
  repo: GithubRepo | null;
}

function SummaryCard({ summary: { name, latest, inLatestSnapshot, recent, stability }, onSelect, trendMetric, trendLabel, showMemory, formats, memoryFormat, mode, repo }: SummaryCardProps) {
  const { t } = useI18n();
  return (
    <li className="border border-accent/20 bg-surface/30">
      <article className="p-4">
        <h4 className="text-xs">
          <button
            type="button"
            onClick={() => onSelect(name)}
            data-open-history={name}
            className="flex items-center gap-1 text-accent font-bold hover:underline"
            aria-label={`Show history of ${name}`}
          >
            {name}
            <ChevronRight className="w-3 h-3" />
          </button>
        </h4>
        <dl className="mt-2">
          <CardField label="Measured at">
            <span className="text-accent/70"><CommitCell commit={latest.commit} commitSha={latest.commitSha} repo={repo} /></span>
            {!inLatestSnapshot && <span className="ml-2 text-alert uppercase">{NOT_IN_LATEST}</span>}
          </CardField>
          {trendMetric && (
            <CardField label={`Trend, last ${TREND_WINDOW}`}>
              <TrendLine values={recent.map(r => r.values[trendMetric])} label={trendLabel} />
            </CardField>
          )}
          <CardField label="Cost stability" help={STABILITY_HELP}>
            <span className="text-accent/70">{stabilityText(stability)}</span>
          </CardField>
          {latest.present ? (
            <>
              {COLUMNS.map(c => (
                <CardField key={c.key} label={c.label} help={helpFor(c.label)}>
                  <MetricValue row={latest} metric={c.key} format={formats[c.key]} mode={mode} />
                </CardField>
              ))}
              {showMemory && (
                <CardField label="Memory bytes">
                  <MemoryValue row={latest} format={memoryFormat} />
                </CardField>
              )}
              <CardField label="Of network cap" help={helpFor('Of network cap')}>
                <span className="tabular-nums text-accent/70">{formatCap(latest.pctOfNetworkCap, t)}</span>
              </CardField>
            </>
          ) : (
            <CardField label="Measurement">
              <span className="text-alert uppercase">{REPEATED_NOTE}</span>
            </CardField>
          )}
        </dl>
      </article>
    </li>
  );
}

function SummaryTable({
  summaries,
  onSelect,
  repo,
  caption,
  trendMetric,
  showMemory,
  context,
  mode,
  sort,
  onSort,
}: {
  summaries: FunctionSummary[];
  onSelect: (name: string) => void;
  repo: GithubRepo | null;
  caption: string;
  showMemory: boolean;
  context: ExportContext;
  // The metric the trend line shows; null hides the column.
  trendMetric: MetricKey | null;
  mode: ChangeMode;
  sort: SortSpec<SummarySortKey>[];
  onSort: (key: SummarySortKey, additive: boolean) => void;
}) {
  const { t } = useI18n();
  const trendLabel = trendMetric ? t(`metric.${trendMetric}`) : '';
  const latestRows = useMemo(() => summaries.map(s => s.latest), [summaries]);
  const formats = useColumnFormats(latestRows);
  const memoryFormat = useMemoryFormat(latestRows);
  const small = useSmallScreen();
  return (
    <>
    <div className="px-4 pt-2 pb-1">
      <TableCopy table={() => functionsTable(summaries, caption)} context={context} />
    </div>
    {small ? (
      <ul aria-label={caption} className="space-y-3 px-4 pb-4 font-mono">
        {summaries.map(summary => (
          <SummaryCard
            key={summary.name}
            summary={summary}
            onSelect={onSelect}
            trendMetric={trendMetric}
            trendLabel={trendLabel}
            showMemory={showMemory}
            formats={formats}
            memoryFormat={memoryFormat}
            mode={mode}
            repo={repo}
          />
        ))}
      </ul>
    ) : (
    <ScrollBox label={caption}>
      <table className="w-full border-collapse font-mono">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-accent/20">
            <SortableHeader column={SUMMARY_COLUMNS[0]} sort={sort} onSort={onSort} />
            <SortableHeader column={SUMMARY_COLUMNS[1]} sort={sort} onSort={onSort} />
            <th className={th} scope="col">Cost stability<HelpTip help={STABILITY_HELP} /></th>
            {trendMetric && <th className={`${th} ${trendCell}`} scope="col">Trend, last {TREND_WINDOW}</th>}
            {COLUMNS.map((c, idx) => <SortableHeader key={c.key} column={SUMMARY_COLUMNS[2 + idx]} sort={sort} onSort={onSort} />)}
            {showMemory && <th className={`${th} text-right`} scope="col">Memory bytes</th>}
            <SortableHeader column={SUMMARY_COLUMNS[SUMMARY_COLUMNS.length - 1]} sort={sort} onSort={onSort} />
          </tr>
        </thead>
        <tbody>
          {summaries.map(({ name, latest, inLatestSnapshot, recent, stability }) => (
            <tr key={name} className="border-b border-accent/10 hover:bg-accent/5">
              <th className={`${td} text-left`} scope="row">
                <button
                  type="button"
                  onClick={() => onSelect(name)}
                  data-open-history={name}
                  className="flex items-center gap-1 text-accent font-bold hover:underline"
                  aria-label={t('tables.showHistory', { name })}
                >
                  {name}
                  <ChevronRight className="w-3 h-3" />
                </button>
              </th>
              <td className={`${td} text-accent/70`}>
                <CommitCell commit={latest.commit} commitSha={latest.commitSha} repo={repo} />
                {!inLatestSnapshot && <span className="ml-2 text-alert uppercase">{NOT_IN_LATEST}</span>}
              </td>
              <td className={`${td} text-accent/70 whitespace-normal min-w-48`}>{stabilityText(stability)}</td>
              {trendMetric && (
                <td className={`${td} ${trendCell}`}>
                  <TrendLine values={recent.map(r => r.values[trendMetric])} label={trendLabel} />
                </td>
              )}
              {latest.present ? (
                <>
                  {COLUMNS.map(c => <MetricCell key={c.key} row={latest} metric={c.key} format={formats[c.key]} mode={mode} />)}
                  {showMemory && <MemoryCell row={latest} format={memoryFormat} />}
                  <td className={`${td} text-right tabular-nums text-accent/70`}>{formatCap(latest.pctOfNetworkCap, t)}</td>
                </>
              ) : (
                <td className={`${td} text-alert uppercase`} colSpan={COLUMNS.length + (showMemory ? 3 : 2)}>{REPEATED_NOTE}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollBox>
    )}
    </>
  );
}

interface FunctionsTableProps {
  summaries: FunctionSummary[];
  onSelect: (name: string) => void;
  // Identifies the data source, so the grouping choice is remembered per source.
  sourceKey: string;
  // The GitHub repository to link commits to; null when the source is not a GitHub history.
  repo: GithubRepo | null;
  // Show a memory column: only when the history has a usable memory value.
  showMemory?: boolean;
  // Source, network, commit and date written above a copied table.
  context: ExportContext;
  mode: ChangeMode;
}

// Latest measurement of every function in the history; each row opens that function's history.
// Grouping by contract is off by default and only inferred from function names, so it is
// presented as a display choice rather than a property of the snapshot.
function FunctionsTableView({ summaries, onSelect, sourceKey, repo, context, showMemory = false, mode }: FunctionsTableProps) {
  const { t } = useI18n();
  const [choice, setChoice] = useState(() => ({ sourceKey, separator: readStoredGrouping(sourceKey) }));
  const [trendMetric, setTrendMetric] = useState<MetricKey | null>('cpu_instructions');
  const separator = choice.sourceKey === sourceKey ? choice.separator : readStoredGrouping(sourceKey);
  const [sortChoice, setSortChoice] = useState(() => ({ sourceKey, ...readStoredSort(sourceKey) }));
  const { sort, metricBy } = sortChoice.sourceKey === sourceKey ? sortChoice : readStoredSort(sourceKey);
  const [query, setQuery] = useState('');
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('');
  const searchId = useId();
  const sortSelectId = useId();

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return summaries.filter(
      summary => (!needle || summary.name.toLowerCase().includes(needle)) && matchesQuickFilter(summary, quickFilter),
    );
  }, [summaries, query, quickFilter]);

  const grouped = useMemo(
    () => (separator ? groupFunctionSummaries(filtered, separator) : null),
    [filtered, separator],
  );

  const applySort = (next: SortState<SummarySortKey>) => {
    setSortChoice({ sourceKey, ...next });
    try {
      window.localStorage.setItem(sortStorageKey(sourceKey), JSON.stringify(next));
    } catch {
      // The sort still applies for this visit when storage is unavailable.
    }
  };
  const handleSort = (key: SummarySortKey, additive: boolean) => applySort({ sort: nextSort(sort, key, additive), metricBy });
  const clearFilter = () => {
    setQuery('');
    setQuickFilter('');
  };

  const handleGroupingChange = (value: string) => {
    const next = GROUPING_OPTIONS.some(option => option.value === value)
      ? (value as '' | FunctionGroupSeparator)
      : '';
    setChoice({ sourceKey, separator: next });
    // The key holds the address, so an address that may carry a token is not stored.
    if (!canStoreMutes(sourceKey)) return;
    try {
      window.localStorage.setItem(groupingStorageKey(sourceKey), next);
    } catch {
      // The choice still applies for this visit when storage is unavailable.
    }
  };

  return (
    <section className="p-6 bg-surface/40 border-t border-accent/20" aria-label={t('tables.functions')}>
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 mb-4">
        <div>
          <h3 id={FUNCTIONS_HEADING_ID} tabIndex={-1} className="text-sm font-bold text-accent uppercase tracking-widest mb-1 flex items-center gap-2 outline-none">
            <ListTree className="w-4 h-4" /> {t('tables.functions')}
          </h3>
          <p className="text-[10px] text-accent/50 uppercase">
            {t('tables.functionsNote')}
          </p>
          <p className="text-[10px] text-accent/50 mt-1 max-w-3xl">{CAP_NOTE}</p>
          <p className="text-[10px] text-accent/50 mt-1 max-w-3xl">
            Cost stability uses CPU instructions from the same network: how often the value changed over the last 21 changes, the usual (median) and largest percent change, and how the latest change compares with the 20 before it. It does not say whether the code or the network caused a change.
          </p>
        </div>
        <div data-print="hide" className="flex flex-col sm:flex-row gap-4 shrink-0">
        <div className="hidden sm:block">
          <label htmlFor="function-trend" className="block text-xs text-accent font-bold uppercase tracking-widest mb-1">
            {t('tables.trendLine')}
          </label>
          <select
            id="function-trend"
            value={trendMetric ?? ''}
            onChange={event => setTrendMetric(COLUMNS.find(c => c.key === event.target.value)?.key ?? null)}
            aria-describedby="function-trend-hint"
            className="glass-input text-accent text-xs block w-full sm:w-48 p-2 outline-none cursor-pointer font-mono"
          >
            {COLUMNS.map(c => <option key={c.key} value={c.key} className="bg-surface">{t(`metric.${c.key}`)}</option>)}
            <option value="" className="bg-surface">{t('tables.off')}</option>
          </select>
          <p id="function-trend-hint" className="text-[10px] text-accent/50 mt-1 max-w-48">
            {t('tables.trendHint', { count: TREND_WINDOW })}
          </p>
        </div>
        <div>
          <label htmlFor="function-grouping" className="block text-xs text-accent font-bold uppercase tracking-widest mb-1">
            {t('tables.groupBy')}
          </label>
          <select
            id="function-grouping"
            value={separator}
            onChange={event => handleGroupingChange(event.target.value)}
            aria-describedby="function-grouping-hint"
            className="glass-input text-accent text-xs block w-full lg:w-56 p-2 outline-none cursor-pointer font-mono"
          >
            {GROUPING_OPTIONS.map(option => (
              <option key={option.value || 'off'} value={option.value} className="bg-surface">
                {option.label}
              </option>
            ))}
          </select>
          <p id="function-grouping-hint" className="text-[10px] text-accent/50 mt-1 max-w-56">
            {t('tables.groupHint')}
          </p>
        </div>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-4 mb-2">
        <div>
          <label htmlFor={searchId} className={controlLabel}>Search functions</label>
          <input
            id={searchId}
            type="search"
            value={query}
            onChange={event => setQuery(event.target.value)}
            className="glass-input text-accent text-xs block w-56 p-2 outline-none font-mono"
          />
        </div>
        <div>
          <span className={controlLabel}>Show only</span>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Quick filters">
            {QUICK_FILTERS.map(filter => (
              <button
                key={filter.value}
                type="button"
                aria-pressed={quickFilter === filter.value}
                onClick={() => setQuickFilter(quickFilter === filter.value ? '' : filter.value)}
                className={toggleClass(quickFilter === filter.value)}
              >
                {filter.label}
              </button>
            ))}
          </div>
        </div>
        <MetricSortToggle metricBy={metricBy} onChange={next => applySort({ sort, metricBy: next })} />
        <SortSelect
          id={sortSelectId}
          label="Sort by"
          columns={SUMMARY_COLUMNS}
          sort={sort}
          defaultLabel="Original order"
          onChange={next => applySort({ sort: next, metricBy })}
        />
      </div>
      <p role="status" aria-label="Matching functions" aria-live="polite" className="text-xs text-accent/70 mb-1">
        Showing {filtered.length} of {functionCount(summaries.length, t)}
      </p>
      <p className="text-[10px] text-accent/50 mb-4">{SORT_HINT}</p>

      {filtered.length === 0 && summaries.length > 0 ? (
        <div className="border border-accent/20 px-4 py-6 text-center">
          <p className="text-xs text-accent/70 mb-3">No functions match this filter.</p>
          <button type="button" onClick={clearFilter} className="glass-button px-4 py-2 text-xs uppercase">
            Clear filter
          </button>
        </div>
      ) : !grouped ? (
        <SummaryTable summaries={sortSummaries(filtered, sort, metricBy)} onSelect={onSelect} repo={repo} caption="All functions" context={context} showMemory={showMemory} trendMetric={trendMetric} mode={mode} sort={sort} onSort={handleSort} />
      ) : (
        <div className="space-y-4">
          {grouped.groups.map(group => (
            <details key={group.name} open className="border border-accent/20 bg-accent/5">
              <summary className="cursor-pointer px-4 py-3 text-xs text-accent hover:bg-accent/10">
                <span className="font-bold">{group.name}</span>
                <span className="text-accent/60"> · {functionCount(group.summaries.length, t)} · {largestChangeText(group, t)}</span>
              </summary>
              <SummaryTable summaries={sortSummaries(group.summaries, sort, metricBy)} onSelect={onSelect} repo={repo} caption={`Functions in ${group.name}`} context={context} showMemory={showMemory} trendMetric={trendMetric} mode={mode} sort={sort} onSort={handleSort} />
            </details>
          ))}
          {grouped.ungrouped.length > 0 && (
            <details open className="border border-accent/20">
              <summary className="cursor-pointer px-4 py-3 text-xs text-accent hover:bg-accent/10">
                <span className="font-bold">{t('tables.ungrouped')}</span>
                <span className="text-accent/60"> · {functionCount(grouped.ungrouped.length, t)}</span>
              </summary>
              <SummaryTable summaries={sortSummaries(grouped.ungrouped, sort, metricBy)} onSelect={onSelect} repo={repo} caption="Functions without a group" context={context} showMemory={showMemory} trendMetric={trendMetric} mode={mode} sort={sort} onSort={handleSort} />
            </details>
          )}
          {grouped.groups.length === 0 && grouped.ungrouped.length === 0 && (
            <p className="text-xs text-accent/60">{t('tables.noFunctions')}</p>
          )}
        </div>
      )}
    </section>
  );
}

interface HistoryRowProps {
  row: FunctionRow;
  index: number;
  highlighted: boolean;
  pinned: boolean;
  formats: ColumnFormats;
  // The memory column's format, or null when the table has no memory column.
  memoryFormat: ((value: number) => ShownNumber) | null;
  repo: GithubRepo | null;
  onOpen: (index: number) => void;
  // The reader's note on this commit ('' for none).
  note: string;
  mode: ChangeMode;
  // The snapshot's network, given only when the rows are not all on the same one (#113).
  network?: NetworkLabel;
  // The network differs from the snapshot before.
  networkChanged?: boolean;
}

// The network cell's content: the label, and a word where it changed, so the change is not colour alone.
function NetworkCellContent({ network, changed }: { network: NetworkLabel; changed: boolean }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <NetworkBadge label={network} />
      {changed && <span className="text-alert uppercase">⇄ changed</span>}
    </span>
  );
}

// The card version of HistoryRow, with every value labelled.
const HistoryCard = memo(function HistoryCard({ row, index, highlighted, pinned, formats, memoryFormat, repo, onOpen, note, mode, network, networkChanged = false }: HistoryRowProps) {
  const { t } = useI18n();
  return (
    <li
      aria-current={pinned ? 'true' : undefined}
      className={`border border-accent/20 ${highlighted ? 'bg-accent/15 outline outline-1 outline-accent' : 'bg-surface/30'}`}
    >
      <article className="p-4">
        <h4 className="text-xs">
          <button
            type="button"
            onClick={() => onOpen(index)}
            className="flex items-center gap-1 text-accent font-bold hover:underline"
            aria-label={`Open details of commit ${formatCommit(row.commit)}`}
          >
            {formatCommit(row.commit)}
            <ChevronRight className="w-3 h-3" />
          </button>
        </h4>
        <dl className="mt-2">
          {repo && row.commitSha !== '' && (
            <CardField label="Commit page">
              <CommitCell commit={row.commit} commitSha={row.commitSha} repo={repo} />
            </CardField>
          )}
          <CardField label="Generated">
            <span className="text-accent/70"><Time value={row.generatedAt} /></span>
          </CardField>
          {network && (
            <CardField label="Network">
              <NetworkCellContent network={network} changed={networkChanged} />
            </CardField>
          )}
          {row.present ? (
            <>
              {COLUMNS.map(c => (
                <CardField key={c.key} label={c.label} help={helpFor(c.label)}>
                  <MetricValue row={row} metric={c.key} format={formats[c.key]} mode={mode} />
                </CardField>
              ))}
              {memoryFormat && (
                <CardField label="Memory bytes">
                  <MemoryValue row={row} format={memoryFormat} />
                </CardField>
              )}
              <CardField label="Of network cap" help={helpFor('Of network cap')}>
                <span className="tabular-nums text-accent/70">{formatCap(row.pctOfNetworkCap, t)}</span>
              </CardField>
            </>
          ) : (
            <CardField label="Measurement">
              <span className="text-alert uppercase">{row.repeated ? REPEATED_NOTE : NOT_IN_SNAPSHOT}</span>
            </CardField>
          )}
          <CardField label="Your note">
            <span className="whitespace-pre-wrap break-words text-accent/80">{note || 'No note'}</span>
          </CardField>
        </dl>
      </article>
    </li>
  );
});

// Memoized, so moving the highlight re-renders only the row it leaves and the row it reaches.
const HistoryRow = memo(function HistoryRow({ row, index, highlighted, pinned, formats, memoryFormat, repo, onOpen, note, mode, network, networkChanged = false }: HistoryRowProps) {
  const { t } = useI18n();
  return (
    <tr
      aria-current={pinned ? 'true' : undefined}
      className={`border-b border-accent/10 ${highlighted ? 'bg-accent/15 outline outline-1 outline-accent' : ''}`}
    >
      <th className={`${td} text-left text-accent font-bold`} scope="row">
        <span className="flex items-center gap-1">
          <CommitCell commit={row.commit} commitSha={row.commitSha} repo={repo} />
          <button
            type="button"
            onClick={() => onOpen(index)}
            className="flex items-center text-accent hover:underline"
            aria-label={`Open details of commit ${formatCommit(row.commit)}`}
          >
            <ChevronRight className="w-3 h-3" />
          </button>
        </span>
      </th>
      <td className={`${td} text-accent/70`}><Time value={row.generatedAt} /></td>
      {network && <td className={td}><NetworkCellContent network={network} changed={networkChanged} /></td>}
      {row.present ? (
        <>
          {COLUMNS.map(c => <MetricCell key={c.key} row={row} metric={c.key} format={formats[c.key]} mode={mode} />)}
          {memoryFormat && <MemoryCell row={row} format={memoryFormat} />}
          <td className={`${td} text-right tabular-nums text-accent/70`}>{formatCap(row.pctOfNetworkCap, t)}</td>
        </>
      ) : (
        <td className={`${td} text-alert uppercase`} colSpan={COLUMNS.length + (memoryFormat ? 2 : 1)}>
          {row.repeated ? t('tables.repeatedNote') : t('tables.notInSnapshot')}
        </td>
      )}
      <td className="px-4 py-3 text-xs min-w-48 max-w-80 whitespace-normal break-words text-accent/80">{note}</td>
    </tr>
  );
});

interface FunctionHistoryTableProps {
  name: string;
  rows: FunctionRow[];
  // Called with this history's function, so focus can return to that function's row.
  onBack: (name: string) => void;
  context: ExportContext;
  // The GitHub repository to link commits to; null when the source is not a GitHub history.
  repo: GithubRepo | null;
  // Snapshot index of the commit highlighted on the charts, and of the one chosen for comparison.
  highlightedIndex: number | null;
  pinnedIndex: number | null;
  onOpen: (index: number) => void;
  // Show a memory column: only when the history has a usable memory value.
  showMemory?: boolean;
  // The reader's notes by commit (first seven characters).
  commitNotes?: Record<string, string>;
  mode: ChangeMode;
  // Each row's network, oldest first like `rows`; a Network column appears when they differ (#113).
  networks?: NetworkLabel[];
}

// Rows drawn until the reader asks for all (#62). A full history is 200 rows, most of the page's
// elements once the table opens, and a jump is usually traced among the newest commits.
const HISTORY_ROWS = 50;

// Every snapshot's measurement of one function, newest first, so a jump can be traced to its commit.
function FunctionHistoryTableView({ name, rows, onBack, context, repo, highlightedIndex, pinnedIndex, onOpen, showMemory = false, commitNotes, mode, networks }: FunctionHistoryTableProps) {
  const { t } = useI18n();
  // Each row's network and whether it changed there, only when the rows are not all on one network.
  const rowNetworks = useMemo(() => {
    if (!networks || networks.length !== rows.length || new Set(networks.map(n => n.full)).size < 2) return null;
    return new Map(rows.map((row, i) => [row, { network: networks[i], changed: i > 0 && networks[i].full !== networks[i - 1].full }]));
  }, [rows, networks]);
  const [{ sort, metricBy }, setSortState] = useState<SortState<HistorySortKey>>({ sort: [], metricBy: 'value' });
  const sortSelectId = useId();
  const newestFirst = sortHistoryRows([...rows].reverse(), sort, metricBy);
  // The first HISTORY_ROWS rows in the chosen order, or all of them. The total is always stated,
  // so a shorter table never reads as a shorter history.
  const [showAll, setShowAll] = useState(false);
  const rowsId = useId();
  const limited = newestFirst.length > HISTORY_ROWS;
  const shownRows = limited && !showAll ? newestFirst.slice(0, HISTORY_ROWS) : newestFirst;
  const total = newestFirst.length;
  const sorted = sort.length > 0;
  const handleSort = (key: HistorySortKey, additive: boolean) =>
    setSortState({ sort: nextSort(sort, key, additive), metricBy });
  const formats = useColumnFormats(rows);
  const memoryFormat = useMemoryFormat(rows);
  const small = useSmallScreen();
  return (
    <section id={`function-history-${name}`} className="p-6 bg-surface/40 border-t border-accent/20" aria-label={`History of ${name}`}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div>
          <h3 id={historyHeadingId(name)} tabIndex={-1} className="text-sm font-bold text-accent uppercase tracking-widest mb-1 flex items-center gap-2 outline-none">
            <History className="w-4 h-4" /> {t('tables.history')} <span className="normal-case">{name}</span>
          </h3>
          <p className="text-[10px] text-accent/50 uppercase">
            {sort.length === 0 ? t('tables.historyNote') : 'Sorted by the selected column. Changes are against the snapshot chosen above.'}
          </p>
          <p className="text-[10px] text-accent/50 mt-1 max-w-3xl">{t('tables.capNote')}</p>
        </div>
        <button type="button" onClick={() => onBack(name)} className="glass-button px-4 py-2 flex items-center gap-2 text-xs whitespace-nowrap">
          <ArrowLeft className="w-4 h-4" /> {t('tables.allFunctionsButton')}
        </button>
      </div>
      <div className="mb-3">
        <TableCopy table={() => historyTable(name, rows, networks?.map(networkExportText))} context={context} />
        <p className="text-[10px] text-accent/50 mt-1">{t('tables.copyNote')}</p>
      </div>
      <div className="flex flex-wrap items-end gap-4 mb-2">
        <MetricSortToggle metricBy={metricBy} onChange={next => setSortState({ sort, metricBy: next })} />
        <SortSelect
          id={sortSelectId}
          label={`Sort ${name} history by`}
          columns={HISTORY_COLUMNS}
          sort={sort}
          defaultLabel="Newest first"
          onChange={next => setSortState({ sort: next, metricBy })}
        />
      </div>
      <p className="text-[10px] text-accent/50 mb-4">{SORT_HINT}</p>
      {limited && (
        <div className="flex flex-wrap items-center gap-3 mb-4">
          <p role="status" aria-label={t('tables.rowsAria')} className="text-[10px] text-accent/70 uppercase">
            {showAll ? t('tables.rowsAll', { total }) : t(sorted ? 'tables.rowsFirst' : 'tables.rowsNewest', { total, shown: HISTORY_ROWS })}
          </p>
          <button
            type="button"
            aria-expanded={showAll}
            aria-controls={rowsId}
            onClick={() => setShowAll(all => !all)}
            className="glass-button px-3 py-1 text-[10px] uppercase tracking-widest whitespace-nowrap"
          >
            {showAll ? t(sorted ? 'tables.showFirstRows' : 'tables.showNewestRows', { shown: HISTORY_ROWS }) : t('tables.showAllRows', { total })}
          </button>
        </div>
      )}
      {small ? (
        <ul id={rowsId} aria-label="Snapshots" className="space-y-3 font-mono">
          {shownRows.map((row, i) => {
            const index = rows.length - 1 - i;
            return (
              <HistoryCard
                key={`${row.commit}-${i}`}
                row={row}
                index={index}
                highlighted={index === highlightedIndex}
                pinned={index === pinnedIndex}
                formats={formats}
                memoryFormat={showMemory ? memoryFormat : null}
                repo={repo}
                onOpen={onOpen}
                mode={mode}
                note={commitNotes?.[row.commit] ?? ''}
                network={rowNetworks?.get(row)?.network}
                networkChanged={rowNetworks?.get(row)?.changed}
              />
            );
          })}
        </ul>
      ) : (
      <ScrollBox label={`Snapshots of ${name}`}>
        <table id={rowsId} className="w-full border-collapse font-mono">
          <thead>
            <tr className="border-b border-accent/20">
              <SortableHeader column={HISTORY_COLUMNS[0]} label={t('tables.commit')} sort={sort} onSort={handleSort} />
              <SortableHeader column={HISTORY_COLUMNS[1]} label={t('tables.generated')} sort={sort} onSort={handleSort} />
              {rowNetworks && <th className={th} scope="col">{t('tables.network')}</th>}
              {COLUMNS.map((c, idx) => <SortableHeader key={c.key} column={HISTORY_COLUMNS[2 + idx]} label={t(`metric.${c.key}`)} sort={sort} onSort={handleSort} />)}
              {showMemory && <th className={`${th} text-right`} scope="col">{t('tables.memoryBytes')}</th>}
              <SortableHeader column={HISTORY_COLUMNS[HISTORY_COLUMNS.length - 1]} label={t('tables.ofNetworkCap')} sort={sort} onSort={handleSort} />
              <th className={th} scope="col">{t('tables.yourNote')}</th>
            </tr>
          </thead>
          <tbody>
            {shownRows.map((row, i) => {
              const index = rows.length - 1 - i;
              return (
                <HistoryRow
                  key={`${row.commit}-${i}`}
                  row={row}
                  index={index}
                  highlighted={index === highlightedIndex}
                  pinned={index === pinnedIndex}
                  formats={formats}
                  memoryFormat={showMemory ? memoryFormat : null}
                  repo={repo}
                  onOpen={onOpen}
                  mode={mode}
                  note={commitNotes?.[row.commit] ?? ''}
                  network={rowNetworks?.get(row)?.network}
                  networkChanged={rowNetworks?.get(row)?.changed}
                />
              );
            })}
          </tbody>
        </table>
      </ScrollBox>
      )}
    </section>
  );
}

function notRecorded(value: string, t: Translate): string {
  return value === '' ? t('common.notRecorded') : value;
}

interface SnapshotDetailsProps {
  detail: SnapshotDetail;
  index: number;
  count: number;
  onMove: (index: number) => void;
  onClose: () => void;
}

// One snapshot's metadata and every function's values, opened from a chart point or a history row.
// Escape or the close button releases the commit; the opener returns focus to the chart.
export function SnapshotDetails({ detail, index, count, onMove, onClose }: SnapshotDetailsProps) {
  const { t } = useI18n();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const formats = useColumnFormats(useMemo(() => detail.functions.map(f => f.row), [detail]));
  const title = t('tables.snapshot', { commit: notRecorded(detail.commit.substring(0, 7), t) });
  return (
    <section
      role="dialog"
      aria-labelledby="snapshot-details-title"
      className="p-6 bg-surface/60 border-t-2 border-white/60"
      onKeyDown={e => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-4">
        <div>
          <h3 id="snapshot-details-title" ref={heading} tabIndex={-1} className="text-sm font-bold text-ink uppercase tracking-widest mb-2 outline-none">
            {title} <span className="text-accent/60 font-normal">{t('tables.snapshotOf', { index: index + 1, count })}</span>
          </h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[10px] uppercase text-accent/70">
            <dt>{t('tables.commit')}</dt><dd className="text-ink normal-case break-all">{notRecorded(detail.commit, t)}</dd>
            <dt>{t('tables.generated')}</dt><dd className="text-ink"><Time value={detail.generatedAt} /></dd>
            <dt>{t('tables.network')}</dt><dd className="text-ink"><NetworkBadge label={networkLabel({ network: detail.network, generated_at: detail.generatedAt })} /></dd>
            <dt>{t('tables.schema')}</dt><dd className="text-ink">{notRecorded(detail.schemaVersion, t)}</dd>
          </dl>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => onMove(index - 1)} disabled={index === 0} className="glass-button px-3 py-2 flex items-center gap-1 text-xs disabled:opacity-30" aria-label={t('tables.previousAria')}>
            <ChevronLeft className="w-4 h-4" /> {t('tables.previous')}
          </button>
          <button type="button" onClick={() => onMove(index + 1)} disabled={index === count - 1} className="glass-button px-3 py-2 flex items-center gap-1 text-xs disabled:opacity-30" aria-label={t('tables.nextAria')}>
            {t('tables.next')} <ChevronRight className="w-4 h-4" />
          </button>
          <button type="button" onClick={onClose} className="glass-button px-3 py-2 flex items-center gap-1 text-xs" aria-label={t('tables.closeAria')}>
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
      {detail.functions.length === 0 ? (
        <p className="text-xs text-accent/60 uppercase">{t('tables.noFunctionsSnapshot')}</p>
      ) : (
        <ScrollBox label="Functions in this snapshot">
          <table className="w-full border-collapse font-mono">
            <thead>
              <tr className="border-b border-accent/20">
                <th className={th} scope="col">{t('tables.function')}</th>
                {COLUMNS.map(c => <th key={c.key} className={`${th} text-right`} scope="col">{t(`metric.${c.key}`)}</th>)}
                <th className={`${th} text-right`} scope="col">{t('tables.ofNetworkCap')}</th>
              </tr>
            </thead>
            <tbody>
              {detail.functions.map(({ name, row }) => (
                <tr key={name} className="border-b border-accent/10">
                  <th className={`${td} text-left text-accent font-bold`} scope="row">{name}</th>
                  {row.present ? (
                    <>
                      {COLUMNS.map(c => <MetricCell key={c.key} row={row} metric={c.key} format={formats[c.key]} mode="percent" />)}
                      <td className={`${td} text-right tabular-nums text-accent/70`}>{formatCap(row.pctOfNetworkCap, t)}</td>
                    </>
                  ) : (
                    <td className={`${td} text-alert uppercase`} colSpan={COLUMNS.length + 1}>{t('tables.repeatedNote')}</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollBox>
      )}
    </section>
  );
}

export const FunctionsTable = memo(FunctionsTableView);
export const FunctionHistoryTable = memo(FunctionHistoryTableView);
