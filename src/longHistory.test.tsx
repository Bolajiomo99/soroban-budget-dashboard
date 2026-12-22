// A full-length history (#62): the history table draws the newest 50 rows and states the total,
// and charts with more than 60 points draw no dot per snapshot but keep every mark that matters.
import { cloneElement, isValidElement } from 'react';
import type { ComponentProps } from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import App from './App';
import * as api from './api';
import type { Snapshot, SnapshotFunction, SnapshotHistory } from './api';

// The page loads its history through api.fetchSnapshotHistory, which each test sets.
vi.mock('./api', async () => {
  const actual = await vi.importActual<typeof import('./api')>('./api');
  return {
    ...actual,
    fetchSnapshotHistory: vi.fn(),
    githubFetchInfo: vi.fn(() => null),
  };
});

// As in App.test.tsx: counts chart renders, and with drawCharts.drawn gives each chart a fixed
// size, since jsdom has no layout and ResponsiveContainer would measure 0x0 and draw nothing.
const chartRender = vi.hoisted(() => vi.fn());
const drawCharts = vi.hoisted(() => ({ drawn: false }));
vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts');
  const CountedResponsiveContainer = (props: ComponentProps<typeof actual.ResponsiveContainer>) => {
    chartRender();
    if (drawCharts.drawn && isValidElement<{ width?: number; height?: number }>(props.children)) {
      return cloneElement(props.children, { width: 800, height: 300 });
    }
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

describe('a long history (#62)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  const commitOf = (i: number) => `c${String(i).padStart(6, '0')}`;
  // count snapshots of mint, one commit each; cpu(i) is its CPU, or null to leave mint out.
  function longHistory(count: number, cpu: (i: number) => number | null = () => 100): SnapshotHistory {
    return {
      snapshots: Array.from({ length: count }, (_, i) => {
        const value = cpu(i);
        return snapshot(commitOf(i), value === null ? [fn('burn', 10)] : [fn('mint', value), fn('burn', 10)]);
      }),
    };
  }

  async function openMint(history: SnapshotHistory) {
    fetchHistory.mockResolvedValue(history);
    render(<App />);
    await screen.findByText('Resource use');
    fireEvent.click(screen.getByRole('checkbox', { name: 'mint' }));
    return screen.getByRole('region', { name: 'History of mint' });
  }

  const bodyRows = (region: HTMLElement) => region.querySelectorAll('tbody tr');

  it('draws the newest 50 history rows, states the total, and draws all on request', async () => {
    const region = await openMint(longHistory(200));

    expect(bodyRows(region)).toHaveLength(50);
    expect(bodyRows(region)[0]).toHaveTextContent(commitOf(199));
    expect(bodyRows(region)[49]).toHaveTextContent(commitOf(150));
    expect(region).not.toHaveTextContent(commitOf(149));
    const status = within(region).getByRole('status', { name: 'Snapshots shown' });
    expect(status).toHaveTextContent('200 snapshots, newest 50 shown.');

    const showAll = within(region).getByRole('button', { name: 'Show all 200' });
    expect(showAll).toHaveAttribute('aria-expanded', 'false');
    expect(showAll).toHaveAttribute('aria-controls', within(region).getByRole('table').id);
    fireEvent.click(showAll);

    expect(bodyRows(region)).toHaveLength(200);
    expect(bodyRows(region)[199]).toHaveTextContent(commitOf(0));
    expect(status).toHaveTextContent('All 200 snapshots shown.');
    fireEvent.click(within(region).getByRole('button', { name: 'Show the newest 50' }));
    expect(bodyRows(region)).toHaveLength(50);
  });

  it('says "the first 50 in this order" when the rows are sorted', async () => {
    const region = await openMint(longHistory(200, i => 100 + i));

    fireEvent.change(within(region).getByLabelText('Sort mint history by'), { target: { value: 'cpu_instructions:asc' } });

    expect(within(region).getByRole('status', { name: 'Snapshots shown' })).toHaveTextContent('200 snapshots, the first 50 in this order shown.');
    expect(bodyRows(region)[0]).toHaveTextContent(commitOf(0));
    expect(bodyRows(region)).toHaveLength(50);
    expect(within(region).getByRole('button', { name: 'Show all 200' })).toBeInTheDocument();
  });

  it('draws every row, with no disclosure, up to 50 snapshots', async () => {
    const region = await openMint(longHistory(50));

    expect(bodyRows(region)).toHaveLength(50);
    expect(within(region).queryByRole('status', { name: 'Snapshots shown' })).not.toBeInTheDocument();
    expect(within(region).queryByRole('button', { name: /^Show all/ })).not.toBeInTheDocument();
  });

  describe('dots on the charts', () => {
    beforeEach(() => { drawCharts.drawn = true; });
    afterEach(() => { drawCharts.drawn = false; });

    // Circles inside the chart only; the help icon in the heading is an SVG with a circle too.
    const cpuCircles = () => screen.getByRole('region', { name: 'CPU instructions' }).querySelectorAll('svg.recharts-surface circle');
    const cpuMarkers = () => within(screen.getByRole('region', { name: 'CPU instructions' })).queryAllByTestId('regression-marker');
    // mint is left out of snapshots 9 and 11, so snapshot 10 is a lone value between gaps, and rises
    // 25% at snapshot 40.
    const cpu = (i: number) => (i === 9 || i === 11 ? null : i >= 40 ? 125 : 100);

    it('leaves out the dot per snapshot past 60, but keeps a regression diamond and a lone value', async () => {
      await openMint(longHistory(70, cpu));

      expect(cpuMarkers()).toHaveLength(1);
      // Only the lone value keeps a plain dot; the other 67 measurements are on the line.
      expect(cpuCircles()).toHaveLength(1);
      expect(screen.getByRole('note', { name: 'Dots on the charts' })).toHaveTextContent('70 snapshots are shown, more than 60, so the lines have no dot for each snapshot.');
    });

    it('draws a dot for each measurement up to 60 snapshots', async () => {
      await openMint(longHistory(60, cpu));

      expect(cpuMarkers()).toHaveLength(1);
      // 58 measurements, one of them drawn as the diamond.
      expect(cpuCircles()).toHaveLength(57);
      expect(screen.queryByRole('note', { name: 'Dots on the charts' })).not.toBeInTheDocument();
    });
  });

  it('keeps the charts alone while a URL is typed over a full history', async () => {
    fetchHistory.mockResolvedValue(longHistory(200));
    render(<App />);
    await screen.findByText('Resource use');
    const rendersBefore = chartRender.mock.calls.length;

    const input = screen.getByPlaceholderText('Data source URL') as HTMLInputElement;
    for (const ch of 'https://example.test/history.json') fireEvent.change(input, { target: { value: input.value + ch } });

    expect(chartRender).toHaveBeenCalledTimes(rendersBefore);
  });
});
