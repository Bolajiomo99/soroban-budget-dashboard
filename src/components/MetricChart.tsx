import { memo, useContext, useMemo, useRef, useState } from 'react';
import { usePrefersReducedMotion } from '../usePrefersReducedMotion';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine } from 'recharts';
import { REGRESSION_LIMIT_PCT, riseKey } from '../metrics';
import { pointIndex, SYNC_ID } from '../chartSync';
import HelpTip from './HelpTip';
import { helpFor } from '../metricHelp';
import { downloadChartPng, findChartSvg } from '../exportPng';
import type { RelativeBase, SeriesRow } from '../metrics';
import { changeText, pointLabel } from '../tooltipChange';
import type { TooltipChanges } from '../tooltipChange';
import { formatFull, formatTick, timeTicks, zoneLabel } from '../timeAxis';
import { exactNumber, formatChange, shortNumber } from '../numbers';
import type { NumberSettings, Unit } from '../numbers';
import { NumberSettingsContext } from '../numberContext';
import ChartFullscreen from './ChartFullscreen';
import { computeAxis, DEFAULT_AXIS_MODE, hasExtremeValue, logUseful } from '../axis';
import type { AxisMode } from '../axis';
import AxisModeSwitch from './AxisModeSwitch';
import SeriesLegend from './SeriesLegend';
import { ReleaseMarkerLine, ReleaseMarkerList } from './ReleaseMarkers';
import type { ReleaseMarker } from './ReleaseMarkers';
import { DENSE_POINTS, lonePoints } from '../chartDensity';
import { chartMargin, COMMIT_AXIS, commitTick, isNarrowChart, showsDots } from '../chartAxis';

export interface MetricSeries {
  key: string;
  name: string;
  color: string;
  // A dash pattern (SVG stroke-dasharray) tells the series apart without relying on color.
  dash?: string;
}

interface MetricChartProps {
  title: string;
  unit: string;
  data: SeriesRow[];
  series: MetricSeries[];
  // Set in the relative view: data holds percent change, measured from each series' base.
  bases?: Record<string, RelativeBase>;
  // Fit the vertical axis to the data instead of starting it at 0, for a section of the history.
  // It is the default only: a `mode` the reader chose wins. Neither applies to the relative view.
  fitAxis?: boolean;
  // The reader's notes by commit (first seven characters), drawn where the commit is in the data.
  commitNotes?: Record<string, string>;
  // When set, the horizontal axis is time, not commits: the time of each row of data, in
  // milliseconds, oldest first.
  times?: number[];
  // Mark the points whose rise since the previous measurement is above the regression limit. The
  // rows must carry the rises (withRegressionMarks); without them nothing is marked.
  markers?: boolean;
  // The regression limit the rows were marked with; defaults to REGRESSION_LIMIT_PCT.
  regressionLimitPct?: number;
  // Release tags whose commit is in the history (#137).
  releases?: ReleaseMarker[];
  // The rows are the sum over all functions, so a marker refers to the sum, not to one function.
  sum?: boolean;
  // For each row of data: its full commit, its time and each series' change since the previous
  // measurement, keyed by series key (#125). Without it the tooltip shows the values only.
  changes?: (TooltipChanges | undefined)[];
  // The commit chosen for comparison, as an index into data; marked until it is released.
  pinnedIndex: number | null;
  // The commit under the pointer, or null when the pointer leaves. Must be a stable function,
  // so moving the pointer does not re-render the charts (see Dashboard).
  onHover: (index: number | null) => void;
  onPin: (index: number) => void;
  mode?: AxisMode;
  // Identifies the chart to `onModeChange`, which stays the same function between renders (D15).
  chartId: string;
  onModeChange: (chartId: string, mode: AxisMode) => void;
  // Values are percentages (a share of the network cap): decimals stay, and each value is written
  // with a percent sign.
  percentUnit?: boolean;
  // A horizontal line at a documented threshold (not a measurement), with its label.
  thresholdLine?: { value: number; label: string };
}

// Larger labels on the full screen, so they can be read from across a room.
const fontSize = (large: boolean) => (large ? 14 : 10);

// The same wording and rounding as the tables (numbers.ts).
function percent(value: number): string {
  return formatChange(value) ?? '';
}

// A share of the network cap: plain percentage points, with its decimals (0.75 is 0.75%, not 1%).
function shareText(value: number, locale?: string): string {
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(value)}%`;
}

function riseOf(row: SeriesRow | undefined, series: string): number | null {
  const rise = row?.[riseKey(series)];
  return typeof rise === 'number' ? rise : null;
}

const MARKER_RADIUS = 7;

interface DotProps {
  cx?: number;
  cy?: number;
  payload?: SeriesRow;
  index?: number;
}

// The dot of a point: a circle, or a diamond with a white outline where the metric rose above the
// limit, so the marker differs by shape and not only by color. In a dense chart `lone` holds the
// only rows that keep a plain circle (see lonePoints); without `circles` only diamonds are drawn.
function pointDot(s: MetricSeries, markers: boolean, radius: number, circles = true, lone?: ReadonlySet<number>) {
  return function PointDot({ cx, cy, payload, index }: DotProps) {
    if (typeof cx !== 'number' || typeof cy !== 'number') return <g />;
    if (markers && riseOf(payload, s.key) !== null) {
      const r = MARKER_RADIUS + radius - 4;
      return (
        <path
          data-testid="regression-marker"
          d={`M${cx} ${cy - r}L${cx + r} ${cy}L${cx} ${cy + r}L${cx - r} ${cy}Z`}
          fill={s.color}
          stroke="var(--ink)"
          strokeWidth={2}
        />
      );
    }
    if (lone ? (index === undefined || !lone.has(index)) : !circles) return <g />;
    return <circle cx={cx} cy={cy} r={radius} fill={s.color} />;
  };
}

// A short description of each series for screen readers, since the chart itself is an image.
function textAlternative(data: SeriesRow[], s: MetricSeries, unit: Unit, settings: NumberSettings, bases?: Record<string, RelativeBase>, markers?: boolean, sum?: boolean, hidden = false, regressionLimitPct = REGRESSION_LIMIT_PCT, percentUnit?: boolean): string {
  if (hidden) return `${s.name}: hidden from the chart.`;
  return `${describe(data, s, unit, settings, bases, percentUnit)}${markers ? regressionText(data, s, sum, regressionLimitPct) : ''}`;
}

function regressionText(data: SeriesRow[], s: MetricSeries, sum?: boolean, limitPct = REGRESSION_LIMIT_PCT): string {
  const rises = data.flatMap(row => {
    const rise = riseOf(row, s.key);
    return rise === null ? [] : [`${row.commit} ${percent(rise)}`];
  });
  if (rises.length === 0) return '';
  return ` Rose by more than ${limitPct}% since the previous measurement${sum ? ' (the sum over all functions)' : ''}: ${rises.join(', ')}.`;
}

function describe(data: SeriesRow[], s: MetricSeries, unit: Unit, settings: NumberSettings, bases?: Record<string, RelativeBase>, percentUnit?: boolean): string {
  const known = data.filter(point => typeof point[s.key] === 'number');
  const base = bases?.[s.key];
  if (base?.status === 'zero') return `${s.name}: every known value is 0, so no percent change can be shown.`;
  if (known.length === 0) return `${s.name}: not reported.`;
  const first = known[0];
  const last = known[known.length - 1];
  if (base?.status === 'ok') {
    return `${s.name}: ${percent(last[s.key] as number)} at ${last.commit} since ${base.commit}.`;
  }
  const exact = (value: number) => (percentUnit ? shareText(value, settings.locale) : exactNumber(value, unit, settings.locale));
  return `${s.name}: ${exact(first[s.key] as number)} at ${first.commit}, ${exact(last[s.key] as number)} at ${last.commit}.`;
}

function MetricChart({ title, unit, data, series, bases, fitAxis, pinnedIndex, onHover, onPin, mode, chartId, onModeChange, markers = false, sum = false, times, commitNotes, regressionLimitPct = REGRESSION_LIMIT_PCT, releases, changes, percentUnit = false, thresholdLine }: MetricChartProps) {
  const settings = useContext(NumberSettingsContext);
  const reducedMotion = usePrefersReducedMotion();
  // The chart's units are the metrics' own: instructions, bytes or entries.
  const numberUnit = unit as Unit;
  const exactValue = (value: number) => (percentUnit ? shareText(value, settings.locale) : exactNumber(value, numberUnit, settings.locale));
  const shortValue = (value: number) => (percentUnit ? shareText(value, settings.locale) : shortNumber(value, numberUnit, settings));
  const sectionRef = useRef<HTMLElement>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const handleDownload = () => {
    const svg = findChartSvg(sectionRef.current);
    if (!svg) {
      setExportError('The chart is not ready to export.');
      return;
    }
    setExportError(null);
    downloadChartPng(svg, title, data).catch(() => setExportError('Could not save the chart as PNG.'));
  };
  const timed = times !== undefined && times.length > 0;
  // Time mode: each row carries its time, and the axis gets ticks on whole hours, days or months.
  const rows = useMemo(() => (timed ? data.map((row, i) => ({ ...row, time: times[i] })) : data), [timed, data, times]);
  // The tooltip finds a row's changes by the row itself, so hovering does no work beyond a lookup.
  const rowIndex = useMemo(() => new Map<unknown, number>(rows.map((row, i) => [row, i])), [rows]);
  const changesOf = (row: unknown) => {
    const i = rowIndex.get(row);
    return i === undefined ? undefined : changes?.[i];
  };
  const first = timed ? times[0] : 0;
  const last = timed ? times[times.length - 1] : 0;
  const ticks = useMemo(() => (timed ? timeTicks(first, last) : undefined), [timed, first, last]);
  const relative = bases !== undefined;
  // A dense chart (#62) draws no dot per snapshot and no line animation, which draws every dot again
  // on each frame. A regression diamond and a value between gaps keep their mark; the pointer's dot
  // and the tooltip still give every value.
  const dense = rows.length > DENSE_POINTS;
  const loneByKey = useMemo(() => (dense ? new Map(series.map(s => [s.key, lonePoints(data, s.key)])) : null), [dense, data, series]);
  // Lines the reader hid by choosing them in the legend, kept by series key, so the choice stays
  // when another function is selected. If the keys no longer match any current series (another
  // set of functions), every line is shown: the last visible line cannot be hidden.
  const [hiddenKeys, setHiddenKeys] = useState<ReadonlySet<string>>(new Set());
  const [refused, setRefused] = useState(false);
  const keys = series.map(s => s.key);
  const hidden = new Set(keys.filter(k => hiddenKeys.has(k)));
  if (hidden.size >= keys.length) hidden.clear();
  const toggle = (key: string) => {
    const current = new Set(keys.filter(k => hiddenKeys.has(k)));
    if (current.size >= keys.length) current.clear();
    if (current.has(key)) current.delete(key);
    else if (keys.length - current.size <= 1) { setRefused(true); return; }
    else current.add(key);
    setRefused(false);
    setHiddenKeys(current);
  };
  const only = (key: string) => { setRefused(false); setHiddenKeys(new Set(keys.filter(k => k !== key))); };
  const showAll = () => { setRefused(false); setHiddenKeys(new Set()); };
  // Release lines for tags whose commit is in the data, ordered by where they sit on the chart.
  const releaseLines = useMemo(() => {
    if (!releases || releases.length === 0) return [];
    return data.flatMap((row, i) => {
      const rowCommit = row.commit.toLowerCase();
      if (rowCommit === '') return [];
      const marker = releases.find(r => {
        const c = r.commit.toLowerCase();
        return c === rowCommit || c.startsWith(rowCommit) || rowCommit.startsWith(c);
      });
      return marker ? [{ marker, x: timed ? times?.[i] ?? row.commit : row.commit, slot: i }] : [];
    });
  }, [releases, data, timed, times]);
  // The reader's notes on the commits in the data, with where each sits on the horizontal axis.
  const noted = commitNotes
    ? data.flatMap((point, i) => (commitNotes[point.commit] !== undefined ? [{ commit: point.commit, text: commitNotes[point.commit], x: timed ? times?.[i] : point.commit }] : []))
    : [];
  const reported = relative
    ? series.some(s => bases[s.key]?.status !== 'unreported')
    : data.some(point => series.some(s => typeof point[s.key] === 'number'));
  const axisUnit = relative ? '% change' : unit;
  const notes = relative
    ? series.flatMap(s => {
        const base = bases[s.key];
        if (base?.status === 'ok' && base.shifted) return [`${s.name} is measured from ${base.commit}, its first known non-zero value in this range.`];
        if (base?.status === 'zero') return [`${s.name} is 0 at every known point, so it has no percent change.`];
        return [];
      })
    : [];
  const values = relative
    ? []
    : data.flatMap(point => series.map(s => (typeof point[s.key] === 'number' ? (point[s.key] as number) : null)));
  const canLog = logUseful(values);
  const fallback: AxisMode = fitAxis ? 'fit' : DEFAULT_AXIS_MODE;
  // A Log choice falls back to the default where the values span less than a factor of ten.
  const effectiveMode = mode === undefined || (mode === 'log' && !canLog) ? fallback : mode;
  // Null in the relative view, which keeps its own axis. A threshold line stays in view.
  const axis = computeAxis(thresholdLine ? [...values, thresholdLine.value] : values, effectiveMode, percentUnit);

  const marked = markers && data.some(row => series.some(s => riseOf(row, s.key) !== null));
  // The measured width of the chart on the page and on the full screen (null until measured):
  // a narrow chart leaves out the turned unit label, and a dense one its plain dots.
  const [widths, setWidths] = useState<{ page: number | null; large: number | null }>({ page: null, large: null });
  const measure = (key: 'page' | 'large') => (width: number) =>
    setWidths(current => (current[key] === width ? current : { ...current, [key]: width }));

  return (
    <section ref={sectionRef} className="p-6 bg-surface/40 border-t border-accent/20" aria-label={title}>
      {exportError && <p role="alert" className="text-[10px] text-alert uppercase mb-2">{exportError}</p>}
      <ChartFullscreen
        title={title}
        available={reported}
        actions={reported && (
          <button
            type="button"
            onClick={handleDownload}
            className="glass-button px-2 py-1 text-[10px] uppercase tracking-widest whitespace-nowrap focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            aria-label={`Download ${title} chart as PNG`}
          >
            Download PNG
          </button>
        )}
        heading={
          <>
            {title}
            {helpFor(title) && <HelpTip help={helpFor(title)!} />}{' '}
            <span className="text-accent/60 font-normal">
              ({relative ? `% change since ${data[0]?.commit ?? 'the first snapshot'}` : unit})
            </span>
          </>
        }
      >
      {large => {
        const width = large ? widths.large : widths.page;
        const narrow = isNarrowChart(width);
        const dots = showsDots(width, rows.length);
        return reported ? (
        <>
          {/* The axis switch is shown once, on the page; the full screen keeps the reader's choice. */}
          {!large && axis && (
            <div className="flex justify-end mb-2">
              <AxisModeSwitch
                label={`${title} axis`}
                value={effectiveMode}
                onChange={next => onModeChange(chartId, next)}
                logDisabledReason={canLog ? undefined : 'Log needs values that span at least a factor of ten.'}
              />
            </div>
          )}
          {axis && effectiveMode === 'fit' && axis.domain[0] > 0 && (
            <p className="text-xs text-accent/80 mb-2">
              Axis starts at {exactValue(axis.domain[0])}, not at zero: differences look larger than they are.
            </p>
          )}
          {axis && effectiveMode === 'log' && (
            <p className="text-xs text-accent/80 mb-2">
              Log scale: each gridline is ten times the one below.{values.includes(0) && ' Zeros are drawn on the bottom line at 0.'}
            </p>
          )}
          {axis && effectiveMode !== 'log' && canLog && hasExtremeValue(values) && (
            <p className="text-xs text-accent/80 mb-2">
              One value is far above the others and flattens them. Choose Log to read the rest; no value is hidden.
            </p>
          )}
          <div className={large ? 'flex-1 min-h-[200px] w-full' : 'h-[300px] w-full'}>
            <ResponsiveContainer width="100%" height="100%" onResize={measure(large ? 'large' : 'page')}>
              <LineChart
                data={rows}
                margin={chartMargin(narrow)}
                syncId={SYNC_ID}
                onMouseMove={state => onHover(pointIndex(state))}
                onMouseLeave={() => onHover(null)}
                onClick={state => {
                  const index = pointIndex(state);
                  if (index !== null) onPin(index);
                }}
                style={{ cursor: 'pointer' }}
              >
                <CartesianGrid strokeDasharray="2 2" stroke="color-mix(in srgb, var(--accent) 10%, transparent)" vertical={false} />
                <XAxis
                  dataKey={timed ? 'time' : 'commit'}
                  {...(timed
                    ? {
                        type: 'number' as const,
                        scale: 'time' as const,
                        domain: ['dataMin', 'dataMax'] as [string, string],
                        ticks,
                        tickFormatter: (value: number) => formatTick(value, last - first),
                      }
                    : { tickFormatter: commitTick })}
                  {...COMMIT_AXIS}
                  stroke="var(--accent)"
                  tick={{ fill: 'var(--accent)', fontSize: fontSize(large), fontFamily: 'monospace' }}
                  tickMargin={12}
                  axisLine={{ stroke: 'var(--accent)', strokeOpacity: 0.3 }}
                  tickLine={false}
                />
                <YAxis
                  stroke="var(--accent)"
                  tick={{ fill: 'var(--accent)', fontSize: fontSize(large), fontFamily: 'monospace' }}
                  tickFormatter={(value: number) => (relative ? percent(value) : shortValue(value))}
                  axisLine={{ stroke: 'var(--accent)', strokeOpacity: 0.3 }}
                  tickLine={false}
                  tickMargin={12}
                  allowDecimals={relative || percentUnit}
                  scale={axis && effectiveMode === 'log' ? 'symlog' : 'linear'}
                  domain={axis ? axis.domain : ['auto', 'auto']}
                  ticks={axis?.ticks}
                  interval={axis ? 0 : 'preserveEnd'}
                  // As wide as the longest tick label, so exact numbers and bytes are never cut.
                  width="auto"
                  // In the margin left of the tick labels, so it never covers them.
                  label={narrow ? undefined : { value: axisUnit, angle: -90, position: 'insideLeft', fill: 'var(--accent)', fontSize: fontSize(large), fontFamily: 'monospace' }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--tooltip-bg)',
                    border: '1px solid var(--accent)',
                    borderRadius: '0px',
                    padding: '12px',
                    fontFamily: 'monospace',
                    // Fits a 320 px screen: long change lines wrap instead of widening the box.
                    maxWidth: 'min(22rem, calc(100vw - 4rem))',
                    whiteSpace: 'normal',
                    overflowWrap: 'anywhere',
                  }}
                  itemStyle={{ color: 'var(--ink)', padding: '4px 0', fontSize: '12px' }}
                  labelStyle={{ color: 'var(--accent)', marginBottom: '8px', fontWeight: 'bold', fontSize: '12px' }}
                  formatter={(value, _name, item) => {
                    const n = Number(value);
                    const text = !relative ? exactValue(n) : n === 0 ? '0% (no change)' : percent(n);
                    const rise = markers ? riseOf(item.payload as SeriesRow | undefined, String(item.dataKey)) : null;
                    const change = changesOf(item.payload)?.series[String(item.dataKey)];
                    const changed = change ? changeText(change, sum) : '';
                    const shown = changed ? `${text} · ${changed}` : text;
                    if (rise === null) return shown;
                    return `${shown} ◆ ${percent(rise)} since the previous measurement${sum ? ' (sum of all functions)' : ''}`;
                  }}
                  labelFormatter={(label, payload) => {
                    const row = payload?.[0]?.payload as SeriesRow | undefined;
                    const commit = timed ? row?.commit : String(label);
                    const note = typeof commit === 'string' ? commitNotes?.[commit] : undefined;
                    const point = changesOf(row);
                    // With changes: the full commit and the snapshot's time, not only seven characters.
                    // Without them, the row's own time (#63), so every chart says when it was measured.
                    const text = point
                      ? timed ? `${point.commit || 'commit not recorded'} · ${formatFull(Number(label))}` : pointLabel(point.commit, point.generatedAt)
                      : timed ? `${formatFull(Number(label))}${commit ? ` · ${commit}` : ''}` : row && 'generatedAt' in row ? pointLabel(String(label), row.generatedAt) : String(label);
                    return note !== undefined ? `${text}: ${note}` : text;
                  }}
                  cursor={{ stroke: 'color-mix(in srgb, var(--accent) 50%, transparent)', strokeWidth: 1, strokeDasharray: '4 4' }}
                  // Each chart keeps its tooltip inside its own box, so they never overlap or leave the screen.
                  allowEscapeViewBox={{ x: false, y: false }}
                  isAnimationActive={false}
                />
                {releaseLines.map(r => (
                  <ReleaseMarkerLine key={`release-${r.marker.commit}-${r.x}`} x={r.x} names={r.marker.names} slot={r.slot} />
                ))}
                {noted.map(n => (
                  <ReferenceLine key={`note-${n.commit}`} x={n.x} stroke="var(--alert)" strokeDasharray="3 3" label={{ value: 'note', position: 'insideTopLeft', fill: 'var(--alert)', fontSize: 10, fontFamily: 'monospace' }} />
                ))}
                {pinnedIndex !== null && data[pinnedIndex] && (
                  // shortcut: positioned by commit label, so two snapshots with the same short SHA share a line; key by index if that shows up.
                  <ReferenceLine x={timed ? times?.[pinnedIndex] : data[pinnedIndex].commit} stroke="var(--ink)" strokeWidth={2} ifOverflow="hidden" />
                )}
                {relative && (
                  <ReferenceLine
                    y={0}
                    stroke="var(--ink)"
                    strokeOpacity={0.6}
                    strokeDasharray="2 4"
                    label={{ value: '0% no change', position: 'insideTopRight', fill: 'var(--ink)', fontSize: 10, fontFamily: 'monospace' }}
                  />
                )}
                {thresholdLine && (
                  <ReferenceLine
                    y={thresholdLine.value}
                    stroke="var(--alert)"
                    strokeDasharray="6 4"
                    label={{ value: thresholdLine.label, position: 'insideTopRight', fill: 'var(--alert)', fontSize: 10, fontFamily: 'monospace' }}
                  />
                )}
                {series.map(s => {
                  const lone = loneByKey?.get(s.key);
                  // A dense series with nothing to mark gets no dots at all, so Recharts skips them.
                  const seriesDots = (!lone || lone.size > 0 || (markers && data.some(row => riseOf(row, s.key) !== null))) && (dots || Boolean(lone && lone.size > 0));
                  return (
                    <Line
                      key={s.key}
                      type="step"
                      dataKey={s.key}
                      name={s.name}
                      hide={hidden.has(s.key)}
                      stroke={s.color}
                      strokeWidth={2}
                      strokeDasharray={s.dash}
                      dot={seriesDots ? pointDot(s, markers, 4, dots, lone) : false}
                      activeDot={pointDot(s, markers, 5)}
                      isAnimationActive={!dense && !reducedMotion}
                    />
                  );
                })}
              </LineChart>
            </ResponsiveContainer>
          </div>
          <ReleaseMarkerList title={title} markers={releaseLines.map(r => r.marker)} />
          {noted.length > 0 && (
            <ul aria-label={`${title} notes`} className="mt-3 space-y-1 text-[10px] text-accent/80">
              {noted.map(n => <li key={n.commit} className="break-words"><span className="text-alert font-bold">Note on {n.commit}:</span> {n.text}</li>)}
            </ul>
          )}
          {series.length > 1 && (
            <SeriesLegend title={title} series={series} hidden={hidden} onToggle={toggle} onOnly={only} onShowAll={showAll} refused={refused} />
          )}
          {timed && (
            <p className="text-[10px] text-accent/70 mt-2" role="note" aria-label="Time axis">
              Times are in your time zone: {zoneLabel(first)}. From {formatFull(first)} to {formatFull(last)}.
            </p>
          )}
          {marked && (
            <p className="text-[10px] text-accent/70 uppercase mt-2">
              ◆ A diamond marks a rise of more than {regressionLimitPct}% since the previous measurement.
              {sum && ' With all functions selected, a marker refers to the sum over all functions, not to one function.'}
            </p>
          )}
          {notes.map(note => (
            <p key={note} className={`${large ? 'text-xs' : 'text-[10px]'} text-accent/70 uppercase mt-2`}>{note}</p>
          ))}
          {thresholdLine && (
            <p className="text-[10px] text-accent/70 uppercase mt-2">
              The dashed line ({thresholdLine.label}) is a documented threshold, not a measurement.
            </p>
          )}
          <ul className="sr-only" aria-label={`${title} summary`}>
            {series.map(s => <li key={s.key}>{textAlternative(data, s, numberUnit, settings, bases, markers, sum, hidden.has(s.key), regressionLimitPct, percentUnit)}</li>)}
          </ul>
        </>
      ) : (
        <p className="text-xs text-accent/60 uppercase">Not reported in these snapshots.</p>
      );
      }}
      </ChartFullscreen>
    </section>
  );
}

export default memo(MetricChart);
