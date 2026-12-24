import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RoleDashboard } from '@/components/RoleDashboard';
import type { Role } from '@/lib/types';

vi.mock('@/components/dashboards/PatientDashboard', () => ({ PatientDashboard: () => <div>patient-view</div> }));
vi.mock('@/components/dashboards/ReceptionDashboard', () => ({ ReceptionDashboard: () => <div>reception-view</div> }));

describe('RoleDashboard', () => {
  it('patient sees only the patient screen', () => {
    render(<RoleDashboard role="patient" />);
    expect(screen.getByText('patient-view')).toBeInTheDocument();
    expect(screen.queryByText('reception-view')).not.toBeInTheDocument();
  });

  it('receptionist sees only the front desk screen', () => {
    render(<RoleDashboard role="receptionist" />);
    expect(screen.getByText('reception-view')).toBeInTheDocument();
    expect(screen.queryByText('patient-view')).not.toBeInTheDocument();
  });

  it('unknown role sees nothing sensitive (boundary case)', () => {
    render(<RoleDashboard role={'hacker' as Role} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Unknown role');
    expect(screen.queryByText(/-view/)).not.toBeInTheDocument();
  });
});