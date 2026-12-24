import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RoleDashboard } from '@/components/RoleDashboard';
import type { Role } from '@/lib/types';

vi.mock('@/components/dashboards/PatientDashboard', () => ({ PatientDashboard: () => <div>patient-view</div> }));
vi.mock('@/components/dashboards/ReceptionDashboard', () => ({ ReceptionDashboard: () => <div>reception-view</div> }));
vi.mock('@/components/dashboards/ClinicianDashboard', () => ({ ClinicianDashboard: ({ role }: { role: string }) => <div>clinician-view-{role}</div> }));
vi.mock('@/components/dashboards/LabDashboard', () => ({ LabDashboard: () => <div>lab-view</div> }));
vi.mock('@/components/dashboards/BillingDashboard', () => ({ BillingDashboard: () => <div>billing-view</div> }));
vi.mock('@/components/dashboards/AdminDashboard', () => ({ AdminDashboard: () => <div>admin-view</div> }));

describe('RoleDashboard', () => {
  it.each([
    ['patient', 'patient-view'],
    ['receptionist', 'reception-view'],
    ['doctor', 'clinician-view-doctor'],
    ['nurse', 'clinician-view-nurse'],
    ['lab_technician', 'lab-view'],
    ['billing_officer', 'billing-view'],
    ['admin', 'admin-view'],
  ])('role %s sees only its own screen', (role, text) => {
    render(<RoleDashboard role={role as Role} />);
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryAllByText(/-view/)).toHaveLength(1);
  });

  it('unknown role sees nothing sensitive (boundary case)', () => {
    render(<RoleDashboard role={'hacker' as Role} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Unknown role');
    expect(screen.queryByText(/-view/)).not.toBeInTheDocument();
  });
});