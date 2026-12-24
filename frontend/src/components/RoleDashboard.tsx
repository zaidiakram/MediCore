'use client';

import type { Role } from '@/lib/types';
import { roleLabel } from '@/lib/format';
import { PatientDashboard } from './dashboards/PatientDashboard';
import { ReceptionDashboard } from './dashboards/ReceptionDashboard';
import { Card } from './ui';

// One experience per role. The backend still checks every request.
export function RoleDashboard({ role }: { role: Role }) {
  switch (role) {
    case 'patient': return <PatientDashboard />;
    case 'receptionist': return <ReceptionDashboard />;
    default:
      if (!(role in roleLabel)) return <p role="alert">Unknown role. Please contact the administrator.</p>;
      return (
        <Card title={`${roleLabel[role]} dashboard`}>
          <p className="text-sm text-gray-600">Screens for this role are added in the next parts.</p>
        </Card>
      );
  }
}