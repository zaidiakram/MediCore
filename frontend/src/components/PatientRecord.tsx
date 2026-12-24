'use client';

import { Fragment } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import type { Patient } from '@/lib/types';
import { Card, QueryState } from './ui';

const LABELS: [keyof Patient, string][] = [
  ['mrn', 'MRN'], ['first_name', 'First name'], ['last_name', 'Last name'], ['date_of_birth', 'Date of birth'],
  ['gender', 'Gender'], ['phone', 'Phone'], ['email', 'Email'], ['address', 'Address'],
];

// Shows ONLY the fields the server returned. The server decides the scope (full, demographics, lab, billing).
export function PatientRecord({ patientId, title = 'Patient record' }: { patientId: string; title?: string }) {
  const { request } = useAuth();
  const q = useQuery({
    queryKey: ['patient', patientId],
    queryFn: () => request<{ data: Patient; meta: { accessScope: string } }>(`/patients/${patientId}`),
  });

  return (
    <Card title={title} actions={q.data ? <span className="text-xs text-gray-600">Access: {q.data.meta.accessScope}</span> : null}>
      <QueryState isPending={q.isPending} error={q.error}>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
          {LABELS.filter(([key]) => q.data?.data[key] !== undefined).map(([key, label]) => (
            <Fragment key={key}>
              <dt className="text-gray-600">{label}</dt>
              <dd>{q.data?.data[key] || '-'}</dd>
            </Fragment>
          ))}
        </dl>
      </QueryState>
    </Card>
  );
}