import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { usePrefersReducedMotion } from './usePrefersReducedMotion';

function mockMatchMedia(matches: boolean) {
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  const media = {
    matches,
    media: '(prefers-reduced-motion: reduce)',
    addEventListener: vi.fn((_type: string, listener: (event: MediaQueryListEvent) => void) => {
      listeners.add(listener);
    }),
    removeEventListener: vi.fn((_type: string, listener: (event: MediaQueryListEvent) => void) => {
      listeners.delete(listener);
    }),
    dispatch(next: boolean) {
      media.matches = next;
      for (const listener of listeners) listener({ matches: next } as MediaQueryListEvent);
    },
  };
  vi.stubGlobal('matchMedia', vi.fn(() => media as unknown as MediaQueryList));
  return media;
}

describe('usePrefersReducedMotion', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns false when motion is not reduced', () => {
    mockMatchMedia(false);
    const { result } = renderHook(() => usePrefersReducedMotion());
    expect(result.current).toBe(false);
  });

  it('returns true when motion is reduced', () => {
    mockMatchMedia(true);
    const { result } = renderHook(() => usePrefersReducedMotion());
    expect(result.current).toBe(true);
  });

  it('updates when the preference changes', async () => {
    const media = mockMatchMedia(false);
    const { result, rerender } = renderHook(() => usePrefersReducedMotion());
    expect(result.current).toBe(false);
    media.dispatch(true);
    rerender();
    expect(result.current).toBe(true);
  });
});
