import { useState, useEffect, useMemo, useCallback, useContext, useRef } from 'react';
import type { DragEvent, MouseEvent } from 'react';
import { ArrowLeft, ChevronDown, Zap, Clock, FlaskConical, ScanSearch } from 'lucide-react';
import type { GithubTag, SnapshotHistory } from '../api';
import { fetchGithubTags, githubRepoFromUrl, parseHistoryText, resolveDataSource, sourceFromSearch, MAX_HISTORY_BYTES, MAX_HISTORY_LABEL } from '../api';
import { comparisonRows, functionHistory, functionKey, functionSummaries, detectRegressions, regressionOffenders, seriesChanges, hasUsableMemory, largestRegression, METRIC_LABELS, MAX_COMPARED, MEMORY_KEY, memoryRows, METRIC_KEYS, metricValue, snapshotDetail, toChartPoints, toRelativePoints, withRegressionMarks } from '../metrics';
import type { ChartPoint, MetricKey, SeriesRow } from '../metrics';
import { buildChartCsv, chartCsvFilename, CSV_METRIC_COLUMNS, CSV_METRIC_UNITS, triggerDownload } from '../export';
import type { CsvColumn } from '../export';
import Header from '../components/Header';
import DownloadHistory from '../components/DownloadHistory';
import RefreshFailed from '../components/RefreshFailed';
import ErrorBoundary from '../components/ErrorBoundary';
import CompareProjects from '../components/CompareProjects';
import CompareLocalSnapshot from '../components/CompareLocalSnapshot';
import HistoryIndexView from '../components/HistoryIndexView';
import HistoryRange from '../components/HistoryRange';
import type { IndexRange } from '../components/HistoryRange';
import MetricChart from '../components/MetricChart';
import FunctionPicker from '../components/FunctionPicker';
import StackedChart from '../components/StackedChart';
import { FunctionHistoryTable, FunctionsTable, SnapshotDetails } from '../components/FunctionTables';
import { DENSE_POINTS } from '../chartDensity';
import { FUNCTIONS_HEADING_ID, historyHeadingId } from '../focusTargets';
import HeatMap from '../components/HeatMap';
import { sortByTime } from '../timeAxis';
import { EmptyScreen, ErrorScreen, LoadingScreen, RateLimitedScreen } from '../components/StateScreens';
import SetupGuide from '../components/SetupGuide';
import { loadSetupClosed, saveSetupClosed } from '../setupGuide';
import StatusCards from '../components/StatusCards';
import TelemetryGuide from '../components/TelemetryGuide';
import TrendAlerts from '../components/TrendAlerts';
import JumpLog from '../components/JumpLog';
import ThresholdSettings from '../components/ThresholdSettings';
import { loadThresholds, saveThresholds } from '../thresholds';
import type { Thresholds } from '../thresholds';
import TopMovers from '../components/TopMovers';
import FunctionChanges from '../components/FunctionChanges';
import ReleaseSummary from '../components/ReleaseSummary';
import SingleSnapshotGuide from '../components/SingleSnapshotGuide';
import ShortcutsHelp from '../components/ShortcutsHelp';
import { loadShortcutsEnabled, saveShortcutsEnabled, stepFunction, useShortcuts } from '../shortcuts';
import type { ShortcutAction } from '../shortcuts';
import PrintSummary from '../components/PrintSummary';
import DataDetails from '../components/DataDetails';
import { NumberControls } from '../components/Num';
import { NumberSettingsContext } from '../numberContext';
import { loadNumberSettings, saveNumberSettings } from '../numbers';
import type { NumberSettings } from '../numbers';
import { copyExactNumbers } from '../copyNumbers';
import { Time, TimeControls } from '../components/Time';
import { TimeSettingsContext } from '../timeContext';
import { formatTime, loadTimeSettings, saveTimeSettings } from '../time';
import type { TimeSettings } from '../time';
import { CAP_WARNING_PCT, capRuleApplies, findTrends } from '../trends';
import { latestFalls, steadyFalls } from '../improvements';
import BestFalls from '../components/BestFalls';
import { clearRecentSources, forgetRecentSource, loadRecentSources, rememberRecentSource } from '../recentSources';
import { CHART_GUIDE_URL } from '../docsLinks';
import { notMeasured } from '../historyFile';
import { safeSource } from '../dataDetails';
import { convertSourceLink } from '../sourceLinks';
import { networkChanges, networkChangeText, networkExportText, networkLabel } from '../networkLabel';
import { NetworkBadge } from '../components/NetworkBadge';
import { ExampleChoices, ExamplePanel } from '../components/LiveExamples';
import { exampleForSource, exampleFromSearch, searchWithExample } from '../examples';
import type { LiveExample } from '../examples';
import type { NetworkLabel } from '../networkLabel';
import { historyOrderInfo } from '../snapshotOrder';
import { useHistory } from '../useHistory';
import ChangeControls from '../components/ChangeControls';
import { formatChange, loadChangeMode, saveChangeMode } from '../changeFormat';
import type { ChangeMode } from '../changeFormat';
import type { ChangeBase } from '../metrics';
import { useNotes } from '../useNotes';
import { shortCommit } from '../notes';
import CommitNotes from '../components/CommitNotes';
import { usePageTitle } from '../usePageTitle';
import { sourceName } from '../pageTitle';
import { sourceKind } from '../problemReport';
import type { SourceKind } from '../problemReport';
import WhatsNew from '../components/WhatsNew';
import type { PageState } from '../pageTitle';
import type { FetchInfo, HistoryState } from '../useHistory';
import type { MetricSeries } from '../components/MetricChart';
import type { ExportContext } from '../tableExport';
import AxisModeSwitch from '../components/AxisModeSwitch';
import LimitRanking from '../components/LimitRanking';
import { useI18n } from '../i18n';
import type { Translate } from '../i18n';
import { DEFAULT_AXIS_MODE, loadAxisModes, saveAxisModes } from '../axis';
import type { AxisMode, AxisModes } from '../axis';
import { networkView } from '../networks';
import type { TooltipChanges } from '../tooltipChange';

const MEMORY_SERIES: MetricSeries[] = [{ key: MEMORY_KEY, name: 'MEMORY_BYTES', color: 'var(--s3)' }];

// Comparing functions, or splitting the total by function, gives each metric its own chart.
const COMPARE_METRICS: { key: MetricKey; title: string; unit: string }[] = [
  { key: 'cpu_instructions', title: 'metric.cpu_instructions', unit: 'unit.instructions' },
  { key: 'read_bytes', title: 'metric.read_bytes', unit: 'unit.bytes' },
  { key: 'write_bytes', title: 'metric.write_bytes', unit: 'unit.bytes' },
  { key: 'read_entries', title: 'All footprint entries', unit: 'unit.entries' },
  { key: 'write_entries', title: 'Read-write footprint entries', unit: 'unit.entries' },
];
// One color and one dash pattern per compared function (MAX_COMPARED of each), so lines differ without color.
const COMPARE_COLORS = ['var(--accent)', 'var(--alert)', 'var(--s3)', 'var(--s4)', 'var(--s5)'];
const COMPARE_DASHES = [undefined, '8 4', '2 3', '12 3 2 3', '1 6'];
// Each chart keeps its own axis choice. The total CPU chart and the comparison's share one.
const TOTAL_CHART_IDS = ['cpu_instructions', 'bytes', 'entries', 'network_cap'];
const COMPARE_CHART_IDS: string[] = COMPARE_METRICS.map(m => m.key);
const ALL_CHART_IDS = [...new Set([...TOTAL_CHART_IDS, ...COMPARE_CHART_IDS])];

// Read once to screen readers when a commit is chosen; unknown values are said as such, never as 0.
function announcement(point: ChartPoint, t: Translate, language: string): string {
  const announced = new Intl.NumberFormat(language);
  const say = (value: number | null) => (value === null ? t('tables.notReported') : announced.format(value));
  return t('dashboard.announcement', {
    commit: point.commit || t('common.notRecorded'),
    cpu: say(point.cpu_instructions),
    readBytes: say(point.read_bytes),
    writeBytes: say(point.write_bytes),
    allEntries: say(point.read_entries),
    writeEntries: say(point.write_entries),
  });
}

interface HistoryViewProps {
  history: SnapshotHistory;
  fetchInfo: FetchInfo | null;
  // No names: all functions (the sum). One name: that function. Several: compared side by side.
  selection: string[];
  onSelectionChange: (selection: string[]) => void;
  // The section of the history the charts show; null is the whole history.
  range: IndexRange | null;
  onRangeChange: (range: IndexRange | null) => void;
  // Charts show percent change since the first visible snapshot instead of absolute values.
  relative: boolean;
  onRelativeChange: (relative: boolean) => void;
  // The charts' horizontal axis: real time instead of one step per commit.
  timeAxis: boolean;
  onTimeAxisChange: (timeAxis: boolean) => void;
  // Mark the points that rose above the regression limit on the charts.
  markers: boolean;
  onMarkersChange: (markers: boolean) => void;
  // The vertical axis the reader chose, by chart; a chart with no choice uses its default.
  axisModes: AxisModes;
  onAxisModesChange: (chartIds: string[], mode: AxisMode) => void;
  sourceKey: string;
  // The network whose snapshots are shown; null is the newest snapshot's network.
  selectedNetwork: string | null;
  onSelectNetwork: (network: string) => void;
  // The live example on the page, if any (#104).
  example: LiveExample | null;
  // Loads another source: an example from the sample note, or '' to go back to the sample.
  onLoadSource: (source: string) => void;
  // The data source as entered ('' is the sample data), for the data notes, details and downloads.
  source: string;
  // The alert limits the reader chose (#117).
  thresholds: Thresholds;
  // Opens the setup panel from the sample note (#105).
  onShowSetup: () => void;
}

// The loaded history, which has at least one snapshot.
function HistoryView({ history, fetchInfo, selection: requestedSelection, onSelectionChange, range, onRangeChange, relative, onRelativeChange, markers, onMarkersChange, timeAxis, onTimeAxisChange, axisModes, onAxisModesChange, sourceKey, selectedNetwork, onSelectNetwork, source, thresholds, example, onLoadSource, onShowSetup }: HistoryViewProps) {
  const { t, language } = useI18n();
  // Only known networks are offered, by core's rule (#114): a snapshot whose network is unknown
  // does not split the history, and with two or more networks it is hidden, since it cannot be placed.
  // With more than one network, only the chosen network's snapshots are shown and compared (#116).
  const view = useMemo(() => networkView(history.snapshots, selectedNetwork), [history.snapshots, selectedNetwork]);
  const { snapshots, groups: networkGroups, omitted: omittedCount } = view;
  const activeNetwork = view.active ?? '';
  // An <option> holds text only, so the network list formats its times here, as <Time> would.
  const timeSettings = useContext(TimeSettingsContext);
  const now = Date.now();
  // A function the chosen network never measured is dropped from the selection.
  const selection = useMemo(() => {
    const measured = new Set(snapshots.flatMap(s => s.functions.map(f => f.name)));
    return requestedSelection.every(name => measured.has(name)) ? requestedSelection : requestedSelection.filter(name => measured.has(name));
  }, [snapshots, requestedSelection]);
  const droppedSelection = useMemo(() => requestedSelection.filter(name => !selection.includes(name)), [requestedSelection, selection]);
  // A range from another history may not fit this one.
  const visibleRange = useMemo<IndexRange>(
    () => (range && range.endIndex < snapshots.length ? range : { startIndex: 0, endIndex: snapshots.length - 1 }),
    [range, snapshots.length]
  );
  const zoomed = visibleRange.startIndex > 0 || visibleRange.endIndex < snapshots.length - 1;
  // Charts draw the visible section only; alerts, cards and tables keep the whole history.
  const visibleSnapshots = useMemo(
    () => snapshots.slice(visibleRange.startIndex, visibleRange.endIndex + 1),
    [snapshots, visibleRange]
  );
  // The networks of the charted snapshots, each once, for the charts' text (#113).
  const shownNetworks = useMemo(() => {
    const seen = new Map<string, NetworkLabel>();
    for (const snapshot of visibleSnapshots) {
      const label = networkLabel(snapshot);
      if (!seen.has(label.full)) seen.set(label.full, label);
    }
    return [...seen.values()];
  }, [visibleSnapshots]);
  // The range panel's overview: total CPU over the whole history.
  const panorama = useMemo(() => toChartPoints(snapshots, 'all'), [snapshots]);
  const selectedFunction = selection.length === 0 ? 'all' : selection.length === 1 ? selection[0] : null;
  // With all functions selected: the total as one line, or stacked by function.
  const [byFunction, setByFunction] = useState(false);
  const stacked = selectedFunction === 'all' && byFunction;
  // Functions the reader left out of the total. Only the total chart uses this; cards, alerts and
  // tables keep every function. Kept while the page is open; loading a source starts again.
  const [leftOut, setLeftOut] = useState<string[]>([]);

  const allFunctions = useMemo(
    () => Array.from(new Set(snapshots.flatMap(s => s.functions.map(f => f.name)))),
    [snapshots]
  );
  const excluded = useMemo(() => {
    const names = new Set(leftOut.filter(name => allFunctions.includes(name)));
    // One function always stays in the total.
    return names.size >= allFunctions.length ? new Set<string>() : names;
  }, [leftOut, allFunctions]);
  // The time axis leaves out snapshots without a valid time and puts the rest in time order. The
  // by-function (stacked) view is bars per commit and stays on commits. With no valid time at all,
  // the charts stay on commits and say so.
  const timed = useMemo(() => sortByTime(visibleSnapshots), [visibleSnapshots]);
  const timeActive = timeAxis && !stacked && timed.snapshots.length > 0;
  const chartSnapshots = timeActive ? timed.snapshots : visibleSnapshots;
  const chartTimes = timeActive ? timed.times : undefined;
  const chartData = useMemo(
    () => (selectedFunction !== null ? toChartPoints(chartSnapshots, selectedFunction, selectedFunction === 'all' ? excluded : undefined) : []),
    [chartSnapshots, selectedFunction, excluded]
  );
  // The tooltip's changes for each chart row (#125), taken over the whole history as the tables do,
  // so the first point of a section still has its previous measurement.
  const snapshotIndex = useMemo(() => new Map(snapshots.map((snapshot, i) => [snapshot, i])), [snapshots]);
  const tooltipChanges = useMemo((): (TooltipChanges | undefined)[] | undefined => {
    if (selectedFunction === null) return undefined;
    const all = seriesChanges(snapshots, selectedFunction, selectedFunction === 'all' ? excluded : undefined);
    return chartSnapshots.map(snapshot => {
      const point = all[snapshotIndex.get(snapshot) ?? -1];
      return point && { commit: point.commit, generatedAt: point.generatedAt, series: point.metrics };
    });
  }, [snapshots, snapshotIndex, chartSnapshots, selectedFunction, excluded]);
  // The same for compared functions: one entry per metric, keyed by each function's series key.
  const comparedChanges = useMemo(() => {
    if (selectedFunction !== null) return undefined;
    const byName = selection.map(name => ({ key: functionKey(name), changes: seriesChanges(snapshots, name) }));
    return Object.fromEntries(METRIC_KEYS.map(metric => [metric, chartSnapshots.map((snapshot): TooltipChanges | undefined => {
      const i = snapshotIndex.get(snapshot);
      if (i === undefined) return undefined;
      return { commit: snapshot.commit_sha, generatedAt: snapshot.generated_at, series: Object.fromEntries(byName.map(f => [f.key, f.changes[i].metrics[metric]])) };
    })])) as Record<MetricKey, (TooltipChanges | undefined)[]>;
  }, [snapshots, snapshotIndex, chartSnapshots, selectedFunction, selection]);
  const toggleIncluded = (name: string) =>
    setLeftOut(current => (current.includes(name) ? current.filter(n => n !== name) : [...current, name]));
  const comparison = useMemo(() => {
    if (selectedFunction !== null) return [];
    const series = selection.map((name, i) => ({ key: functionKey(name), name, color: COMPARE_COLORS[i], dash: COMPARE_DASHES[i] }));
    return COMPARE_METRICS.map(m => {
      const keys = series.map(s => s.key);
      const data = withRegressionMarks(comparisonRows(chartSnapshots, selection, m.key), keys, thresholds.regressionLimitPct);
      if (!relative) return { ...m, series, data, bases: undefined };
      const shown = toRelativePoints(data, keys);
      return { ...m, series, data: shown.points, bases: shown.bases };
    });
  }, [chartSnapshots, selection, selectedFunction, relative, thresholds.regressionLimitPct]);
  // Rises are taken on absolute values, so the relative view carries them along unchanged.
  const markedData = useMemo(() => withRegressionMarks(chartData, METRIC_KEYS, thresholds.regressionLimitPct), [chartData, thresholds.regressionLimitPct]);
  // Memory appears only when some snapshot has a usable value (see usableMemory).
  const showMemory = useMemo(() => hasUsableMemory(snapshots), [snapshots]);
  const memoryChart = useMemo(() => {
    if (!showMemory) return null;
    if (selectedFunction === null) {
      const series = selection.map((name, i) => ({ key: functionKey(name), name, color: COMPARE_COLORS[i], dash: COMPARE_DASHES[i] }));
      const data = memoryRows(chartSnapshots, selection);
      if (!relative) return { series, data, bases: undefined };
      const shown = toRelativePoints(data, series.map(s => s.key));
      return { series, data: shown.points, bases: shown.bases };
    }
    const data = memoryRows(chartSnapshots, selectedFunction);
    if (!relative) return { series: MEMORY_SERIES, data, bases: undefined };
    const shown = toRelativePoints(data, [MEMORY_KEY]);
    return { series: MEMORY_SERIES, data: shown.points, bases: shown.bases };
  }, [showMemory, chartSnapshots, selection, selectedFunction, relative]);
  // One function's share of the network cap against the cap warning line (#69). Shares are not
  // summed: with all functions or several functions selected the chart is explained, not plotted.
  const capChart = useMemo(() => {
    if (selectedFunction === null || selectedFunction === 'all') return null;
    const rows = functionHistory(chartSnapshots, selectedFunction);
    return {
      series: [{ key: 'pct_of_network_cap', name: t('metric.pct_of_network_cap'), color: 'var(--accent)' }] as MetricSeries[],
      data: rows.map(row => ({ commit: row.commit, pct_of_network_cap: row.pctOfNetworkCap })),
    };
  }, [selectedFunction, chartSnapshots, t]);
  const relativeData = useMemo(() => (relative ? toRelativePoints(markedData, METRIC_KEYS) : null), [relative, markedData]);
  const shownData = relativeData ? relativeData.points : markedData;
  const bases = relativeData?.bases;
  // How the tables write a change (kept in this browser), and what they measure it against.
  const [changeMode, setChangeModeState] = useState<ChangeMode>(() => loadChangeMode());
  const setChangeMode = (mode: ChangeMode) => {
    setChangeModeState(mode);
    saveChangeMode(mode);
  };
  const [changeBase, setChangeBase] = useState<ChangeBase>({ kind: 'previous' });
  const baseCommits = useMemo(() => snapshots.map(s => s.commit_sha.substring(0, 7)).reverse(), [snapshots]);
  const summaries = useMemo(() => functionSummaries(snapshots, changeBase), [snapshots, changeBase]);
  const functionNames = useMemo(() => summaries.map(s => s.name), [summaries]);
  // One history table per selected function: the charts' numbers as text.
  const selectedHistories = useMemo(
    () => selection.map(name => ({ name, rows: functionHistory(snapshots, name, changeBase) })),
    [snapshots, selection, changeBase]
  );
  // Written above a copied table: where the numbers come from.
  // Each shown snapshot's network as the page writes it (#113): a placeholder "testnet" in an old
  // snapshot is "not recorded", and a long passphrase is shortened with its full text kept.
  const snapshotNetworks = useMemo(() => snapshots.map(networkLabel), [snapshots]);
  const latestNetwork = snapshotNetworks[snapshotNetworks.length - 1];
  // Where the network changes in the whole history, named in a note.
  const historyNetworkChanges = useMemo(() => networkChanges(history.snapshots), [history.snapshots]);
  const exportContext = useMemo<ExportContext>(() => {
    const latest = snapshots[snapshots.length - 1];
    const network = latestNetwork.kind === 'not-recorded' ? '' : networkExportText(latestNetwork);
    return { source: sourceKey, commit: latest.commit_sha.substring(0, 7), generatedAt: latest.generated_at, network };
  }, [snapshots, sourceKey, latestNetwork]);
  const trends = useMemo(() => findTrends(snapshots, thresholds), [snapshots, thresholds]);
  const capRuleUsable = useMemo(() => capRuleApplies(snapshots), [snapshots]);
  const regression = useMemo(() => detectRegressions(snapshots, thresholds.regressionLimitPct), [snapshots, thresholds.regressionLimitPct]);
  const offenders = useMemo(() => regressionOffenders(snapshots, thresholds.regressionLimitPct), [snapshots, thresholds.regressionLimitPct]);
  const falls = useMemo(() => latestFalls(snapshots), [snapshots]);
  const slowFalls = useMemo(() => steadyFalls(snapshots), [snapshots]);
  const repo = useMemo(() => githubRepoFromUrl(source), [source]);
  // Release tags (#137): nothing is requested from GitHub until the reader presses the button.
  const [releaseStatus, setReleaseStatus] = useState<'idle' | 'loading' | 'ready' | 'failed'>('idle');
  const [releaseTags, setReleaseTags] = useState<GithubTag[]>([]);
  const [releaseError, setReleaseError] = useState('');
  const loadReleases = () => {
    if (!repo || releaseStatus === 'loading') return;
    setReleaseStatus('loading');
    setReleaseError('');
    fetchGithubTags(repo.owner, repo.repo).then(
      tags => { setReleaseTags(tags); setReleaseStatus('ready'); },
      (error: unknown) => {
        setReleaseStatus('failed');
        setReleaseError(error instanceof Error ? error.message : String(error));
      },
    );
  };
  const releaseLines = useMemo(() => {
    const grouped = new Map<string, { commit: string; names: string[] }>();
    for (const snapshot of snapshots) {
      const sha = snapshot.commit_sha.toLowerCase();
      if (sha === '') continue;
      const commit = snapshot.commit_sha.substring(0, 7);
      for (const tag of releaseTags) {
        const tagCommit = tag.commit.toLowerCase();
        if (!tagCommit.startsWith(sha) && !sha.startsWith(tagCommit)) continue;
        const existing = grouped.get(commit);
        if (existing) existing.names.push(tag.name);
        else grouped.set(commit, { commit, names: [tag.name] });
      }
    }
    return [...grouped.values()];
  }, [releaseTags, snapshots]);

  // The CSV holds the absolute values of the charted snapshots for the current selection:
  // one column per metric, or per function and metric when functions are compared.
  const csvColumns = useMemo<CsvColumn[]>(() => {
    if (selectedFunction !== null) return CSV_METRIC_COLUMNS;
    return COMPARE_METRICS.flatMap(m =>
      selection.map(name => ({
        key: `${functionKey(name)}::${m.key}`,
        header: `${name} ${m.key} (${CSV_METRIC_UNITS[m.key]})`,
      })));
  }, [selectedFunction, selection]);
  const csvPoints = useMemo<SeriesRow[]>(() => {
    if (selectedFunction !== null) return chartData;
    return visibleSnapshots.map(snapshot => {
      const row: SeriesRow = { commit: snapshot.commit_sha.substring(0, 7) };
      for (const name of selection) {
        for (const m of COMPARE_METRICS) {
          row[`${functionKey(name)}::${m.key}`] = metricValue(snapshot, name, m.key);
        }
      }
      return row;
    });
  }, [selectedFunction, chartData, visibleSnapshots, selection]);
  const downloadCsv = () => {
    const csvSelection = selectedFunction === 'all' ? [] : selectedFunction === null ? selection : [selectedFunction];
    const csvSnapshots = selectedFunction !== null ? chartSnapshots : visibleSnapshots;
    const csv = buildChartCsv(csvPoints, csvColumns, csvSnapshots.map(snapshot => networkExportText(networkLabel(snapshot))));
    triggerDownload(chartCsvFilename(source, csvSelection), new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  };
  // The largest rise, written as the tables write a change.
  const regressionDetail = useMemo(() => {
    const worst = largestRegression(snapshots, thresholds.regressionLimitPct);
    if (!worst) return undefined;
    const text = formatChange(worst.metric, { delta: worst.after - worst.before, pct: worst.pct, base: worst.before }, 'both');
    return `Largest rise: ${worst.name}, ${METRIC_LABELS[worst.metric]} ${text}`;
  }, [snapshots, thresholds.regressionLimitPct]);

  // Snapshot indexes into the whole history: the commit under the pointer on any chart, and the
  // one chosen for comparison, which stays marked and opens its details until it is released.
  // Each is kept with its history, so a newly loaded history starts with neither.
  const [hovered, setHovered] = useState<{ history: SnapshotHistory; index: number } | null>(null);
  const [pinned, setPinned] = useState<{ history: SnapshotHistory; index: number } | null>(null);
  const hoveredIndex = hovered?.history === history ? hovered.index : null;
  const pinnedIndex = pinned?.history === history ? pinned.index : null;
  const returnFocus = useRef<HTMLElement | null>(null);
  const chartsRef = useRef<HTMLDivElement>(null);

  // Stable while the history and range stay the same, so the charts' props do not change as the pointer moves.
  const openSnapshot = useCallback((index: number) => {
    setPinned(current => {
      if (current?.history !== history && document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
        returnFocus.current = document.activeElement;
      }
      return { history, index };
    });
  }, [history]);
  const closeSnapshot = useCallback(() => {
    setPinned(null);
    const opener = returnFocus.current;
    returnFocus.current = null;
    if (opener?.isConnected) opener.focus();
    else chartsRef.current?.focus();
  }, []);
  // A jump entry opens that function's history at its commit: select the function, pin the
  // commit, then scroll the history table into view once it has rendered.
  const openJump = useCallback((name: string, commit: string) => {
    onSelectionChange([name]);
    const index = snapshots.findIndex(s => s.commit_sha.substring(0, 7) === commit);
    if (index >= 0) openSnapshot(index);
    window.setTimeout(() => {
      document.getElementById(`function-history-${name}`)?.scrollIntoView({ block: 'start' });
    }, 0);
  }, [onSelectionChange, snapshots, openSnapshot]);
  // Charts count from the first visible snapshot.
  const start = visibleRange.startIndex;
  // On the time axis the chart rows are the shown snapshots in time order, without those that have
  // no time; chartIndexes gives each row's position among the shown snapshots.
  const chartIndexes = timeActive ? timed.indexes : null;
  const hoverChart = useCallback(
    (row: number | null) => {
      const index = row === null || chartIndexes === null ? row : chartIndexes[row] ?? null;
      setHovered(index === null ? null : { history, index: start + index });
    },
    [history, start, chartIndexes]
  );
  const pinChart = useCallback(
    (row: number) => {
      const index = chartIndexes === null ? row : chartIndexes[row];
      if (index !== undefined) openSnapshot(start + index);
    },
    [openSnapshot, start, chartIndexes]
  );
  const shownPinned = pinnedIndex !== null && pinnedIndex >= start && pinnedIndex <= visibleRange.endIndex ? pinnedIndex - start : null;
  const pinnedRow = shownPinned === null || chartIndexes === null ? shownPinned : chartIndexes.indexOf(shownPinned);
  const chartPinned = pinnedRow === null || pinnedRow < 0 ? null : pinnedRow;
  const pinnedDetail = useMemo(
    () => (pinnedIndex !== null ? snapshotDetail(snapshots, pinnedIndex) : null),
    [snapshots, pinnedIndex]
  );
  // Compared functions are listed in the details panel; one function or the total is read out here.
  const pinnedPoint = pinnedIndex !== null && selectedFunction !== null
    ? toChartPoints([snapshots[pinnedIndex]], selectedFunction)[0]
    : null;
  // Built with the current language so chart legends and tooltips follow it.
  const cpuSeries = useMemo<MetricSeries[]>(() => [{ key: 'cpu_instructions', name: t('metric.cpu_instructions'), color: 'var(--accent)' }], [t]);
  const bytesSeries = useMemo<MetricSeries[]>(() => [
    { key: 'read_bytes', name: t('metric.read_bytes'), color: 'var(--accent)' },
    { key: 'write_bytes', name: t('metric.write_bytes'), color: 'var(--alert)', dash: '6 4' },
  ], [t]);
  const entriesSeries = useMemo<MetricSeries[]>(() => [
    { key: 'read_entries', name: t('metric.read_entries'), color: 'var(--accent)' },
    { key: 'write_entries', name: t('metric.write_entries'), color: 'var(--alert)', dash: '6 4' },
  ], [t]);

  // Where focus goes once the view has changed (#56). Opening a function's history from a table
  // row, an alert or a card moves it to that history's heading; its "All functions" button returns
  // it to the control that opened the history or, when that control is gone (a table row is
  // redrawn), to the function's row, or else the Functions heading. Choosing functions in the
  // picker leaves focus in the picker.
  const pendingFocus = useRef<(() => void) | null>(null);
  const historyOpener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const focus = pendingFocus.current;
    pendingFocus.current = null;
    focus?.();
  }, [selection]);
  const onSelect = useCallback((name: string) => {
    if (name !== 'all') {
      const active = document.activeElement;
      historyOpener.current = active instanceof HTMLElement && active !== document.body ? active : null;
      pendingFocus.current = () => document.getElementById(historyHeadingId(name))?.focus();
    }
    onSelectionChange(name === 'all' ? [] : [name]);
  }, [onSelectionChange]);
  const showAllFunctions = useCallback(() => onSelectionChange([]), [onSelectionChange]);
  const backToAllFunctions = useCallback((name: string) => {
    const opener = historyOpener.current;
    historyOpener.current = null;
    pendingFocus.current = () => {
      const row = [...document.querySelectorAll<HTMLElement>('[data-open-history]')].find(el => el.dataset.openHistory === name);
      const target = opener?.isConnected ? opener : row ?? document.getElementById(FUNCTIONS_HEADING_ID);
      target?.focus();
    };
    onSelectionChange([]);
  }, [onSelectionChange]);
  const toggleCompared = (name: string) =>
    onSelectionChange(selection.includes(name) ? selection.filter(n => n !== name) : [...selection, name].slice(0, MAX_COMPARED));
  const tableResetKey = useMemo(() => ({ history, selection }), [history, selection]);
  // The reader's own notes on commits, for this source.
  const { notes, saved: notesSaved, setNote, merge: importNotes } = useNotes(sourceKey);
  const noteCommits = useMemo(
    () => snapshots.map(s => ({ commit: shortCommit(s.commit_sha), generatedAt: s.generated_at })).reverse(),
    [snapshots]
  );

  // Compact or exact numbers, bytes or KiB: kept in this browser.
  const [numberSettings, setNumberSettings] = useState<NumberSettings>(() => loadNumberSettings());
  const changeNumberSettings = useCallback((change: Partial<NumberSettings>) => {
    setNumberSettings(current => {
      const next = { ...current, ...change };
      saveNumberSettings(next);
      return next;
    });
  }, []);

  // Stable, so the memoized charts do not re-render for unrelated state (D15).
  const changeAxisMode = useCallback((chartId: string, mode: AxisMode) => onAxisModesChange([chartId], mode), [onAxisModesChange]);
  // A range of the history fits its values unless the reader chose otherwise.
  const shownModes = (selectedFunction === null ? COMPARE_CHART_IDS : TOTAL_CHART_IDS)
    .map(id => axisModes[id] ?? (zoomed ? 'fit' : DEFAULT_AXIS_MODE));
  const sharedAxisMode = shownModes.every(mode => mode === shownModes[0]) ? shownModes[0] : null;

  const invented = source ? notMeasured(history) : 'sample';
  const order = historyOrderInfo(history);

  return (
    <NumberSettingsContext.Provider value={{ ...numberSettings, locale: language }}>
    <div className="animate-in fade-in slide-in-from-bottom-4 duration-700 ease-out fill-mode-both" onCopy={copyExactNumbers}>
      <PrintSummary source={source} latestSnapshot={snapshots[snapshots.length - 1]} />

      {invented && (
        <div role="note" aria-label={invented === 'sample' ? t('dashboard.sampleData') : t('dashboard.generatedData')} className="glass-panel p-6 mb-8 border border-alert bg-alert/5 flex items-start gap-4">
          <FlaskConical className="w-6 h-6 text-alert shrink-0" />
          <div>
            <h2 className="text-sm font-bold text-alert tracking-widest uppercase mb-1">{invented === 'sample' ? t('dashboard.sampleData') : t('dashboard.generatedData')}</h2>
            <p className="text-xs text-accent/80 leading-relaxed">
              {invented === 'sample' ? t('dashboard.sampleNote') : t('dashboard.generatedNote')}
            </p>
            {invented === 'sample' && <ExampleChoices onLoad={onLoadSource} />}
            {invented === 'sample' && (
              <button type="button" onClick={onShowSetup} className="glass-button mt-2 px-3 py-1 text-xs uppercase">
                {t('setup.open')}
              </button>
            )}
          </div>
        </div>
      )}

      {example && <ExamplePanel example={example} latestSnapshot={history.snapshots[history.snapshots.length - 1]} onBack={() => onLoadSource('')} />}

      {snapshots.length === 1 && <SingleSnapshotGuide snapshot={snapshots[0]} />}

      {source && (
        <p role="status" aria-label="Loaded data source" className="text-[10px] text-accent/60 uppercase mb-4 break-all">
          Loaded from <span className="normal-case">{safeSource(source)}</span>
        </p>
      )}

      {fetchInfo && (
        <p role="status" aria-label={t('dashboard.fetchTime')} className="text-[10px] text-accent/60 uppercase mb-4 flex items-center gap-2">
          <Clock className="w-3 h-3 shrink-0" />
          <span>
            {t('dashboard.fetchedAt')} <Time value={fetchInfo.fetchedAt} />.
            {fetchInfo.freshUntil > fetchInfo.fetchedAt && (
              <> {t('dashboard.refreshingBefore')} <Time value={fetchInfo.freshUntil} /> {t('dashboard.reuseCopy')}</>
            )}
          </span>
        </p>
      )}

      {historyNetworkChanges.length > 0 && (
        <div role="note" aria-label="Network changes" className="glass-panel p-4 mb-8 border border-alert/40">
          <h2 className="text-sm font-bold text-alert uppercase tracking-widest mb-1">The network changes in this history</h2>
          <p className="text-xs text-accent/80 leading-relaxed">
            {networkChangeText(historyNetworkChanges)}. Costs measured on different networks are not comparable; the function history marks each change.
          </p>
        </div>
      )}

      {order && (order.reordered || order.repeated.length > 0) && (
        <div role="note" aria-label="Snapshot order" className="glass-panel p-4 mb-8 border border-s4/40 bg-s4/5">
          <h2 className="text-sm font-bold text-s4 uppercase tracking-widest mb-1">Snapshot order</h2>
          {order.reordered && (
            <p className="text-xs text-accent/80 leading-relaxed">
              The snapshots in this file were not in time order. They are shown oldest to newest by generated_at.
            </p>
          )}
          {order.repeated.length > 0 && (
            <ul className="mt-2 space-y-1 text-xs text-accent/80 leading-relaxed">
              {order.repeated.map(item => (
                <li key={item.commit}>
                  Commit {shortCommit(item.commit)} appears {item.dropped.length + 1} times. The {order.allTimes ? 'newest copy' : 'last copy in the file'} counts;{' '}
                  {item.dropped.length} earlier {item.dropped.length === 1 ? 'copy is' : 'copies are'} left out of the charts, alerts and tables.
                  {item.different && ' The copies have different numbers.'}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <DataDetails source={source} history={history} />
      <NumberControls settings={numberSettings} onChange={changeNumberSettings} />

      <TelemetryGuide />

      <StatusCards
        latestSnapshot={snapshots[snapshots.length - 1]}
        regression={regression}
        offenders={offenders}
        falls={falls}
        onSelect={onSelect}
        functionCount={allFunctions.length}
        regressionDetail={regressionDetail}
        regressionLimitPct={thresholds.regressionLimitPct}
      />

      <TrendAlerts key={sourceKey} trends={trends} capRuleApplies={capRuleUsable} snapshotCount={snapshots.length} onSelect={onSelect} sourceKey={sourceKey} thresholds={thresholds} network={latestNetwork} falls={slowFalls} />

      <LimitRanking summaries={summaries} onSelect={onSelect} />

      <TopMovers snapshots={snapshots} onSelect={onSelect} />

      <FunctionChanges snapshots={snapshots} onSelect={onSelect} />

      <JumpLog snapshots={snapshots} limitPct={thresholds.regressionLimitPct} onOpen={openJump} />

      <BestFalls snapshots={snapshots} onOpen={openJump} />

      <CommitNotes commits={noteCommits} notes={notes} saved={notesSaved} onSetNote={setNote} onImport={importNotes} />
      {snapshots.length > 1 && <ReleaseSummary snapshots={snapshots} sourceKey={sourceKey} />}

      {/* Charts Section */}
      <div className="glass-panel overflow-hidden">
        <div className="p-6 border-b border-accent/20 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 bg-accent/5">
          <div>
            <h2 className="text-lg font-bold text-accent flex items-center gap-2 uppercase tracking-widest">
              <Zap className="w-5 h-5" />
              {t('dashboard.resourceUse')}
            </h2>
            <p className="text-accent/60 text-xs mt-2 uppercase">
              {selectedFunction === 'all'
                ? `${t('dashboard.allFunctions')}${excluded.size > 0 && !stacked ? ` ${t('dashboard.included', { shown: allFunctions.length - excluded.size, total: allFunctions.length })}` : ''}`
                : selectedFunction === null
                  ? <>{t('dashboard.comparing')} <span className="normal-case">{selection.join(', ')}</span></>
                  : <>{t('dashboard.function')} <span className="normal-case">{selectedFunction}</span></>}
            </p>
            <p className="text-accent/60 text-xs mt-2 uppercase flex flex-wrap items-center gap-2">
              <span>{t('tables.network')}</span>
              {shownNetworks.map(label => <NetworkBadge key={label.full} label={label} />)}
            </p>
            {droppedSelection.length > 0 && (
              <p role="status" className="text-alert text-xs mt-2 uppercase">
                {droppedSelection.length === 1
                  ? t('dashboard.droppedOne', { name: droppedSelection[0], network: activeNetwork, result: selection.length === 0 ? t('dashboard.showingAll') : t('dashboard.leftOut') })
                  : t('dashboard.droppedMany', { names: droppedSelection.map(n => `"${n}"`).join(', '), network: activeNetwork, result: selection.length === 0 ? t('dashboard.showingAll') : t('dashboard.leftOut') })}
              </p>
            )}
            <a href={CHART_GUIDE_URL} target="_blank" rel="noopener noreferrer" className="inline-block mt-2 text-xs text-accent underline hover:text-ink">
              {t('dashboard.howToRead')}
            </a>
          </div>

          <div className="flex flex-wrap items-center gap-3">
          {networkGroups.length > 1 && (
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-3">
                <label htmlFor="network-select" className="text-xs text-accent font-bold uppercase tracking-widest">{t('dashboard.network')}</label>
                <div className="relative w-full sm:w-72">
                  <select
                    id="network-select"
                    value={activeNetwork}
                    onChange={(e) => onSelectNetwork(e.target.value)}
                    className="glass-input text-accent text-xs block w-full p-2 pr-10 outline-none appearance-none cursor-pointer uppercase font-mono"
                  >
                    {networkGroups.map(g => {
                      const formatted = formatTime(g.lastGeneratedAt, timeSettings, now);
                      const lastTime = formatted.iso ? formatted.text : t('common.unknown');
                      const snapWord = g.count === 1 ? t('dashboard.snapshotOne') : t('dashboard.snapshotOther');
                      return (
                        <option key={g.network} value={g.network} className="bg-surface">
                          {t('dashboard.networkOption', { network: g.network, count: g.count, snapWord, last: lastTime })}
                        </option>
                      );
                    })}
                  </select>
                  <ChevronDown className="w-4 h-4 text-accent absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>
              {omittedCount > 0 && (
                <p className="text-[10px] text-accent/60 uppercase">
                  {omittedCount === 1 ? t('dashboard.hiddenOne', { count: omittedCount }) : t('dashboard.hiddenMany', { count: omittedCount })}
                </p>
              )}
            </div>
          )}
          <button
            type="button"
            onClick={downloadCsv}
            className="glass-button px-3 py-2 text-xs whitespace-nowrap focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            aria-label="Download CSV of the charted data"
          >
            Download CSV
          </button>
          <button
            type="button"
            onClick={() => openSnapshot(snapshots.length - 1)}
            className="glass-button px-3 py-2 flex items-center gap-2 text-xs whitespace-nowrap"
          >
            <ScanSearch className="w-4 h-4" /> {t('dashboard.snapshotDetails')}
          </button>
          <FunctionPicker
            summaries={summaries}
            selection={selection}
            maxCompared={MAX_COMPARED}
            onToggle={toggleCompared}
            onSelectAll={showAllFunctions}
          />
          </div>
        </div>

        {allFunctions.length > 1 && (
          <fieldset className="px-6 py-4 border-b border-accent/20 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
            <legend className="sr-only">{t('dashboard.compareFunctions')}</legend>
            <span aria-hidden="true" className="text-accent font-bold uppercase tracking-widest">{t('dashboard.compareUpTo', { count: MAX_COMPARED })}</span>
            {allFunctions.map(name => (
              <label key={name} className="flex items-center gap-2 text-accent/80 cursor-pointer">
                <input
                  type="checkbox"
                  className="accent-accent"
                  checked={selection.includes(name)}
                  disabled={!selection.includes(name) && selection.length >= MAX_COMPARED}
                  onChange={() => toggleCompared(name)}
                />
                {name}
              </label>
            ))}
          </fieldset>
        )}

        {selectedFunction === 'all' && (
          <div className="px-6 py-4 border-b border-accent/20 flex flex-wrap items-center gap-3 text-xs">
            <span data-print="hide" className="text-accent font-bold uppercase tracking-widest">{t('dashboard.view')}</span>
            <button type="button" aria-pressed={!byFunction} onClick={() => setByFunction(false)} className={`glass-button px-3 py-1 ${byFunction ? 'opacity-60' : ''}`}>{t('dashboard.total')}</button>
            <button type="button" aria-pressed={byFunction} onClick={() => setByFunction(true)} className={`glass-button px-3 py-1 ${byFunction ? '' : 'opacity-60'}`}>{t('dashboard.byFunction')}</button>
            {byFunction && (
              <p role="note" aria-label={t('dashboard.stackedLabel')} className="w-full text-[10px] text-accent/60 uppercase">
                {t('dashboard.stackedNote')}
              </p>
            )}
          </div>
        )}

        {selectedFunction === 'all' && !byFunction && allFunctions.length > 1 && (
          <details className="px-6 py-4 border-b border-accent/20 text-xs">
            <summary className="cursor-pointer text-accent font-bold uppercase tracking-widest">
              {t('dashboard.functionsInTotal', { shown: allFunctions.length - excluded.size, total: allFunctions.length })}
            </summary>
            <p className="mt-2 text-[10px] text-accent/60 uppercase">
              {t('dashboard.functionsInTotalNote')}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2" role="group" aria-label="Functions in the total">
              {allFunctions.map(name => (
                <label key={name} className="flex items-center gap-2 text-accent/80 cursor-pointer">
                  <input
                    type="checkbox"
                    className="accent-accent"
                    aria-label={t('dashboard.include', { name })}
                    checked={!excluded.has(name)}
                    disabled={!excluded.has(name) && allFunctions.length - excluded.size <= 1}
                    onChange={() => toggleIncluded(name)}
                  />
                  {name}
                </label>
              ))}
              {excluded.size > 0 && (
                <button type="button" onClick={() => setLeftOut([])} className="glass-button px-3 py-1 text-xs uppercase">{t('dashboard.includeAll')}</button>
              )}
            </div>
          </details>
        )}

        {stacked ? (
          <p className="px-6 pt-6 text-[10px] text-accent/60 uppercase">
            {t('dashboard.byFunctionOnly')}{timeAxis ? t('dashboard.andAlwaysByCommit') : ''}.
          </p>
        ) : (
          <>
            <div data-print="hide" className="px-6 pt-6 flex flex-wrap items-center gap-3" role="group" aria-label={t('dashboard.chartValues')}>
              <span className="text-xs text-accent font-bold uppercase tracking-widest">{t('dashboard.values')}</span>
              {[{ value: false, label: t('dashboard.absolute') }, { value: true, label: t('dashboard.pctChange') }].map(option => (
                <button
                  key={String(option.value)}
                  type="button"
                  aria-pressed={relative === option.value}
                  onClick={() => onRelativeChange(option.value)}
                  className={`glass-button px-3 py-2 text-xs uppercase ${relative === option.value ? 'bg-accent/20 underline' : 'opacity-70'}`}
                >
                  {option.label}
                </button>
              ))}
              <button
                type="button"
                aria-pressed={markers}
                onClick={() => onMarkersChange(!markers)}
                className={`glass-button px-3 py-2 text-xs uppercase ${markers ? 'bg-accent/20 underline' : 'opacity-70'}`}
              >
                {t('dashboard.regressionMarkers')}
              </button>
              {repo && (
                <button
                  type="button"
                  onClick={loadReleases}
                  disabled={releaseStatus === 'loading'}
                  className="glass-button px-3 py-2 text-xs uppercase disabled:opacity-60"
                >
                  {releaseStatus === 'loading' ? 'Loading tags...' : releaseStatus === 'ready' ? 'Reload release tags' : 'Load release tags'}
                </button>
              )}
              {!relative && (
                <div className="ml-auto flex flex-wrap items-center justify-end gap-3">
                  <span className="text-xs text-accent font-bold uppercase tracking-widest">{t('dashboard.verticalAxisAll')}</span>
                  <AxisModeSwitch label={t('dashboard.verticalAxisAria')} value={sharedAxisMode} onChange={mode => onAxisModesChange(ALL_CHART_IDS, mode)} />
                </div>
              )}
            </div>
            <div className="px-6 pt-4 flex items-center gap-3" role="group" aria-label={t('dashboard.horizontalAxis')}>
              <span className="text-xs text-accent font-bold uppercase tracking-widest">{t('dashboard.axis')}</span>
              {[{ value: false, label: t('dashboard.commits') }, { value: true, label: t('dashboard.time') }].map(option => (
                <button
                  key={option.label}
                  type="button"
                  aria-pressed={timeAxis === option.value}
                  onClick={() => onTimeAxisChange(option.value)}
                  className={`glass-button px-3 py-2 text-xs uppercase ${timeAxis === option.value ? 'bg-accent/20 underline' : 'opacity-70'}`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            {releaseStatus === 'failed' && (
              <p role="alert" className="px-6 pt-2 text-[10px] text-alert uppercase">
                {releaseError} The charts are unchanged.
              </p>
            )}
            {releaseLines.length > 0 && (
              <p role="status" aria-label="Release markers" className="px-6 pt-2 text-[10px] text-s4 uppercase break-words">
                Release tags on these charts: {releaseLines.map(r => `${r.names.join(', ')} (${r.commit})`).join('; ')}.
              </p>
            )}
            {timeAxis && timed.skipped > 0 && (
              <p role="note" aria-label="Snapshots left out" className="px-6 pt-2 text-[10px] text-alert uppercase">
                {timed.snapshots.length === 0
                  ? visibleSnapshots.length === 1
                    ? t('dashboard.noValidTimeOne')
                    : t('dashboard.noValidTimeMany', { count: visibleSnapshots.length })
                  : timed.skipped === 1
                    ? t('dashboard.skippedOne', { skipped: timed.skipped, count: visibleSnapshots.length })
                    : t('dashboard.skippedMany', { skipped: timed.skipped, count: visibleSnapshots.length })}
              </p>
            )}
            {relative && (
              <p className="px-6 pt-2 text-[10px] text-accent/60 uppercase">
                {t('dashboard.relativeNote')}
              </p>
            )}
          </>
        )}

        {snapshots.length > 1 && <HistoryRange data={panorama} range={visibleRange} onChange={onRangeChange} />}

        <DownloadHistory history={history} source={source} selection={{ functions: selection, ...visibleRange }} />

        <div ref={chartsRef} tabIndex={-1} role="group" aria-label={t('dashboard.chartsAria')} className="outline-none">
        <p className="px-6 pt-4 text-[10px] text-accent/50 uppercase">
          {t('dashboard.pointAt')}
        </p>
        {!stacked && chartSnapshots.length > DENSE_POINTS && (
          <p role="note" aria-label={t('dashboard.denseAria')} className="px-6 pt-1 text-[10px] text-accent/50 uppercase">
            {t('dashboard.denseNote', { count: chartSnapshots.length, limit: DENSE_POINTS })}
          </p>
        )}
        {selectedFunction === null ? (
          comparison.map(c => (
            <ErrorBoundary key={c.key} level="section" sectionName={`${c.title.includes('.') ? t(c.title) : c.title} chart`} resetKey={history}>
              <MetricChart title={c.title.includes('.') ? t(c.title) : c.title} unit={t(c.unit)} data={c.data} series={c.series} bases={c.bases} fitAxis={zoomed} pinnedIndex={chartPinned} onHover={hoverChart} onPin={pinChart} chartId={c.key} mode={axisModes[c.key]} onModeChange={changeAxisMode} markers={markers} regressionLimitPct={thresholds.regressionLimitPct} times={chartTimes} commitNotes={notes} releases={releaseLines} changes={comparedChanges?.[c.key]} />
            </ErrorBoundary>
          ))
        ) : stacked ? (
          COMPARE_METRICS.map(m => (
            <ErrorBoundary key={m.key} level="section" sectionName={`${m.title.includes('.') ? t(m.title) : m.title} chart`} resetKey={history}>
              <StackedChart title={m.title.includes('.') ? t(m.title) : m.title} unit={t(m.unit)} metric={m.key} snapshots={visibleSnapshots} pinnedIndex={chartPinned} onHover={hoverChart} onPin={pinChart} releases={releaseLines} />
            </ErrorBoundary>
          ))
        ) : (
          <>
            <ErrorBoundary level="section" sectionName={t('dashboard.cpuChart')} resetKey={history}>
            <MetricChart
              title={t('metric.cpu_instructions')}
              unit={t('unit.instructions')}
              data={shownData}
              series={cpuSeries}
              bases={bases}
              fitAxis={zoomed}
              commitNotes={notes}
              times={chartTimes}
              markers={markers}
              sum={selectedFunction === 'all'}
              releases={releaseLines}
              changes={tooltipChanges}
              pinnedIndex={chartPinned}
              onHover={hoverChart}
              onPin={pinChart}
              chartId="cpu_instructions"
              mode={axisModes.cpu_instructions}
              onModeChange={changeAxisMode}
              regressionLimitPct={thresholds.regressionLimitPct}
            />
            </ErrorBoundary>
            <ErrorBoundary level="section" sectionName={t('dashboard.ledgerBytesChart')} resetKey={history}>
            <MetricChart
              title={t('dashboard.ledgerBytes')}
              unit={t('unit.bytes')}
              data={shownData}
              series={bytesSeries}
              bases={bases}
              fitAxis={zoomed}
              commitNotes={notes}
              times={chartTimes}
              markers={markers}
              sum={selectedFunction === 'all'}
              releases={releaseLines}
              changes={tooltipChanges}
              pinnedIndex={chartPinned}
              onHover={hoverChart}
              onPin={pinChart}
              chartId="bytes"
              mode={axisModes.bytes}
              onModeChange={changeAxisMode}
              regressionLimitPct={thresholds.regressionLimitPct}
            />
            </ErrorBoundary>
            <ErrorBoundary level="section" sectionName={t('dashboard.footprintEntriesChart')} resetKey={history}>
            <MetricChart
              title={t('dashboard.footprintEntries')}
              unit={t('unit.entries')}
              data={shownData}
              series={entriesSeries}
              bases={bases}
              fitAxis={zoomed}
              commitNotes={notes}
              times={chartTimes}
              markers={markers}
              sum={selectedFunction === 'all'}
              releases={releaseLines}
              changes={tooltipChanges}
              pinnedIndex={chartPinned}
              onHover={hoverChart}
              onPin={pinChart}
              chartId="entries"
              mode={axisModes.entries}
              onModeChange={changeAxisMode}
              regressionLimitPct={thresholds.regressionLimitPct}
            />
            </ErrorBoundary>
          </>
        )}
        {memoryChart && !stacked && (
          <ErrorBoundary level="section" sectionName={t('dashboard.memoryChart')} resetKey={history}>
            <p className="px-6 pt-6 text-[10px] text-accent/60" role="note" aria-label={t('dashboard.aboutMemory')}>{t('dashboard.memoryNote')}</p>
            <MetricChart
              title={t('dashboard.memoryTitle')}
              unit={t('unit.bytes')}
              data={memoryChart.data}
              series={memoryChart.series}
              bases={memoryChart.bases}
              fitAxis={zoomed}
              pinnedIndex={chartPinned}
              onHover={hoverChart}
              onPin={pinChart}
              chartId="memory"
              times={chartTimes}
              releases={releaseLines}
              mode={axisModes.memory}
              onModeChange={changeAxisMode}
            />
          </ErrorBoundary>
        )}
        {capChart ? (
          <ErrorBoundary level="section" sectionName={t('dashboard.capChart')} resetKey={history}>
            <p className="px-6 pt-6 text-[10px] text-accent/60" role="note" aria-label={t('dashboard.aboutCapShare')}>{t('dashboard.capNote')}</p>
            <MetricChart
              title={t('dashboard.capShare')}
              unit="%"
              percentUnit
              thresholdLine={{ value: CAP_WARNING_PCT, label: `cap warning ${CAP_WARNING_PCT}%` }}
              data={capChart.data}
              series={capChart.series}
              fitAxis={zoomed}
              pinnedIndex={chartPinned}
              onHover={hoverChart}
              onPin={pinChart}
              chartId="network_cap"
              times={chartTimes}
              mode={axisModes.network_cap}
              onModeChange={changeAxisMode}
              releases={releaseLines}
            />
          </ErrorBoundary>
        ) : (
          <p role="note" aria-label={t('dashboard.capShare')} className="px-6 py-4 text-[10px] text-accent/60 uppercase border-t border-accent/20">
            {t('dashboard.capAggregateNote')}
          </p>
        )}
        </div>
        <p role="status" aria-label={t('dashboard.selectedCommit')} className="sr-only">
          {pinnedPoint ? announcement(pinnedPoint, t, language) : pinnedDetail ? t('dashboard.commitSelected', { commit: pinnedDetail.commit.substring(0, 7) || t('common.notRecorded') }) : ''}
        </p>
        {pinnedDetail && pinnedIndex !== null && (
          <SnapshotDetails
            detail={pinnedDetail}
            index={pinnedIndex}
            count={snapshots.length}
            onMove={openSnapshot}
            onClose={closeSnapshot}
          />
        )}
        <ChangeControls mode={changeMode} onModeChange={setChangeMode} base={changeBase} onBaseChange={setChangeBase} commits={baseCommits} />
        <ErrorBoundary
          level="section"
          sectionName={selectedFunction === 'all' ? t('dashboard.functionsTable') : t('dashboard.functionHistoryTables')}
          resetKey={tableResetKey}
        >
          {selectedFunction === 'all' ? (
            <FunctionsTable summaries={summaries} onSelect={onSelect} sourceKey={sourceKey} repo={repo} context={exportContext} showMemory={showMemory} mode={changeMode} />
          ) : (
            selectedHistories.map(h => (
              <FunctionHistoryTable
                key={h.name}
                name={h.name}
                rows={h.rows}
                onBack={backToAllFunctions}
                highlightedIndex={pinnedIndex ?? hoveredIndex}
                pinnedIndex={pinnedIndex}
                onOpen={openSnapshot}
                context={exportContext}
                repo={repo}
                showMemory={showMemory}
                mode={changeMode}
                commitNotes={notes}
                networks={snapshotNetworks}
              />
            ))
          )}
        </ErrorBoundary>
        {selectedFunction === 'all' && snapshots.length > 1 && (
          <ErrorBoundary level="section" sectionName={t('dashboard.heatMap')} resetKey={history}>
            <HeatMap
              snapshots={snapshots}
              names={functionNames}
              startIndex={visibleRange.startIndex}
              endIndex={visibleRange.endIndex}
              onSelect={onSelect}
              regressionLimitPct={thresholds.regressionLimitPct}
            />
          </ErrorBoundary>
        )}
      </div>
    </div>
    </NumberSettingsContext.Provider>
  );
}

function Dashboard({ onSourceKind }: { onSourceKind: (kind: SourceKind) => void }) {
  const { t, language } = useI18n();
  // ?example=<id> or ?source=<owner/repo> opens a source directly; anything else starts with the sample data (#104).
  const [initialSource] = useState(() => exampleFromSearch(window.location.search)?.source ?? sourceFromSearch(window.location.search));
  const { source, state, refresh, load, cancel, progress } = useHistory(initialSource);
  const currentExample = exampleForSource(source);
  // The address names the example while it is shown, so it can be shared; other parameters stay.
  useEffect(() => {
    const search = searchWithExample(window.location.search, currentExample);
    if (search !== window.location.search) {
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${search}${window.location.hash}`);
    }
  }, [currentExample]);
  // The address that is really loaded, e.g. github://owner/repo/budgetgate-history/history.json
  // when the reader typed owner/repo (#99). An invalid source stays as typed until the error shows.
  const resolvedSource = useMemo(() => {
    try {
      return resolveDataSource(source);
    } catch {
      return source;
    }
  }, [source]);
  const kind = sourceKind(source);
  useEffect(() => onSourceKind(kind), [kind, onSourceKind]);
  // Kept here, so the selection survives loading another source.
  const [selection, setSelection] = useState<string[]>([]);
  // The section the charts show and the history it was chosen on. Any other history, from another
  // source or a refresh that brought new data, is shown whole.
  const [range, setRange] = useState<{ history: SnapshotHistory; section: IndexRange | null } | null>(null);
  // Kept across functions and sources.
  const [relative, setRelative] = useState(false);
  const [timeAxis, setTimeAxis] = useState(false);
  const [markers, setMarkers] = useState(true);
  // Alert limits, kept in this browser (#117).
  const [thresholds, setThresholds] = useState<Thresholds>(() => loadThresholds());
  const changeThresholds = useCallback((next: Thresholds) => {
    setThresholds(next);
    saveThresholds(next);
  }, []);
  // Local time or UTC, readable or sortable: kept in this browser.
  const [timeSettings, setTimeSettings] = useState<TimeSettings>(() => loadTimeSettings());
  // Built on the latest choice, so two quick clicks both count.
  const changeTimeSettings = useCallback((change: Partial<TimeSettings>) => {
    setTimeSettings(current => {
      const next = { ...current, ...change };
      saveTimeSettings(next);
      return next;
    });
  }, []);

  const [axisModes, setAxisModes] = useState<AxisModes>(loadAxisModes);
  const changeAxisModes = useCallback((chartIds: string[], mode: AxisMode) => {
    setAxisModes(current => {
      const next = { ...current, ...Object.fromEntries(chartIds.map(id => [id, mode])) };
      saveAxisModes(next);
      return next;
    });
  }, []);

  // Kept while reloading the same source; reset when opening another source.
  const [selectedNetwork, setSelectedNetwork] = useState<string | null>(null);

  const history = state.status === 'ready' ? state.history : null;
  // Local history file (#101): read in this browser only, never uploaded.
  const [local, setLocal] = useState<{ history: SnapshotHistory; name: string } | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const openLocalFile = useCallback(async (file: File) => {
    setLocalError(null);
    if (file.size > MAX_HISTORY_BYTES) {
      setLocalError(t('local.tooLarge', { label: MAX_HISTORY_LABEL }));
      return;
    }
    try {
      const history = parseHistoryText(await file.text());
      if (history.snapshots.length === 0) {
        setLocalError(t('local.empty', { name: file.name }));
        return;
      }
      setLocal({ history, name: file.name });
    } catch (error: unknown) {
      setLocalError(error instanceof Error ? error.message : String(error));
    }
  }, [t]);
  const changeRange = useCallback(
    (section: IndexRange | null) => { if (history) setRange({ history, section }); },
    [history]
  );
  // Another source shows the whole history and its newest network; reloading the same source keeps
  // the range until new data arrives (the range belongs to the history it was chosen on).
  const [indexSource, setIndexSource] = useState<string | null>(null);
  // What happened to a page link the reader entered (#100): it is loaded, kept and shown as the
  // file's own address, and any token in it is gone before it reaches the page's state.
  const [linkNote, setLinkNote] = useState<{ url: string; note: string; tokenRemoved: boolean } | null>(null);
  // Returns the address that is loaded, so the form can show it in place of a page link.
  const applySource = useCallback((typed: string, keepIndex = false): string => {
    setLocal(null);
    const link = convertSourceLink(typed);
    const next = link.kind === 'converted' ? link.url : typed;
    setLinkNote(link.kind === 'converted' ? { url: link.url, note: link.note, tokenRemoved: link.tokenRemoved } : null);
    if (next !== source) {
      setRange(null);
      setSelectedNetwork(null);
      // The address names the source the page opened with, so it would be wrong for another one.
      if (sourceFromSearch(window.location.search)) window.history.replaceState(window.history.state, '', window.location.pathname);
    }
    if (!keepIndex) setIndexSource(null);
    load(next);
    return next;
  }, [source, load]);

  // The index a contract was opened from, so the reader can go back to its overview. Loading any
  // other source from the address bar clears it, so the button only appears for that contract.
  const openIndexedContract = useCallback((contractSource: string) => {
    setIndexSource(source);
    applySource(contractSource, true);
  }, [source, applySource]);
  const backToIndex = useCallback(() => {
    if (indexSource) applySource(indexSource);
  }, [indexSource, applySource]);

  // Sources that loaded, kept in this browser only. A source is remembered once it loads.
  const [recentSources, setRecentSources] = useState<string[]>(() => loadRecentSources());
  const loaded = state.status === 'ready' || state.status === 'empty' || state.status === 'index';
  const [rememberedSource, setRememberedSource] = useState('');
  if (source && loaded && rememberedSource !== source) {
    setRememberedSource(source);
    setRecentSources(current => rememberRecentSource(source, current));
  }
  const removeRecent = useCallback((url: string) => setRecentSources(current => forgetRecentSource(url, current)), []);

  // Keyboard shortcuts (#171), on unless turned off in the help window.
  const [shortcutsEnabled, setShortcutsEnabled] = useState(loadShortcutsEnabled);
  const [helpOpen, setHelpOpen] = useState(false);
  // Setup guide (#105): shown until the reader closes it; closing is kept in this browser.
  const [showSetup, setShowSetup] = useState(() => !loadSetupClosed());
  const openSetup = useCallback(() => setShowSetup(true), []);
  const closeSetup = useCallback(() => { setShowSetup(false); saveSetupClosed(true); }, []);
  const changeShortcutsEnabled = useCallback((enabled: boolean) => {
    setShortcutsEnabled(enabled);
    saveShortcutsEnabled(enabled);
  }, []);
  // The functions in the order the Functions table lists them.
  const functionNames = useMemo(
    () => (state.status === 'ready' ? functionSummaries(state.history.snapshots).map(s => s.name) : []),
    [state]
  );
  const onShortcut = useCallback((action: ShortcutAction) => {
    switch (action) {
      case 'source': document.getElementById('data-source-url')?.focus(); break;
      case 'search': document.getElementById('function-picker')?.focus(); break;
      case 'next':
      case 'previous': {
        const next = stepFunction(functionNames, selection, action === 'next' ? 1 : -1);
        if (next !== null) setSelection([next]);
        break;
      }
      case 'all': setSelection([]); break;
      case 'help': setHelpOpen(true); break;
    }
  }, [functionNames, selection]);
  useShortcuts(shortcutsEnabled && !helpOpen, onShortcut);
  const clearRecent = useCallback(() => setRecentSources(clearRecentSources()), []);

  // The tab's title and icon follow the source, the selection and the regression state, as the
  // regression card reads it.
  const pageState = useMemo((): PageState => {
    switch (state.status) {
      case 'ready': {
        // The snapshots the card reads: with two or more known networks, only the chosen one's (#212).
        const { snapshots } = networkView(state.history.snapshots, selectedNetwork);
        if (snapshots.length < 2) return 'one-snapshot';
        return detectRegressions(snapshots, thresholds.regressionLimitPct).hasRegression ? 'regression' : 'clear';
      }
      case 'index': return 'clear';
      case 'empty': return 'empty';
      case 'rate-limited': return 'rate-limited';
      case 'failed': return 'failed';
      case 'loading': return 'loading';
    }
  }, [state, selectedNetwork, thresholds.regressionLimitPct]);
  usePageTitle(pageState, resolvedSource, selection, refresh?.status === 'refreshing');

  const historyView = (history: SnapshotHistory, fetchInfo: FetchInfo | null, source: string, sourceKey: string) => (
    <HistoryView
      history={history}
      fetchInfo={fetchInfo}
      source={source}
      selection={selection}
      onSelectionChange={setSelection}
      sourceKey={sourceKey}
      range={range?.history === history ? range.section : null}
      onRangeChange={changeRange}
      relative={relative}
      onRelativeChange={setRelative}
      timeAxis={timeAxis}
      onTimeAxisChange={setTimeAxis}
      markers={markers}
      onMarkersChange={setMarkers}
      axisModes={axisModes}
      onAxisModesChange={changeAxisModes}
      selectedNetwork={selectedNetwork}
      onSelectNetwork={setSelectedNetwork}
      thresholds={thresholds}
      example={local ? null : currentExample}
      onLoadSource={applySource}
      onShowSetup={openSetup}
    />
  );
  const content = (current: HistoryState) => {
    if (local) return historyView(local.history, null, `local:${local.name}`, `local:${local.name}`);
    const retry = () => load(source);
    const sample = () => applySource('');
    switch (current.status) {
      case 'loading': return <LoadingScreen progress={progress} onCancel={cancel} />;
      case 'rate-limited': return <RateLimitedScreen error={current.error} source={resolvedSource} onRetry={retry} onSample={sample} />;
      case 'failed': return (
        <ErrorScreen
          error={current.error}
          source={resolvedSource}
          onRetry={retry}
          onSample={sample}
          action={currentExample && (
            <button type="button" onClick={() => applySource('')} className="glass-button mt-4 px-4 py-2 text-xs uppercase">
              Back to sample data
            </button>
          )}
        />
      );
      case 'empty': return <EmptyScreen source={source} onSetup={openSetup} onSample={sample} />;
      case 'index': return (
        <HistoryIndexView index={current.index} contracts={current.contracts} onOpen={openIndexedContract} />
      );
      case 'ready': return historyView(current.history, current.fetchInfo, resolvedSource, source || 'sample-data');
    }
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void openLocalFile(file);
  };

  // The skip link moves focus itself, so the address keeps no #main-content.
  const skipToContent = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    document.getElementById('main-content')?.focus();
  };

  return (
    <div
      className={`min-h-screen p-4 md:p-8 relative z-10 selection:bg-accent selection:text-on-accent ${dragging ? 'ring-2 ring-accent/60' : ''}`}
      onDragOver={event => { event.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <a href="#main-content" className="skip-link bg-surface text-accent border-2 border-accent px-4 py-3 font-bold uppercase tracking-widest" data-print="hide" onClick={skipToContent}>{t('nav.skip')}</a>
      <Header initialSource={initialSource} onApplySource={applySource} recentSources={recentSources} onRemoveRecent={removeRecent} onClearRecent={clearRecent} onShowShortcuts={() => setHelpOpen(true)} refreshing={refresh?.status === 'refreshing'} onLocalFile={openLocalFile} />
      {helpOpen && <ShortcutsHelp enabled={shortcutsEnabled} onEnabledChange={changeShortcutsEnabled} onClose={() => setHelpOpen(false)} />}

      <TimeSettingsContext.Provider value={{ ...timeSettings, locale: language }}>
        <main id="main-content" tabIndex={-1} className="max-w-7xl mx-auto space-y-8 relative z-10 font-mono outline-none">
          <WhatsNew />
          <TimeControls settings={timeSettings} onChange={changeTimeSettings} />
          <ThresholdSettings thresholds={thresholds} onChange={changeThresholds} />
          {refresh?.status === 'failed' && <RefreshFailed refresh={refresh} />}
          {linkNote && linkNote.url === source && (
            <div role="status" aria-label="Address converted" className={`glass-panel p-4 text-xs leading-relaxed ${linkNote.tokenRemoved ? 'border border-alert bg-alert/5' : ''}`}>
              <p className={`font-bold uppercase tracking-widest mb-1 ${linkNote.tokenRemoved ? 'text-alert' : 'text-accent'}`}>
                {linkNote.tokenRemoved ? 'Access token removed from the address' : 'Page address changed to the file address'}
              </p>
              <p className="text-accent/80">{linkNote.note}</p>
              <p className="text-accent/80 mt-1 break-all">Address used: <span className="text-ink">{linkNote.url}</span></p>
            </div>
          )}
          {showSetup && <SetupGuide onClose={closeSetup} />}
          {localError && (
            <p role="alert" className="text-xs text-alert border border-alert/40 bg-alert/5 p-3 break-words">
              {t('local.failed')} {localError}
            </p>
          )}
          {local && (
            <div role="status" className="glass-panel p-3 flex flex-wrap items-center gap-3 text-xs text-accent">
              <span className="break-all">{t('local.loaded', { name: local.name })}</span>
              <span className="text-accent/70">{t('local.notUploaded')}</span>
              <button type="button" onClick={() => { setLocal(null); setLocalError(null); }} className="glass-button ml-auto px-3 py-1 text-xs uppercase">
                {t('local.close')}
              </button>
            </div>
          )}
          {indexSource && source !== indexSource && (
            <button
              type="button"
              onClick={backToIndex}
              className="glass-button px-4 py-2 flex items-center gap-2 text-xs uppercase"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              All histories ({sourceName(indexSource)})
            </button>
          )}
          {content(state)}
          {/* Its own source, state and error boundary, so a failure on one side leaves the other alone. */}
          <ErrorBoundary level="section" sectionName="Local snapshot comparison">
            <CompareLocalSnapshot history={state.status === 'ready' ? state.history : null} />
          </ErrorBoundary>
          <ErrorBoundary level="section" sectionName={t('dashboard.projectComparison')}>
            <CompareProjects source={source} state={state} />
          </ErrorBoundary>
        </main>
      </TimeSettingsContext.Provider>
    </div>
  );
}

export default Dashboard;
