'use client';

import type { Role } from '@/lib/types';
import { AdminDashboard } from './dashboards/AdminDashboard';
import { BillingDashboard } from './dashboards/BillingDashboard';
import { ClinicianDashboard } from './dashboards/ClinicianDashboard';
import { LabDashboard } from './dashboards/LabDashboard';
import { PatientDashboard } from './dashboards/PatientDashboard';
import { ReceptionDashboard } from './dashboards/ReceptionDashboard';

// One experience per role. The backend still checks every request.
export function RoleDashboard({ role }: { role: Role }) {
  switch (role) {
    case 'patient': return <PatientDashboard />;
    case 'receptionist': return <ReceptionDashboard />;
    case 'doctor':
    case 'nurse': return <ClinicianDashboard role={role} />;
    case 'lab_technician': return <LabDashboard />;
    case 'billing_officer': return <BillingDashboard />;
    case 'admin': return <AdminDashboard />;
    default: return <p role="alert">Unknown role. Please contact the administrator.</p>;
  }
}