import { memo, useContext, useId, useMemo, useState } from 'react';
import { usePrefersReducedMotion } from '../usePrefersReducedMotion';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, ReferenceLine } from 'recharts';
import type { Snapshot } from '../api';
import HelpTip from './HelpTip';
import { helpFor } from '../metricHelp';
import { stackedSeries } from '../metrics';
import type { MetricKey } from '../metrics';
import ChartFullscreen from './ChartFullscreen';
import { pointIndex, SYNC_ID } from '../chartSync';
import { exactNumber, METRIC_UNITS, shortNumber } from '../numbers';
import { NumberSettingsContext } from '../numberContext';
import { ReleaseMarkerLine, ReleaseMarkerList } from './ReleaseMarkers';
import { pointLabel } from '../tooltipChange';
import type { ReleaseMarker } from './ReleaseMarkers';
import { COMMIT_AXIS, commitTick } from '../chartAxis';

interface StackedChartProps {
  title: string;
  unit: string;
  metric: MetricKey;
  snapshots: Snapshot[];
  // As in MetricChart: the chosen commit as an index into snapshots, and stable pointer handlers.
  pinnedIndex: number | null;
  onHover: (index: number | null) => void;
  onPin: (index: number) => void;
  releases?: ReleaseMarker[];
}

const COLORS = ['var(--accent)', 'var(--alert)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)'];
// Each part also gets its own texture, so the stack reads without color: solid, diagonal,
// horizontal, vertical, crossed, dotted, other diagonal, double horizontal, double vertical, grid.
// shortcut: textures repeat after ten parts (an opened 'other' with many functions); the tooltip still names each.
const TEXTURES = ['', 'M0 8L8 0', 'M0 4H8', 'M4 0V8', 'M0 8L8 0M0 0L8 8', 'M3 3h2v2h-2z', 'M0 0L8 8', 'M0 2H8M0 6H8', 'M2 0V8M6 0V8', 'M0 4H8M4 0V8'];

// Larger labels on the full screen, so they can be read from across a room.
const axisTick = (large: boolean) => ({ fill: 'var(--accent)', fontSize: large ? 14 : 10, fontFamily: 'monospace' });

function StackedChart({ title, unit, metric, snapshots, pinnedIndex, onHover, onPin, releases }: StackedChartProps) {
  const reduceMotion = usePrefersReducedMotion();
  const [openOther, setOpenOther] = useState(false);
  const settings = useContext(NumberSettingsContext);
  const numberUnit = METRIC_UNITS[metric];
  const { parts, rows, grouped } = useMemo(() => stackedSeries(snapshots, metric, openOther), [snapshots, metric, openOther]);
  const releaseLines = useMemo(() => {
    if (!releases || releases.length === 0) return [];
    return rows.flatMap((row, i) => {
      const rowCommit = row.commit.toLowerCase();
      if (rowCommit === '') return [];
      const marker = releases.find(r => {
        const c = r.commit.toLowerCase();
        return c === rowCommit || c.startsWith(rowCommit) || rowCommit.startsWith(c);
      });
      return marker ? [{ marker, x: row.commit, slot: i }] : [];
    });
  }, [releases, rows]);
  // Pattern ids are page-wide, and useId's characters are not all valid in url(#...).
  const idPrefix = `stack-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const reported = rows.some(row => parts.some(p => typeof row[p.key] === 'number'));
  // Legend from the bottom of the stack up (largest first); tooltip from the top down, as drawn.
  const rank = (dataKey: unknown) => parts.findIndex(p => p.key === dataKey);

  return (
    <section className="p-6 bg-surface/40 border-t border-accent/20" aria-label={`${title} by function`}>
      <ChartFullscreen
        title={`${title} by function`}
        available={reported}
        heading={<>{title} by function{helpFor(title) && <HelpTip help={helpFor(title)!} />}{' '}<span className="text-dim font-normal">({unit})</span></>}
      >
      {large => reported ? (
        <div className={large ? 'flex-1 min-h-[200px] w-full' : 'h-[300px] w-full'}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={rows}
              margin={{ top: 10, right: 30, left: 20, bottom: 10 }}
              syncId={SYNC_ID}
              onMouseMove={state => onHover(pointIndex(state))}
              onMouseLeave={() => onHover(null)}
              onClick={state => {
                const index = pointIndex(state);
                if (index !== null) onPin(index);
              }}
              style={{ cursor: 'pointer' }}
            >
              <defs>
                {parts.map((part, i) => (
                  <pattern key={part.key} id={`${idPrefix}-${i}`} width="8" height="8" patternUnits="userSpaceOnUse">
                    <rect width="8" height="8" fill={COLORS[i % COLORS.length]} />
                    {i % TEXTURES.length > 0 && <path d={TEXTURES[i % TEXTURES.length]} stroke="var(--surface)" strokeWidth="1.5" fill="var(--surface)" />}
                  </pattern>
                ))}
              </defs>
              <CartesianGrid strokeDasharray="2 2" stroke="color-mix(in_srgb,var(--accent)_10%,transparent)" vertical={false} />
              <XAxis dataKey="commit" {...COMMIT_AXIS} tickFormatter={commitTick} stroke="var(--accent)" tick={axisTick(large)} tickMargin={12} axisLine={{ stroke: 'var(--accent)', strokeOpacity: 0.3 }} tickLine={false} />
              <YAxis
                stroke="var(--accent)"
                tick={axisTick(large)}
                tickFormatter={(value: number) => shortNumber(value, numberUnit, settings)}
                axisLine={{ stroke: 'var(--accent)', strokeOpacity: 0.3 }}
                tickLine={false}
                tickMargin={12}
                allowDecimals={false}
                label={{ value: unit, angle: -90, position: 'insideLeft', fill: 'var(--accent)', fontSize: large ? 14 : 10, fontFamily: 'monospace' }}
              />
              <Tooltip
                contentStyle={{ backgroundColor: 'var(--tooltip-bg)', border: '1px solid var(--accent)', borderRadius: '0px', padding: '12px', fontFamily: 'monospace' }}
                itemStyle={{ color: 'var(--ink)', padding: '4px 0', fontSize: '12px' }}
                labelStyle={{ color: 'var(--accent)', marginBottom: '8px', fontWeight: 'bold', fontSize: '12px' }}
                formatter={(value) => exactNumber(Number(value), numberUnit, settings.locale)}
                labelFormatter={(label, payload) => pointLabel(String(label), payload?.[0]?.payload?.generatedAt)}
                cursor={{ fill: 'color-mix(in_srgb,var(--accent)_8%,transparent)' }}
                itemSorter={item => -rank(item.dataKey)}
                allowEscapeViewBox={{ x: false, y: false }}
                isAnimationActive={!reduceMotion}
              />
              {releaseLines.map(r => (
                <ReleaseMarkerLine key={`release-${r.marker.commit}-${r.x}`} x={r.x} names={r.marker.names} slot={r.slot} />
              ))}
              {pinnedIndex !== null && rows[pinnedIndex] && (
                // shortcut: positioned by commit label, as in MetricChart.
                <ReferenceLine x={rows[pinnedIndex].commit} stroke="var(--ink)" strokeWidth={2} ifOverflow="hidden" />
              )}
              <Legend wrapperStyle={{ paddingTop: '24px', fontFamily: 'monospace', fontSize: large ? '15px' : '12px' }} iconType="square" itemSorter={item => rank(item.dataKey)} />
              {parts.map((part, i) => (
                <Bar key={part.key} dataKey={part.key} name={part.label} stackId="total" fill={`url(#${idPrefix}-${i})`} isAnimationActive={!reduceMotion} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="text-xs text-dim uppercase">Not reported in these snapshots.</p>
      )}
      </ChartFullscreen>
      <ReleaseMarkerList title={`${title} by function`} markers={releaseLines.map(r => r.marker)} />
      {grouped.length > 0 && (
        <p className="text-[10px] text-dim uppercase mt-4 flex flex-wrap items-center gap-3">
          <span>{openOther ? `Shown one by one: ${grouped.join(', ')}.` : `Other: ${grouped.join(', ')}.`}</span>
          <button type="button" className="glass-button px-3 py-1" aria-expanded={openOther} onClick={() => setOpenOther(open => !open)}>
            {openOther ? 'Group as other' : 'Show each one'}
          </button>
        </p>
      )}
    </section>
  );
}

export default memo(StackedChart);
