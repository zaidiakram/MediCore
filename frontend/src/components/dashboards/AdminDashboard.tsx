'use client';

import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import type { Department, Doctor } from '@/lib/types';
import { PatientSearch } from '../PatientSearch';
import { Card, QueryState } from '../ui';

export function AdminDashboard() {
  const { request } = useAuth();
  const departments = useQuery({ queryKey: ['departments'], queryFn: () => request<{ data: Department[] }>('/departments') });
  const doctors = useQuery({ queryKey: ['doctors'], queryFn: () => request<{ data: Doctor[] }>('/doctors') });

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Administration</h1>
      <p className="text-sm text-gray-600">Administrators see demographics only. Clinical records are not available to this role.</p>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Departments">
          <QueryState isPending={departments.isPending} error={departments.error} isEmpty={departments.data?.data.length === 0}>
            <ul className="list-disc pl-5 text-sm">{departments.data?.data.map((d) => <li key={d.id}>{d.name}</li>)}</ul>
          </QueryState>
        </Card>
        <Card title="Doctors">
          <QueryState isPending={doctors.isPending} error={doctors.error} isEmpty={doctors.data?.data.length === 0}>
            <ul className="list-disc pl-5 text-sm">
              {doctors.data?.data.map((d) => <li key={d.id}>Dr {d.first_name} {d.last_name} - {d.specialty} ({d.department_name})</li>)}
            </ul>
          </QueryState>
        </Card>
      </div>
      <PatientSearch />
    </div>
  );
}