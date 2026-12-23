import { describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ErrorScreen, RateLimitedScreen } from './StateScreens';
import { RateLimitError } from '../api';

describe('error screens', () => {
  it('offers retry and sample actions, names the address without its query and explains 404', () => {
    const onRetry = vi.fn();
    const onSample = vi.fn();
    render(
      <ErrorScreen
        error={new Error('Failed to fetch history: HTTP 404')}
        source="https://example.com/history.json?token=secret"
        onRetry={onRetry}
        onSample={onSample}
      />,
    );
    expect(screen.getByText(/private repositories/)).toBeInTheDocument();
    expect(screen.getByText('https://example.com/history.json')).toBeInTheDocument();
    expect(screen.queryByText(/secret/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Try again/i }));
    fireEvent.click(screen.getByRole('button', { name: /Return to sample/i }));
    expect(onRetry).toHaveBeenCalledOnce();
    expect(onSample).toHaveBeenCalledOnce();
  });

  it('shows a countdown and keeps retry disabled while the rate limit lasts', () => {
    const error = new RateLimitError('Limited', new Date(Date.now() + 60_000));
    render(<RateLimitedScreen error={error} onRetry={() => {}} onSample={() => {}} />);
    expect(screen.getByRole('timer')).toHaveTextContent(/Try again in \d+ s/);
    expect(screen.getByRole('button', { name: /Try again/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Return to sample/i })).toBeEnabled();
  });

  it('enables retry when the rate limit has no known end time', () => {
    render(<RateLimitedScreen error={new RateLimitError('Limited', null)} onRetry={() => {}} />);
    expect(screen.getByRole('button', { name: /Try again/i })).toBeEnabled();
  });
});
