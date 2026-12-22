import { act, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ScrollBox from './ScrollBox';

// jsdom has no layout: each test sets the widths and reports them the way the browser would.
let report: (() => void) | null = null;
class FakeResizeObserver {
  constructor(callback: () => void) {
    report = callback;
  }
  observe() {}
  unobserve() {}
  disconnect() {}
}

function widths(scrollWidth: number, clientWidth: number) {
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(scrollWidth);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(clientWidth);
}

describe('ScrollBox (#56)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    report = null;
  });

  it('is a named tab stop while its table is wider than the box', () => {
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    widths(900, 300);
    render(<ScrollBox label="All functions"><table><tbody><tr><td>wide</td></tr></tbody></table></ScrollBox>);
    expect(screen.queryByRole('region')).not.toBeInTheDocument();

    act(() => report?.());

    const box = screen.getByRole('region', { name: 'All functions' });
    expect(box).toHaveAttribute('tabindex', '0');
  });

  it('drops the tab stop once everything fits', () => {
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    widths(900, 300);
    const { container } = render(<ScrollBox label="All functions"><table /></ScrollBox>);
    act(() => report?.());
    expect(screen.getByRole('region', { name: 'All functions' })).toBeInTheDocument();

    vi.restoreAllMocks();
    widths(300, 300);
    act(() => report?.());

    expect(container.firstChild).not.toHaveAttribute('tabindex');
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });

  it('stays a plain box where the browser cannot measure it', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const { container } = render(<ScrollBox label="All functions"><table /></ScrollBox>);
    expect(container.firstChild).not.toHaveAttribute('tabindex');
  });
});
