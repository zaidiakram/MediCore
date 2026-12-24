'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import { formatDateTime, todayIST } from '@/lib/format';
import type { Doctor, Slot } from '@/lib/types';
import { Button, Card, ErrorText, Field, Notice, QueryState, inputCls } from './ui';

export function BookAppointment({ patientId }: { patientId: string }) {
  const { request } = useAuth();
  const qc = useQueryClient();
  const [doctorId, setDoctorId] = useState('');
  const [date, setDate] = useState('');
  const [bookedAt, setBookedAt] = useState<string | null>(null);

  const doctors = useQuery({ queryKey: ['doctors'], queryFn: () => request<{ data: Doctor[] }>('/doctors') });
  const slots = useQuery({
    queryKey: ['slots', doctorId, date],
    queryFn: () => request<{ data: Slot[] }>(`/doctors/${doctorId}/availability?date=${date}`),
    enabled: Boolean(doctorId && date),
  });

  const book = useMutation({
    mutationFn: (slot: Slot) => request<{ data: { starts_at: string } }>('/appointments', {
      method: 'POST',
      body: { patient_id: patientId, doctor_id: doctorId, starts_at: slot.starts_at },
      headers: { 'Idempotency-Key': crypto.randomUUID() },
    }),
    onSuccess: (res) => {
      setBookedAt(res.data.starts_at);
      qc.invalidateQueries({ queryKey: ['appointments'] });
      qc.invalidateQueries({ queryKey: ['slots'] });
    },
  });

  return (
    <Card title="Book an appointment">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Doctor">
          <select className={inputCls} value={doctorId} onChange={(e) => { setDoctorId(e.target.value); setBookedAt(null); }}>
            <option value="">Select a doctor</option>
            {doctors.data?.data.map((d) => (
              <option key={d.id} value={d.id}>Dr {d.first_name} {d.last_name} - {d.specialty ?? d.department_name}</option>
            ))}
          </select>
        </Field>
        <Field label="Date">
          <input type="date" min={todayIST()} className={inputCls} value={date}
            onChange={(e) => { setDate(e.target.value); setBookedAt(null); }} />
        </Field>
      </div>
      <ErrorText error={doctors.error} />

      {doctorId && date ? (
        <div className="mt-3">
          <QueryState isPending={slots.isPending} error={slots.error} isEmpty={slots.data?.data.length === 0} emptyText="No free slots on this day.">
            <div className="flex flex-wrap gap-2" aria-label="Free slots">
              {slots.data?.data.map((s) => (
                <Button key={s.starts_at} variant="secondary" disabled={book.isPending} onClick={() => book.mutate(s)}>{s.local_time}</Button>
              ))}
            </div>
          </QueryState>
        </div>
      ) : <p className="mt-3 text-sm text-gray-600">Choose a doctor and a date to see free slots.</p>}

      <div className="mt-3 space-y-2">
        <ErrorText error={book.error} />
        {bookedAt ? <Notice>Booked for {formatDateTime(bookedAt)}.</Notice> : null}
      </div>
    </Card>
  );
}