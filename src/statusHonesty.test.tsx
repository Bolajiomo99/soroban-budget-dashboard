import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import * as api from './api';
import type { Snapshot, SnapshotFunction, SnapshotHistory } from './api';

vi.mock('./api', async () => {
  const actual = await vi.importActual<typeof import('./api')>('./api');
  return {
    ...actual,
    fetchSnapshotHistory: vi.fn(),
    githubFetchInfo: vi.fn(() => null),
  };
});

const fetchHistory = vi.mocked(api.fetchSnapshotHistory);

function fn(name: string, cpu: number): SnapshotFunction {
  return { name, fixture_id: `${name}_fixture`, cpu_instructions: cpu, memory_bytes: 0, read_bytes: 0, write_bytes: 0, pct_of_network_cap: 0 };
}

function snapshot(commit: string, generatedAt: string, functions: SnapshotFunction[]): Snapshot {
  return { schema_version: '1.0', network: 'testnet', generated_at: generatedAt, commit_sha: commit, functions };
}

describe('status cards and empty states are honest', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  it('shows not recorded instead of Invalid Date or a blank commit', async () => {
    const history: SnapshotHistory = { snapshots: [snapshot('', '', [fn('mint', 100)])] };
    fetchHistory.mockResolvedValue(history);

    render(<App />);

    expect(await screen.findByText('Resource use')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Latest commit' }).parentElement?.parentElement).toHaveTextContent('not recorded');
    expect(document.body.textContent).not.toContain('Invalid Date');
  });

  it('distinguishes an empty loaded history from no source', async () => {
    fetchHistory.mockResolvedValue({ snapshots: [] });
    render(<App />);

    expect(await screen.findByText('No snapshots')).toBeInTheDocument();
    expect(screen.getByText('Connect a valid source to initialize visualizer.')).toBeInTheDocument();
  });

  it('explains an applied source with zero snapshots', async () => {
    fetchHistory.mockImplementation(async (source?: string) => {
      if (!source) return { snapshots: [snapshot('abc1234', '2026-08-01T12:00:00Z', [fn('mint', 100)])] };
      return { snapshots: [] };
    });

    render(<App />);
    expect(await screen.findByText('Resource use')).toBeInTheDocument();

    fetchHistory.mockResolvedValue({ snapshots: [] });
    const input = screen.getByRole('combobox', { name: /Data source URL/i });
    fireEvent.change(input, { target: { value: 'https://example.test/history.json' } });
    fireEvent.click(screen.getByRole('button', { name: /Refresh Data/i }));

    expect(await screen.findByText('No snapshots in this history')).toBeInTheDocument();
    expect(screen.getAllByText(/history-branch/i).length).toBeGreaterThan(0);
  });
});
