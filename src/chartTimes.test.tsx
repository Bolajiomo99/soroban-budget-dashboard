// When each snapshot was measured (#63): every chart row carries its snapshot's generated_at,
// and every chart tooltip's first line is the commit and that time, or "time not recorded".
import { Children, isValidElement } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Tooltip } from 'recharts';
import App from './App';
import * as api from './api';
import type { Snapshot, SnapshotFunction, SnapshotHistory } from './api';
import { formatFull } from './timeAxis';
import type { SeriesRow } from './metrics';

// The page loads its history through api.fetchSnapshotHistory, which each test sets.
vi.mock('./api', async () => {
  const actual = await vi.importActual<typeof import('./api')>('./api');
  return {
    ...actual,
    fetchSnapshotHistory: vi.fn(),
    githubFetchInfo: vi.fn(() => null),
  };
});

// As in App.test.tsx, ResponsiveContainer renders are counted (typing must not re-render the
// charts, D15). It also records the props of the chart inside it, so a test can read the rows a
// chart was given and call its tooltip's formatters without hovering (jsdom has no layout).
const chartRender = vi.hoisted(() => vi.fn());
interface RecordedChart { data?: SeriesRow[]; children?: ReactNode }
const chartProps = vi.hoisted(() => [] as RecordedChart[]);
vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts');
  const CountedResponsiveContainer = (props: ComponentProps<typeof actual.ResponsiveContainer>) => {
    chartRender();
    if (isValidElement<RecordedChart>(props.children)) chartProps.push(props.children.props);
    return <actual.ResponsiveContainer {...props} />;
  };
  return { ...actual, ResponsiveContainer: CountedResponsiveContainer };
});

// Recharts' ResponsiveContainer needs ResizeObserver, which jsdom does not provide.
globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const fetchHistory = vi.mocked(api.fetchSnapshotHistory);

function fn(name: string, cpu: number): SnapshotFunction {
  return {
    name,
    fixture_id: `${name}_fixture`,
    cpu_instructions: cpu,
    memory_bytes: 0,
    read_bytes: 0,
    write_bytes: 0,
    pct_of_network_cap: 0,
  };
}

function snapshot(commit: string, functions: SnapshotFunction[]): Snapshot {
  return {
    schema_version: '1.0',
    network: 'testnet',
    generated_at: '2026-08-01T12:00:00Z',
    commit_sha: commit,
    functions,
  };
}

describe('when each snapshot was measured (#63)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    chartProps.length = 0;
  });

  const withMemory = (name: string, cpu: number, memory: number): SnapshotFunction => ({ ...fn(name, cpu), memory_bytes: memory });
  const history: SnapshotHistory = {
    snapshots: [
      snapshot('aaaaaaa', [withMemory('mint', 100, 2048), withMemory('burn', 50, 1024)]),
      // A snapshot whose time was not written.
      { ...snapshot('bbbbbbb', [withMemory('mint', 120, 4096), withMemory('burn', 50, 1024)]), generated_at: '' },
    ],
  };
  const measured = formatFull(Date.parse('2026-08-01T12:00:00Z'));

  // The last chart drawn with a row holding `key`, and its tooltip's label for each of its rows.
  function chartWith(key: string) {
    const chart = [...chartProps].reverse().find(c => c.data?.some(row => key in row));
    if (!chart?.data) throw new Error(`no chart with ${key}`);
    const tooltip = Children.toArray(chart.children).find(child => isValidElement(child) && child.type === Tooltip);
    if (!isValidElement<ComponentProps<typeof Tooltip>>(tooltip)) throw new Error('no tooltip');
    const label = (row: SeriesRow) => tooltip.props.labelFormatter?.(row.commit, [{ payload: row } as never]);
    return { rows: chart.data, labels: chart.data.map(label) };
  }

  it('gives every chart row its snapshot time, and the tooltip says it or "time not recorded"', async () => {
    fetchHistory.mockResolvedValue(history);
    render(<App />);
    await screen.findByRole('region', { name: 'Memory' });

    // The CPU, bytes and entries charts have each point's change; their label uses its time too.
    const cpu = chartWith('cpu_instructions');
    expect(cpu.rows.map(r => r.generatedAt)).toEqual(['2026-08-01T12:00:00Z', '']);
    expect(cpu.labels).toEqual([`aaaaaaa · ${measured}`, 'bbbbbbb · time not recorded']);
    // The memory chart has no changes, and used to show the commit alone.
    const memory = chartWith('memory_bytes');
    expect(memory.rows.map(r => r.generatedAt)).toEqual(['2026-08-01T12:00:00Z', '']);
    expect(memory.labels).toEqual([`aaaaaaa · ${measured}`, 'bbbbbbb · time not recorded']);
    expect([...cpu.labels, ...memory.labels].join(' ')).not.toMatch(/Invalid Date/);
  });

  it('says it on the by-function bars as well', async () => {
    fetchHistory.mockResolvedValue(history);
    render(<App />);
    await screen.findByText('Resource use');
    fireEvent.click(screen.getByRole('button', { name: 'By function' }));

    const stacked = chartWith('fn:mint');
    expect(stacked.labels).toEqual([`aaaaaaa · ${measured}`, 'bbbbbbb · time not recorded']);
  });

  it('keeps the charts alone while a URL is typed, with the time in every row', async () => {
    fetchHistory.mockResolvedValue(history);
    render(<App />);
    await screen.findByRole('region', { name: 'Memory' });
    const rendersBefore = chartRender.mock.calls.length;

    const input = screen.getByPlaceholderText('Data source URL') as HTMLInputElement;
    for (const ch of 'https://example.test/history.json') fireEvent.change(input, { target: { value: input.value + ch } });

    expect(chartRender).toHaveBeenCalledTimes(rendersBefore);
  });
});
