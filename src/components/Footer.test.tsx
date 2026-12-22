import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { REQUESTS } from '../requests';
import { privacyEn } from '../i18n/privacy';

globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const panel = () => within(document.getElementById('privacy') as HTMLElement);
const details = () => document.querySelector('#privacy details') as HTMLDetailsElement;

describe('the privacy panel', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.location.hash = '';
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.location.hash = '';
  });

  it('is closed at first, and opens from its link and from the address', async () => {
    render(<App />);
    expect(details().open).toBe(false);
    fireEvent.click(panel().getByRole('link', { name: 'Privacy' }));
    expect(details().open).toBe(true);
    cleanup();
    window.location.hash = '#privacy';
    render(<App />);
    expect(details().open).toBe(true);
    await screen.findByRole('note', { name: 'Sample data' });
  });

  it('lists every request with its purpose and what the host sees', () => {
    window.location.hash = '#privacy';
    render(<App />);
    const texts = privacyEn as Record<string, string>;
    for (const { id } of REQUESTS) {
      expect(panel().getByText(texts[`privacy.${id}.name`])).toBeInTheDocument();
      expect(panel().getByText(texts[`privacy.${id}.when`])).toBeInTheDocument();
      expect(panel().getByText(text => text.startsWith(texts[`privacy.${id}.sees`]))).toBeInTheDocument();
    }
    expect(panel().getByRole('link', { name: "Vercel's privacy policy" })).toHaveAttribute('href', 'https://vercel.com/legal/privacy-policy');
    expect(panel().getByRole('link', { name: 'Earlier versions' })).toBeInTheDocument();
    expect(panel().getByText('Nothing is stored now.')).toBeInTheDocument();
  });

  it('deletes everything stored, says what it was, and does not bring it back', async () => {
    window.localStorage.setItem('budgetgate.recentDataSources.v1', '["https://example.com/history.json"]');
    window.localStorage.setItem('budgetgate.language.v1', 'en');
    window.localStorage.setItem('soroban-budget-dashboard:commit-notes:sample-data', '{"a1b2c3d":"mine"}');
    window.location.hash = '#privacy';
    render(<App />);
    await screen.findByRole('note', { name: 'Sample data' });
    fireEvent.click(panel().getByRole('button', { name: 'Delete everything stored' }));
    const result = await panel().findByRole('status');
    expect(result).toHaveTextContent('Deleted from this browser:recent addressesnotes on commitslanguage');
    expect(result).toHaveFocus();
    await screen.findByRole('note', { name: 'Sample data' });
    expect(window.localStorage.length).toBe(0);
    // A setting changed afterwards saves only itself.
    fireEvent.click(screen.getByRole('button', { name: /^Light/ }));
    await waitFor(() => expect(window.localStorage.length).toBe(1));
  });

  it('says so when the browser does not allow the deletion', () => {
    window.localStorage.setItem('budgetgate.theme', 'light');
    window.location.hash = '#privacy';
    render(<App />);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('blocked'); });
    fireEvent.click(panel().getByRole('button', { name: 'Delete everything stored' }));
    expect(panel().getByRole('alert')).toHaveTextContent('The browser did not allow the deletion.');
  });
});
