import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PatientRecord } from '@/components/PatientRecord';
import { ApiError } from '@/lib/api';

const mockRequest = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ request: mockRequest }) }));

function renderWithQuery(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe('PatientRecord', () => {
  it('shows only the fields the server returned (billing scope)', async () => {
    mockRequest.mockResolvedValueOnce({
      data: { id: 'p3', mrn: 'MRN-0003', first_name: 'Rohan', last_name: 'Verma' },
      meta: { accessScope: 'billing' },
    });
    renderWithQuery(<PatientRecord patientId="p3" />);
    expect(await screen.findByText('MRN-0003')).toBeInTheDocument();
    expect(screen.getByText('Access: billing')).toBeInTheDocument();
    expect(screen.queryByText('Date of birth')).not.toBeInTheDocument();
    expect(screen.queryByText('Phone')).not.toBeInTheDocument();
  });

  it('shows a safe message when the server denies access (403)', async () => {
    mockRequest.mockRejectedValueOnce(new ApiError(403, 'FORBIDDEN', 'You are not allowed to view this patient record'));
    renderWithQuery(<PatientRecord patientId="p2" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('You do not have permission');
    expect(screen.queryByText('MRN')).not.toBeInTheDocument();
  });

  it('shows a loading state first', () => {
    mockRequest.mockReturnValueOnce(new Promise(() => {}));
    renderWithQuery(<PatientRecord patientId="p1" />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
  });
});