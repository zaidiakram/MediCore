'use client';

import type { ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import { formatDateTime } from '@/lib/format';
import type { Appointment, Paged } from '@/lib/types';
import { Button, Card, ErrorText, QueryState, StatusBadge, inputCls } from './ui';

export function DateFilter({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="text-sm font-medium text-gray-700">
        Filter by date
        <input type="date" value={value} onChange={(e) => onChange(e.target.value)} className={inputCls} />
      </label>
      {value ? <Button variant="secondary" onClick={() => onChange('')}>Show all</Button> : null}
    </div>
  );
}

// The server returns only what this role may see (patient: own, doctor: own, nurse: department)
export function AppointmentList({ title, date, renderActions }: {
  title: string; date?: string; renderActions?: (a: Appointment) => ReactNode;
}) {
  const { request } = useAuth();
  const qs = new URLSearchParams({ limit: '50', ...(date ? { date } : {}) }).toString();
  const q = useQuery({
    queryKey: ['appointments', date ?? 'all'],
    queryFn: () => request<Paged<Appointment>>(`/appointments?${qs}`),
  });

  return (
    <Card title={title}>
      <QueryState isPending={q.isPending} error={q.error} isEmpty={q.data?.data.length === 0} emptyText="No appointments.">
        <ul className="divide-y divide-gray-100">
          {q.data?.data.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div>
                <p className="font-medium">{formatDateTime(a.starts_at)}</p>
                <p className="text-sm text-gray-600">{a.patient_name} with Dr {a.doctor_name}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={a.status} />
                {renderActions?.(a)}
              </div>
            </li>
          ))}
        </ul>
      </QueryState>
    </Card>
  );
}

function useAppointmentAction(id: string, action: 'check-in' | 'cancel') {
  const { request } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => request(`/appointments/${id}/${action}`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['appointments'] }),
  });
}

export function CheckInButton({ id }: { id: string }) {
  const m = useAppointmentAction(id, 'check-in');
  return (
    <>
      <Button variant="secondary" disabled={m.isPending} onClick={() => m.mutate()}>Check in</Button>
      <ErrorText error={m.error} />
    </>
  );
}

export function CancelButton({ id }: { id: string }) {
  const m = useAppointmentAction(id, 'cancel');
  return (
    <>
      <Button variant="danger" disabled={m.isPending}
        onClick={() => { if (window.confirm('Cancel this appointment?')) m.mutate(); }}>Cancel</Button>
      <ErrorText error={m.error} />
    </>
  );
}