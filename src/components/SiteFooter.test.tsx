import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import NewVersionNotice from './NewVersionNotice';
import SiteFooter from './SiteFooter';

const COMMIT = 'abcdef1234567890abcdef1234567890abcdef12';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('SiteFooter', () => {
  it('is a landmark that links the version to its commit and says the status', () => {
    render(<SiteFooter source="sample" commit={COMMIT} />);
    const footer = screen.getByRole('contentinfo');
    expect(within(footer).getByRole('link', { name: 'abcdef1' })).toHaveAttribute('href', `https://github.com/BudgetGate/soroban-budget-dashboard/commit/${COMMIT}`);
    expect(footer).toHaveTextContent('it is not audited and not production-ready');
    for (const name of ['Documentation', 'Source code', 'Issue forms', 'Questions and discussions', 'Changelog', 'MIT License', 'soroban-budget-core', 'soroban-budget-action', 'docs']) {
      expect(within(footer).getByRole('link', { name })).toHaveAttribute('href', expect.stringMatching(/^https:\/\//));
    }
  });

  it('says that the version is unknown without Git information', () => {
    render(<SiteFooter source="sample" commit={null} />);
    expect(screen.getByText(/unknown \(built without Git information\)/, { selector: 'p' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /unknown/ })).not.toBeInTheDocument();
  });

  it('shows what a report will say before it links to the form', () => {
    render(<SiteFooter source="github" commit={COMMIT} />);
    expect(screen.queryByRole('link', { name: 'Open the bug form on GitHub' })).not.toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Report a problem' });
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    const url = new URL(screen.getByRole('link', { name: 'Open the bug form on GitHub' }).getAttribute('href') ?? '');
    for (const key of ['version', 'browser', 'source-kind', 'where-seen']) {
      const value = url.searchParams.get(key);
      expect(value).toBeTruthy();
      expect(screen.getByText(value ?? '', { selector: 'dd' })).toBeVisible();
    }
    expect(url.searchParams.get('version')).toBe(COMMIT);
  });
});

describe('NewVersionNotice', () => {
  const answer = (body: unknown, ok = true) => vi.fn(async () => ({ ok, json: async () => body }));
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const wait = (minutes: number) => act(() => vi.advanceTimersByTimeAsync(minutes * 60_000));

  it('offers to load a newer version, and can be put away', async () => {
    const fetchVersion = answer({ commit: 'new' });
    vi.stubGlobal('fetch', fetchVersion);
    const onReload = vi.fn();
    render(<NewVersionNotice commit={COMMIT} onReload={onReload} />);
    expect(fetchVersion).not.toHaveBeenCalled();
    await wait(16);
    expect(fetchVersion).toHaveBeenCalledWith('/version.json', { cache: 'no-store' });
    expect(screen.getByRole('status')).toHaveTextContent('A newer version');
    fireEvent.click(screen.getByRole('button', { name: 'Load it' }));
    expect(onReload).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('asks when the reader comes back to the tab, but not at every switch', async () => {
    const fetchVersion = answer({ commit: COMMIT });
    vi.stubGlobal('fetch', fetchVersion);
    render(<NewVersionNotice commit={COMMIT} />);
    await wait(2);
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(fetchVersion).toHaveBeenCalledOnce();
  });

  it.each([
    ['the same version', answer({ commit: COMMIT })],
    ['no version file', answer(null, false)],
    ['an answer without a commit', answer({ other: 1 })],
    ['no connection', vi.fn(async () => { throw new TypeError('Failed to fetch'); })],
  ])('says nothing for %s', async (_name, fetchVersion) => {
    vi.stubGlobal('fetch', fetchVersion);
    render(<NewVersionNotice commit={COMMIT} />);
    await wait(16);
    expect(fetchVersion).toHaveBeenCalled();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('never asks when the page does not know its own version', async () => {
    const fetchVersion = answer({ commit: 'new' });
    vi.stubGlobal('fetch', fetchVersion);
    render(<NewVersionNotice commit={null} />);
    await wait(60);
    expect(fetchVersion).not.toHaveBeenCalled();
  });
});
