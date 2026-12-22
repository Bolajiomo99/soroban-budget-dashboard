import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import * as api from './api';
import type { Snapshot } from './api';

vi.mock('./api', async () => {
  const actual = await vi.importActual<typeof import('./api')>('./api');
  return { ...actual, fetchSnapshotHistory: vi.fn(), githubFetchInfo: vi.fn(() => null) };
});
globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

// jsdom has no layout to scroll.
Element.prototype.scrollIntoView = vi.fn();

// One snapshot per entry: the CPU instructions of each function.
function show(...rows: Record<string, number>[]) {
  const snapshots: Snapshot[] = rows.map((row, i) => ({
    schema_version: '2.0', network: 'testnet', generated_at: `2026-12-0${i + 1}T12:00:00Z`, commit_sha: `c${i}`,
    functions: Object.entries(row).map(([name, cpu]) => ({
      name, fixture_id: name, cpu_instructions: cpu, memory_bytes: null, read_bytes: 200, write_bytes: 80, pct_of_network_cap: 1,
    })),
  }));
  vi.mocked(api.fetchSnapshotHistory).mockResolvedValue({ snapshots });
  render(<App />);
}

describe('falls on the page', () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(cleanup);

  it('shows a fall alone on the card, with a sign and the warning about its meaning', async () => {
    show({ mint: 1000 }, { mint: 600 });
    const card = await screen.findByRole('region', { name: 'Cost fell' });
    expect(card).toHaveTextContent('▼ mint CPU instructions 1,000 → 600 (-40%)');
    expect(card).toHaveTextContent('A fall can also mean that the function does less than before');
    expect(screen.getByText('Clear')).toBeInTheDocument();
    expect(within(card).getByRole('heading')).toHaveClass('text-sm');
  });

  it('keeps a regression first and larger when both happen', async () => {
    show({ mint: 1000, burn: 1000 }, { mint: 600, burn: 2000 });
    const card = await screen.findByRole('region', { name: 'Cost fell' });
    const regression = screen.getByText('Regression Detected');
    expect(regression.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(regression).toHaveClass('text-xl');
    expect(within(card).getByRole('heading')).toHaveClass('text-[10px]');
    expect(card).not.toHaveTextContent('burn');
  });

  it('says nothing about a removed function', async () => {
    show({ mint: 1000, burn: 1000 }, { mint: 1000 });
    expect(await screen.findByText('Clear')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Cost fell' })).not.toBeInTheDocument();
    expect(screen.getByText('No metric fell by more than 10% in this history.')).toBeInTheDocument();
  });

  it('calls a fall after a rise a return to normal, in the card and in the list', async () => {
    show({ mint: 1000 }, { mint: 2000 }, { mint: 1000 });
    const card = await screen.findByRole('region', { name: 'Cost fell' });
    expect(within(card).getByRole('heading')).toHaveTextContent('Back to normal');
    expect(card).toHaveTextContent('A return to normal: it was 1,000 at c0, before it rose.');
    expect(screen.getByRole('region', { name: 'Largest falls' })).toHaveTextContent('A return to normal: it was 1,000 at c0');
  });

  it('lists the falls of the whole history, marks an undone one, and opens the function', async () => {
    show({ mint: 1000 }, { mint: 500 }, { mint: 1000 });
    const list = await screen.findByRole('region', { name: 'Largest falls' });
    const row = within(list).getAllByRole('row')[1];
    expect(row).toHaveTextContent('c1mintCPU instructions1,000500▼ -50%Lower than before↑ Undone at c2');
    fireEvent.click(within(list).getByRole('button', { name: 'Show history of mint at commit c1' }));
    expect(await screen.findByRole('region', { name: 'History of mint' })).toBeInTheDocument();
  });

  it('puts steady falls after the alerts, and does not count them as one', async () => {
    show({ mint: 1000 }, { mint: 950 }, { mint: 920 }, { mint: 880 });
    const alerts = await screen.findByRole('region', { name: 'Trend alerts' });
    expect(alerts).toHaveTextContent('No function is trending toward a cap');
    expect(alerts).not.toHaveClass('border-alert');
    expect(within(alerts).getByRole('region', { name: 'Steady falls' })).toHaveTextContent('CPU instructions fell in each of the last 3 measurements, -12% in total.');
  });
});
