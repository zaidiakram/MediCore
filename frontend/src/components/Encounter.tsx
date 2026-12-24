'use client';

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { useAuth } from '@/lib/auth';
import type { Encounter } from '@/lib/types';
import { Button, Card, ErrorText, Field, QueryState, StatusBadge, inputCls } from './ui';

export function StartEncounterButton({ appointmentId, onStarted }: { appointmentId: string; onStarted: (id: string) => void }) {
  const { request } = useAuth();
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: () => request<{ data: { id: string } }>('/encounters', { method: 'POST', body: { appointment_id: appointmentId } }),
    onSuccess: (res) => { onStarted(res.data.id); qc.invalidateQueries({ queryKey: ['appointments'] }); },
  });
  return (
    <>
      <Button disabled={m.isPending} onClick={() => m.mutate()}>Start encounter</Button>
      <ErrorText error={m.error} />
    </>
  );
}

const dxSchema = z.object({
  code: z.string().regex(/^[A-Za-z][0-9]{2}(\.[0-9A-Za-z]{1,4})?$/, 'Use an ICD-10 style code, e.g. R07.9'),
  description: z.string().min(3, 'At least 3 characters').max(300),
});
const rxSchema = z.object({
  medication_name: z.string().min(2, 'Medicine name is required').max(200),
  dosage: z.string().min(1, 'Dosage is required').max(100),
  frequency: z.string().min(1, 'Frequency is required').max(100),
  duration_days: z.number({ message: 'Enter days (1-365)' }).int().min(1, 'At least 1 day').max(365, 'At most 365 days'),
});
type DxValues = z.infer<typeof dxSchema>;
type RxValues = z.infer<typeof rxSchema>;

export function EncounterPanel({ encounterId }: { encounterId: string }) {
  const { request } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['encounter', encounterId],
    queryFn: () => request<{ data: Encounter }>(`/encounters/${encounterId}`),
  });
  const reload = () => qc.invalidateQueries({ queryKey: ['encounter', encounterId] });

  const dx = useForm<DxValues>({ resolver: zodResolver(dxSchema) });
  const rx = useForm<RxValues>({ resolver: zodResolver(rxSchema) });

  const addDx = useMutation({
    mutationFn: (v: DxValues) => request(`/encounters/${encounterId}/diagnoses`, { method: 'POST', body: v }),
    onSuccess: () => { dx.reset(); reload(); },
  });
  const addRx = useMutation({
    mutationFn: (v: RxValues) => request(`/encounters/${encounterId}/prescriptions`, { method: 'POST', body: v }),
    onSuccess: () => { rx.reset(); reload(); },
  });
  const finish = useMutation({
    mutationFn: () => request(`/encounters/${encounterId}/finish`, { method: 'POST' }),
    onSuccess: () => { reload(); qc.invalidateQueries({ queryKey: ['appointments'] }); },
  });

  const e = q.data?.data;
  const open = e?.status === 'in_progress';

  return (
    <Card title="Encounter" actions={e ? <StatusBadge status={e.status} /> : null}>
      <QueryState isPending={q.isPending} error={q.error}>
        <h3 className="text-sm font-semibold">Diagnoses</h3>
        {e?.diagnoses.length ? (
          <ul className="mb-3 list-disc pl-5 text-sm">{e.diagnoses.map((d) => <li key={d.id}>{d.code} - {d.description}</li>)}</ul>
        ) : <p className="mb-3 text-sm text-gray-600">None yet.</p>}

        <h3 className="text-sm font-semibold">Prescriptions</h3>
        {e?.prescriptions.length ? (
          <ul className="mb-3 list-disc pl-5 text-sm">
            {e.prescriptions.map((p) => <li key={p.id}>{p.medication_name}, {p.dosage}, {p.frequency}, {p.duration_days} days ({p.status})</li>)}
          </ul>
        ) : <p className="mb-3 text-sm text-gray-600">None yet.</p>}

        {open ? (
          <div className="space-y-4 border-t border-gray-100 pt-3">
            <form noValidate className="grid gap-2 sm:grid-cols-3" onSubmit={dx.handleSubmit((v) => addDx.mutate(v))}>
              <Field label="ICD-10 code" error={dx.formState.errors.code?.message}><input className={inputCls} {...dx.register('code')} /></Field>
              <Field label="Description" error={dx.formState.errors.description?.message}><input className={inputCls} {...dx.register('description')} /></Field>
              <div className="flex items-end"><Button type="submit" disabled={addDx.isPending}>Add diagnosis</Button></div>
              <div className="sm:col-span-3"><ErrorText error={addDx.error} /></div>
            </form>

            <form noValidate className="grid gap-2 sm:grid-cols-2" onSubmit={rx.handleSubmit((v) => addRx.mutate(v))}>
              <Field label="Medicine" error={rx.formState.errors.medication_name?.message}><input className={inputCls} {...rx.register('medication_name')} /></Field>
              <Field label="Dosage" error={rx.formState.errors.dosage?.message}><input className={inputCls} {...rx.register('dosage')} /></Field>
              <Field label="Frequency" error={rx.formState.errors.frequency?.message}><input className={inputCls} {...rx.register('frequency')} /></Field>
              <Field label="Days" error={rx.formState.errors.duration_days?.message}>
                <input type="number" className={inputCls} {...rx.register('duration_days', { valueAsNumber: true })} />
              </Field>
              <div className="sm:col-span-2"><Button type="submit" disabled={addRx.isPending}>Add prescription</Button></div>
              <div className="sm:col-span-2"><ErrorText error={addRx.error} /></div>
            </form>

            <div>
              <Button variant="danger" disabled={finish.isPending}
                onClick={() => { if (window.confirm('Finish this encounter? It cannot be changed afterwards.')) finish.mutate(); }}>
                Finish encounter
              </Button>
              <ErrorText error={finish.error} />
            </div>
          </div>
        ) : null}
      </QueryState>
    </Card>
  );
}