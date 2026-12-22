'use client';

import type { Role } from '@/lib/types';
import { roleLabel } from '@/lib/format';
import { Card } from './ui';

export function RoleDashboard({ role }: { role: Role }) {
  if (!(role in roleLabel)) return <p role="alert">Unknown role. Please contact the administrator.</p>;
  return (
    <Card title={`${roleLabel[role]} dashboard`}>
      <p className="text-sm text-gray-600">Screens for this role are added in the next parts.</p>
    </Card>
  );
}