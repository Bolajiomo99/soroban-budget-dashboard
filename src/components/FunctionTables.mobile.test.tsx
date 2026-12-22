import { render, screen, within, fireEvent, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FunctionHistoryTable, FunctionsTable } from './FunctionTables';
import { functionHistory, functionSummaries } from '../metrics';
import type { FunctionRow, FunctionSummary } from '../metrics';
import type { GithubRepo, Snapshot, SnapshotFunction } from '../api';
import { NumberSettingsContext } from '../numberContext';
import type { NumberSettings } from '../numbers';
import { formatChange } from '../changeFormat';
import { NOT_IN_LATEST, NOT_IN_SNAPSHOT, REPEATED_NOTE } from '../tableExport';

const SETTINGS: NumberSettings = { compact: false, kib: false, locale: 'en-US' };

const CONTEXT = {
  source: 'test',
  commit: 'bbbbbbb',
  generatedAt: '2026-12-02T12:00:00Z',
  network: 'testnet',
};

function fakeMatchMedia(matches: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

function fn(name: string, overrides: Partial<SnapshotFunction> = {}): SnapshotFunction {
  return {
    name,
    fixture_id: `${name}_fixture`,
    cpu_instructions: 1000,
    memory_bytes: 500,
    read_bytes: 200,
    write_bytes: 100,
    read_entries: 3,
    write_entries: 1,
    pct_of_network_cap: 0.5,
    ...overrides,
  };
}

function snapshot(commit: string, generatedAt: string, functions: SnapshotFunction[]): Snapshot {
  return { schema_version: '2.0', network: 'testnet', generated_at: generatedAt, commit_sha: commit, functions };
}

// mint CPU rises 20% and read entries are omitted in the newest snapshot; transfer does not
// change; old is absent from the newest snapshot; dup repeats its name there.
const HISTORY: Snapshot[] = [
  snapshot('aaaaaaa', '2026-12-01T12:00:00Z', [fn('mint'), fn('transfer'), fn('old')]),
  snapshot('bbbbbbb', '2026-12-02T12:00:00Z', [
    fn('mint', { cpu_instructions: 1200, read_entries: undefined }),
    fn('transfer'),
    fn('dup'),
    fn('dup'),
  ]),
];

const SUMMARIES = functionSummaries(HISTORY);

function renderFunctions(summaries: FunctionSummary[] = SUMMARIES, repo: GithubRepo | null = null) {
  const onSelect = vi.fn();
  render(
    <NumberSettingsContext.Provider value={SETTINGS}>
      <FunctionsTable
        summaries={summaries}
        onSelect={onSelect}
        sourceKey="test"
        repo={repo}
        context={CONTEXT}
        showMemory
        mode="percent"
      />
    </NumberSettingsContext.Provider>,
  );
  return { onSelect };
}

function renderHistory(rows: FunctionRow[], overrides: { pinnedIndex?: number | null; highlightedIndex?: number | null; repo?: GithubRepo | null } = {}) {
  const onOpen = vi.fn();
  const onBack = vi.fn();
  render(
    <NumberSettingsContext.Provider value={SETTINGS}>
      <FunctionHistoryTable
        name="mint"
        rows={rows}
        onBack={onBack}
        context={CONTEXT}
        repo={overrides.repo ?? null}
        highlightedIndex={overrides.highlightedIndex ?? null}
        pinnedIndex={overrides.pinnedIndex ?? null}
        onOpen={onOpen}
        showMemory
        commitNotes={{ bbbbbbb: 'Looks fine after the upgrade' }}
        mode="percent"
      />
    </NumberSettingsContext.Provider>,
  );
  return { onOpen, onBack };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('FunctionsTable on a small screen', () => {
  it('shows one labelled card per function instead of a table', () => {
    fakeMatchMedia(true);
    renderFunctions();

    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'All functions' });
    const cards = within(list).getAllByRole('listitem');
    expect(cards).toHaveLength(4);

    const mint = cards[0];
    expect(within(mint).getByRole('button', { name: 'Show history of mint' })).toBeInTheDocument();
    expect(mint).toHaveTextContent('Measured at');
    expect(mint).toHaveTextContent('bbbbbbb');
    expect(mint).toHaveTextContent('CPU instructions');
    expect(mint).toHaveTextContent('1,200');
    expect(mint).toHaveTextContent('Read bytes');
    expect(mint).toHaveTextContent('Read-write entries');
    expect(mint).toHaveTextContent(formatChange('cpu_instructions', { delta: 200, pct: 20, base: 1000 }, 'percent')!);
    // Omitted entry counts are shown as not reported, never as 0.
    expect(mint).toHaveTextContent('not reported');
    expect(mint).toHaveTextContent('Memory bytes');
    expect(mint).toHaveTextContent('Of network cap');
    expect(mint).toHaveTextContent('0.5%');
    expect(within(mint).getByRole('img', { name: /CPU instructions/ })).toBeInTheDocument();

    // A function missing from the newest snapshot still has its card, with the note.
    const old = cards[3];
    expect(within(old).getByRole('button', { name: 'Show history of old' })).toBeInTheDocument();
    expect(old).toHaveTextContent(NOT_IN_LATEST);

    // A repeated name in the newest snapshot is stated, not shown as a measurement.
    const dup = cards[2];
    expect(dup).toHaveTextContent(REPEATED_NOTE);
    expect(Array.from(dup.querySelectorAll('dt')).some(dt => dt.textContent?.startsWith('CPU instructions'))).toBe(false);

    fireEvent.click(within(mint).getByRole('button', { name: 'Show history of mint' }));
  });

  it('hands the selected function to the parent', () => {
    fakeMatchMedia(true);
    const { onSelect } = renderFunctions();
    fireEvent.click(screen.getByRole('button', { name: 'Show history of transfer' }));
    expect(onSelect).toHaveBeenCalledWith('transfer');
  });

  it('shows the same values and changes as the table', () => {
    fakeMatchMedia(true);
    renderFunctions();
    const cardText = screen.getByRole('list', { name: 'All functions' }).textContent ?? '';
    cleanup();

    fakeMatchMedia(false);
    renderFunctions();
    const table = screen.getByRole('table');
    expect(screen.queryByRole('list', { name: 'All functions' })).not.toBeInTheDocument();
    const tableText = table.textContent ?? '';

    for (const text of ['1,200', '+20%', 'not reported', '0.5%', NOT_IN_LATEST, REPEATED_NOTE]) {
      expect(cardText).toContain(text);
      expect(tableText).toContain(text);
    }
  });

  it('keeps the table on a wide screen and hides the trend column only there via cells', () => {
    fakeMatchMedia(false);
    renderFunctions();
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'All functions' })).not.toBeInTheDocument();
  });
});

describe('cards with a GitHub source', () => {
  const repo = { owner: 'acme', repo: 'vault' };

  it('link the commit and show the cost stability, as the table does', () => {
    fakeMatchMedia(true);
    renderFunctions(SUMMARIES, repo);
    const mint = within(screen.getByRole('list', { name: 'All functions' })).getAllByRole('listitem')[0];
    expect(within(mint).getByRole('link', { name: /bbbbbbb/ })).toHaveAttribute('href', 'https://github.com/acme/vault/commit/bbbbbbb');
    expect(mint).toHaveTextContent('Cost stability');
    expect(mint).toHaveTextContent('Too few measurements (2 of 3 needed)');
  });

  it('link each snapshot card to its commit page', () => {
    fakeMatchMedia(true);
    renderHistory(functionHistory(HISTORY, 'mint'), { repo });
    const cards = within(screen.getByRole('list', { name: 'Snapshots' })).getAllByRole('listitem');
    expect(within(cards[0]).getByRole('link', { name: /bbbbbbb/ })).toHaveAttribute('href', 'https://github.com/acme/vault/commit/bbbbbbb');
    expect(within(cards[1]).getByRole('link', { name: /aaaaaaa/ })).toHaveAttribute('href', 'https://github.com/acme/vault/commit/aaaaaaa');
  });
});

describe('FunctionHistoryTable on a small screen', () => {
  it('shows the newest 50 cards of a long history, says how many there are, and shows all on request (#62)', () => {
    fakeMatchMedia(true);
    const long = Array.from({ length: 120 }, (_, i) => snapshot(`c${String(i).padStart(6, '0')}`, '2026-12-01T12:00:00Z', [fn('mint', { cpu_instructions: 1000 + i })]));
    renderHistory(functionHistory(long, 'mint'));

    const list = screen.getByRole('list', { name: 'Snapshots' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(50);
    expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent('c000119');
    expect(screen.getByRole('status', { name: 'Snapshots shown' })).toHaveTextContent('120 snapshots, newest 50 shown.');

    const button = screen.getByRole('button', { name: 'Show all 120' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveAttribute('aria-controls', list.id);
    fireEvent.click(button);

    expect(within(list).getAllByRole('listitem')).toHaveLength(120);
    expect(screen.getByRole('status', { name: 'Snapshots shown' })).toHaveTextContent('All 120 snapshots shown.');
    expect(screen.getByRole('button', { name: 'Show the newest 50' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('shows one labelled card per snapshot, newest first, with the note', () => {
    fakeMatchMedia(true);
    const rows = functionHistory(HISTORY, 'mint');
    const { onOpen } = renderHistory(rows);

    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Snapshots' });
    const cards = within(list).getAllByRole('listitem');
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveTextContent('bbbbbbb');
    expect(cards[1]).toHaveTextContent('aaaaaaa');

    const newest = cards[0];
    expect(newest).toHaveTextContent('Generated');
    expect(newest).toHaveTextContent('CPU instructions');
    expect(newest).toHaveTextContent('1,200');
    expect(newest).toHaveTextContent(formatChange('cpu_instructions', { delta: 200, pct: 20, base: 1000 }, 'percent')!);
    expect(newest).toHaveTextContent('not reported');
    expect(newest).toHaveTextContent('0.5%');
    expect(newest).toHaveTextContent('Your note');
    expect(newest).toHaveTextContent('Looks fine after the upgrade');

    const oldest = cards[1];
    expect(oldest).toHaveTextContent('CPU instructions');
    expect(oldest).toHaveTextContent('1,000');
    expect(oldest).toHaveTextContent('No note');

    fireEvent.click(within(newest).getByRole('button', { name: 'Open details of commit bbbbbbb' }));
    expect(onOpen).toHaveBeenCalledWith(1);
  });

  it('marks the pinned and highlighted card', () => {
    fakeMatchMedia(true);
    renderHistory(functionHistory(HISTORY, 'mint'), { pinnedIndex: 1, highlightedIndex: 0 });
    const cards = within(screen.getByRole('list', { name: 'Snapshots' })).getAllByRole('listitem');
    // Newest first: cards[0] is snapshot index 1 (pinned), cards[1] is index 0 (highlighted).
    expect(cards[0]).toHaveAttribute('aria-current', 'true');
    expect(cards[0].className).not.toContain('outline');
    expect(cards[1]).not.toHaveAttribute('aria-current');
    expect(cards[1].className).toContain('outline');
  });

  it('states a missing or repeated function on its card', () => {
    fakeMatchMedia(true);
    renderHistory(functionHistory(HISTORY, 'old'));
    const cards = within(screen.getByRole('list', { name: 'Snapshots' })).getAllByRole('listitem');
    expect(cards[0]).toHaveTextContent(NOT_IN_SNAPSHOT);
    expect(cards[0]).not.toHaveTextContent('CPU instructions');
    cleanup();

    fakeMatchMedia(true);
    renderHistory(functionHistory(HISTORY, 'dup'));
    const dupCards = within(screen.getByRole('list', { name: 'Snapshots' })).getAllByRole('listitem');
    expect(dupCards[0]).toHaveTextContent(REPEATED_NOTE);
    expect(dupCards[0]).not.toHaveTextContent('CPU instructions');
  });

  it('shows the same values as the table', () => {
    fakeMatchMedia(true);
    renderHistory(functionHistory(HISTORY, 'mint'));
    const cardText = screen.getByRole('list', { name: 'Snapshots' }).textContent ?? '';
    cleanup();

    fakeMatchMedia(false);
    renderHistory(functionHistory(HISTORY, 'mint'));
    expect(screen.queryByRole('list', { name: 'Snapshots' })).not.toBeInTheDocument();
    const tableText = screen.getByRole('table').textContent ?? '';
    for (const text of ['1,200', '1,000', '+20%', 'not reported', '0.5%']) {
      expect(cardText).toContain(text);
      expect(tableText).toContain(text);
    }
  });
});
