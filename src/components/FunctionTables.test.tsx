import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FunctionRow, FunctionSummary } from '../metrics';
import { FunctionHistoryTable, FunctionsTable } from './FunctionTables';

function row(cpu: number | null, change: number | null = null, overrides: Partial<FunctionRow> = {}): FunctionRow {
  return {
    commit: 'bbbbbbb',
    commitSha: 'bbbbbbb000000000000000000000000000000000',
    generatedAt: '2026-08-02T12:00:00Z',
    present: true,
    repeated: false,
    values: { cpu_instructions: cpu, read_bytes: null, write_bytes: null, read_entries: null, write_entries: null },
    changePct: { cpu_instructions: change, read_bytes: null, write_bytes: null, read_entries: null, write_entries: null },
    change: { cpu_instructions: null, read_bytes: null, write_bytes: null, read_entries: null, write_entries: null },
    base: { cpu_instructions: null, read_bytes: null, write_bytes: null, read_entries: null, write_entries: null },
    memory: null,
    memoryChangePct: null,
    pctOfNetworkCap: null,
    ...overrides,
  };
}

function summary(name: string, cpu: number | null, change: number | null = null, inLatestSnapshot = true): FunctionSummary {
  const latest = row(cpu, change);
  return { name, latest, inLatestSnapshot, recent: [latest], stability: { metric: 'cpu_instructions', measurements: 1, changes: 0, changedCount: 0, usualAbsPct: null, largestAbsPct: null, latest: null, enough: false } };
}

const TEST_CONTEXT = { source: 'https://example.test/history.json', network: 'testnet', commit: 'bbbbbbb', generatedAt: '2026-08-02T12:00:00Z' };

// The function names a table shows, in the order it shows them.
function shownNames(table: HTMLElement): (string | null)[] {
  return within(table).getAllByRole('row').slice(1).map(r => within(r).getByRole('rowheader').textContent);
}

function renderFunctions(summaries: FunctionSummary[], sourceKey = 'https://example.test/history.json') {
  return render(<FunctionsTable summaries={summaries} onSelect={vi.fn()} sourceKey={sourceKey} repo={null} context={TEST_CONTEXT} mode="percent" />);
}

const summaries = [
  summary('vault_deposit', 300, 50),
  summary('vault_withdraw', 100, -25),
  summary('token_mint', 0, 0),
  summary('unreported', null, null),
  summary('old_fn', 200, null, false),
];

describe('sorting the functions table', () => {
  beforeEach(() => window.localStorage.clear());

  it('sorts a column up, down and back to the original order, from real buttons', () => {
    renderFunctions(summaries);
    const table = screen.getByRole('table', { name: 'All functions' });
    const heading = () => within(table).getByRole('button', { name: /^CPU instructions/ });
    expect(shownNames(table)).toEqual(['vault_deposit', 'vault_withdraw', 'token_mint', 'unreported', 'old_fn']);

    fireEvent.click(heading());
    // A known 0 is a measurement; the unreported value stays last either way.
    expect(shownNames(table)).toEqual(['token_mint', 'vault_withdraw', 'old_fn', 'vault_deposit', 'unreported']);
    expect(heading().closest('th')).toHaveAttribute('aria-sort', 'ascending');

    fireEvent.click(heading());
    expect(shownNames(table)).toEqual(['vault_deposit', 'old_fn', 'vault_withdraw', 'token_mint', 'unreported']);
    expect(heading().closest('th')).toHaveAttribute('aria-sort', 'descending');

    fireEvent.click(heading());
    expect(shownNames(table)).toEqual(['vault_deposit', 'vault_withdraw', 'token_mint', 'unreported', 'old_fn']);
    expect(heading().closest('th')).not.toHaveAttribute('aria-sort');
  });

  it('sorts metric columns by value or by change', () => {
    renderFunctions(summaries);
    const table = screen.getByRole('table', { name: 'All functions' });
    fireEvent.click(within(table).getByRole('button', { name: /^CPU instructions/ }));
    fireEvent.click(within(table).getByRole('button', { name: /^CPU instructions/ }));

    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(screen.getByRole('button', { name: 'Change' })).toHaveAttribute('aria-pressed', 'true');
    // Biggest rise first; a change nobody measured is last, never 0%.
    expect(shownNames(table)).toEqual(['vault_deposit', 'token_mint', 'vault_withdraw', 'unreported', 'old_fn']);
  });

  it('sorts names naturally and adds a column on Shift-click', () => {
    renderFunctions([
      summary('fn10', 100, 10),
      summary('fn2', 100, 50),
      summary('gone', 100, 90, false),
    ]);
    const table = screen.getByRole('table', { name: 'All functions' });
    fireEvent.click(within(table).getByRole('button', { name: /^Function/ }));
    expect(shownNames(table)).toEqual(['fn2', 'fn10', 'gone']);

    // Status first, then the size of the CPU change within each status.
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    fireEvent.click(within(table).getByRole('button', { name: /^Measured at/ }));
    fireEvent.click(within(table).getByRole('button', { name: /^CPU instructions/ }), { shiftKey: true });
    fireEvent.click(within(table).getByRole('button', { name: /^CPU instructions/ }), { shiftKey: true });
    expect(shownNames(table)).toEqual(['fn2', 'fn10', 'gone']);
    expect(within(table).getByRole('button', { name: /sort column 2 of 2/ })).toBeInTheDocument();
  });

  it('offers the sort without the table headings, for a narrow screen', () => {
    renderFunctions(summaries);
    const select = screen.getByRole('combobox', { name: 'Sort by' });
    fireEvent.change(select, { target: { value: 'name:asc' } });
    expect(shownNames(screen.getByRole('table', { name: 'All functions' })))
      .toEqual(['old_fn', 'token_mint', 'unreported', 'vault_deposit', 'vault_withdraw']);
    fireEvent.change(select, { target: { value: '' } });
    expect(shownNames(screen.getByRole('table', { name: 'All functions' }))[0]).toBe('vault_deposit');
  });

  it('keeps the order when the table is left and returned to, per data source', () => {
    const { unmount } = renderFunctions(summaries);
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    fireEvent.click(within(screen.getByRole('table', { name: 'All functions' })).getByRole('button', { name: /^CPU instructions/ }));
    const sorted = shownNames(screen.getByRole('table', { name: 'All functions' }));
    // Opening a function unmounts this table; coming back mounts it again.
    unmount();

    const again = renderFunctions(summaries);
    expect(shownNames(screen.getByRole('table', { name: 'All functions' }))).toEqual(sorted);
    expect(screen.getByRole('button', { name: 'Change' })).toHaveAttribute('aria-pressed', 'true');
    again.unmount();

    renderFunctions(summaries, 'https://example.test/other.json');
    expect(shownNames(screen.getByRole('table', { name: 'All functions' }))[0]).toBe('vault_deposit');
    expect(screen.getByRole('button', { name: 'Value' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('sorts the rows inside each group', () => {
    renderFunctions(summaries);
    fireEvent.change(screen.getByLabelText(/Group by contract/i), { target: { value: '_' } });
    const vault = screen.getByRole('table', { name: 'Functions in vault' });
    expect(shownNames(vault)).toEqual(['vault_deposit', 'vault_withdraw']);
    fireEvent.click(within(vault).getByRole('button', { name: /^CPU instructions/ }));
    expect(shownNames(screen.getByRole('table', { name: 'Functions in vault' })))
      .toEqual(['vault_withdraw', 'vault_deposit']);
  });
});

describe('searching and filtering the functions table', () => {
  beforeEach(() => window.localStorage.clear());

  it('filters by name as it is typed and announces how many match', () => {
    renderFunctions(summaries);
    expect(screen.getByRole('status', { name: 'Matching functions' })).toHaveTextContent('Showing 5 of 5 functions');

    fireEvent.change(screen.getByLabelText('Search functions'), { target: { value: 'VAULT' } });
    expect(shownNames(screen.getByRole('table', { name: 'All functions' }))).toEqual(['vault_deposit', 'vault_withdraw']);
    const count = screen.getByRole('status', { name: 'Matching functions' });
    expect(count).toHaveTextContent('Showing 2 of 5 functions');
    expect(count).toHaveAttribute('aria-live', 'polite');
  });

  it('shows only the functions whose CPU rose, fell, or left the latest snapshot', () => {
    renderFunctions(summaries);
    const shown = () => shownNames(screen.getByRole('table', { name: 'All functions' }));

    fireEvent.click(screen.getByRole('button', { name: 'CPU rose' }));
    expect(screen.getByRole('button', { name: 'CPU rose' })).toHaveAttribute('aria-pressed', 'true');
    // Not the unchanged one, and not the ones whose change is unknown.
    expect(shown()).toEqual(['vault_deposit']);

    fireEvent.click(screen.getByRole('button', { name: 'CPU fell' }));
    expect(shown()).toEqual(['vault_withdraw']);

    fireEvent.click(screen.getByRole('button', { name: 'Not in latest snapshot' }));
    expect(shown()).toEqual(['old_fn']);

    // Selecting the active filter again turns it off.
    fireEvent.click(screen.getByRole('button', { name: 'Not in latest snapshot' }));
    expect(shown()).toHaveLength(5);
  });

  it('does not store the grouping of an address that may carry a token', () => {
    const { unmount } = renderFunctions(summaries, 'https://example.test/history.json?token=secret');
    fireEvent.change(screen.getByLabelText(/Group by contract/i), { target: { value: '_' } });
    expect(window.localStorage.length).toBe(0);
    unmount();
    renderFunctions(summaries);
    fireEvent.change(screen.getByLabelText(/Group by contract/i), { target: { value: '_' } });
    expect(window.localStorage.length).toBe(1);
  });

  it('combines the search with a quick filter and counts the groups it leaves', () => {
    renderFunctions(summaries);
    fireEvent.change(screen.getByLabelText(/Group by contract/i), { target: { value: '_' } });
    fireEvent.change(screen.getByLabelText('Search functions'), { target: { value: 'vault' } });
    fireEvent.click(screen.getByRole('button', { name: 'CPU fell' }));
    expect(screen.getByText(/1 function · Largest change: vault_withdraw/)).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Functions in token' })).not.toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Matching functions' })).toHaveTextContent('Showing 1 of 5 functions');
  });

  it('says when nothing matches and clears the whole filter', () => {
    renderFunctions(summaries);
    fireEvent.change(screen.getByLabelText('Search functions'), { target: { value: 'vault' } });
    fireEvent.click(screen.getByRole('button', { name: 'Not in latest snapshot' }));
    expect(screen.getByText('No functions match this filter.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Matching functions' })).toHaveTextContent('Showing 0 of 5 functions');

    fireEvent.click(screen.getByRole('button', { name: 'Clear filter' }));
    expect(screen.getByLabelText('Search functions')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Not in latest snapshot' })).toHaveAttribute('aria-pressed', 'false');
    expect(shownNames(screen.getByRole('table', { name: 'All functions' }))).toHaveLength(5);
  });
});

describe('sorting a function history', () => {
  // Oldest first, as functionHistory gives them, with a gap in the middle.
  const rows = [
    row(100, null, { commit: 'aaaaaaa', generatedAt: '2026-08-01T12:00:00Z' }),
    row(null, null, { commit: 'bbbbbbb', generatedAt: '2026-08-02T12:00:00Z', present: false }),
    row(0, -100, { commit: 'ccccccc', generatedAt: '2026-08-03T12:00:00Z' }),
    row(300, null, { commit: 'ddddddd', generatedAt: '2026-08-04T12:00:00Z' }),
  ];

  it('opens newest first, sorts by a column, and returns to newest first', () => {
    render(<FunctionHistoryTable name="mint" rows={rows} onBack={vi.fn()} context={TEST_CONTEXT} repo={null} highlightedIndex={null} pinnedIndex={null} onOpen={vi.fn()} mode="percent" />);
    const table = screen.getByRole('table');
    const heading = () => within(table).getByRole('button', { name: /^CPU instructions/ });
    expect(screen.getByText(/Newest first\./)).toBeInTheDocument();
    expect(shownNames(table)).toEqual(['ddddddd', 'ccccccc', 'bbbbbbb', 'aaaaaaa']);

    fireEvent.click(heading());
    // The measured 0 first, the snapshot without the function last.
    expect(shownNames(table)).toEqual(['ccccccc', 'aaaaaaa', 'ddddddd', 'bbbbbbb']);
    expect(heading().closest('th')).toHaveAttribute('aria-sort', 'ascending');
    expect(screen.queryByText(/Newest first\./)).not.toBeInTheDocument();

    fireEvent.click(heading());
    expect(shownNames(table)).toEqual(['ddddddd', 'aaaaaaa', 'ccccccc', 'bbbbbbb']);

    fireEvent.click(heading());
    expect(shownNames(table)).toEqual(['ddddddd', 'ccccccc', 'bbbbbbb', 'aaaaaaa']);
  });

  it('sorts by time and by change, including from the narrow-screen control', () => {
    render(<FunctionHistoryTable name="mint" rows={rows} onBack={vi.fn()} context={TEST_CONTEXT} repo={null} highlightedIndex={null} pinnedIndex={null} onOpen={vi.fn()} mode="percent" />);
    const table = screen.getByRole('table');
    fireEvent.click(within(table).getByRole('button', { name: /^Generated/ }));
    expect(shownNames(table)).toEqual(['aaaaaaa', 'bbbbbbb', 'ccccccc', 'ddddddd']);

    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Sort mint history by' }), {
      target: { value: 'cpu_instructions:asc' },
    });
    // Only one change is known; the rest keep newest-first order behind it.
    expect(shownNames(table)).toEqual(['ccccccc', 'ddddddd', 'bbbbbbb', 'aaaaaaa']);
  });
});
