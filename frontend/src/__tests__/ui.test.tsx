import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryState } from '@/components/ui';
import { ApiError } from '@/lib/api';

describe('QueryState', () => {
  it('shows loading', () => {
    render(<QueryState isPending error={null}>content</QueryState>);
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
  });

  it('shows a safe error without technical details', () => {
    render(<QueryState isPending={false} error={new Error('stack trace here')}>content</QueryState>);
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong');
    expect(screen.queryByText(/stack trace/)).not.toBeInTheDocument();
  });

  it('shows the API message for known errors', () => {
    render(<QueryState isPending={false} error={new ApiError(409, 'SLOT_TAKEN', 'The doctor already has an appointment at this time')}>content</QueryState>);
    expect(screen.getByRole('alert')).toHaveTextContent('already has an appointment');
  });

  it('shows the empty text', () => {
    render(<QueryState isPending={false} error={null} isEmpty emptyText="No appointments.">content</QueryState>);
    expect(screen.getByText('No appointments.')).toBeInTheDocument();
  });

  it('shows content when ready', () => {
    render(<QueryState isPending={false} error={null}>content</QueryState>);
    expect(screen.getByText('content')).toBeInTheDocument();
  });
});