import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NewsEntry } from '../newsEntry';
import { NEWS_STORAGE_KEY } from '../whatsNew';
import WhatsNew from './WhatsNew';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('WhatsNew', () => {
  const old: NewsEntry = { date: '2026-12-01', kind: 'Fixed', text: 'Old entry.', pr: 1 };
  const next: NewsEntry = { date: '2026-12-02', kind: 'New', text: 'Next entry.', pr: 2 };

  it('shows the entries until they are read, then only newer ones', () => {
    const first = render(<WhatsNew news={[old]} />);
    expect(screen.getByRole('region', { name: 'What is new' })).toHaveTextContent('2026-12-01 · Fixed: Old entry. #1');
    fireEvent.click(screen.getByRole('button', { name: 'Mark as read' }));
    expect(first.container).toBeEmptyDOMElement();
    cleanup();

    expect(render(<WhatsNew news={[old]} />).container).toBeEmptyDOMElement();
    cleanup();

    render(<WhatsNew news={[next, old]} />);
    expect(screen.getByText(/Next entry/)).toBeInTheDocument();
    expect(screen.queryByText(/Old entry/)).not.toBeInTheDocument();
  });

  it('shows everything when the storage is damaged, and works when it is blocked', () => {
    window.localStorage.setItem(NEWS_STORAGE_KEY, '{');
    render(<WhatsNew news={[old]} />);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    fireEvent.click(screen.getByRole('button', { name: 'Mark as read' }));
    expect(screen.queryByText(/Old entry/)).not.toBeInTheDocument();
  });
});
