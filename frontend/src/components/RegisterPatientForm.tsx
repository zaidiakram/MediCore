'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { useAuth } from '@/lib/auth';
import { todayIST } from '@/lib/format';
import type { Patient } from '@/lib/types';
import { Button, Card, ErrorText, Field, Notice, inputCls } from './ui';

// Same rules as the backend (the backend still checks everything again)
const schema = z.object({
  first_name: z.string().trim().min(1, 'First name is required').max(100),
  last_name: z.string().trim().min(1, 'Last name is required').max(100),
  date_of_birth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date of birth is required')
    .refine((d) => d <= todayIST(), 'Date of birth cannot be in the future'),
  gender: z.enum(['male', 'female', 'other', 'unknown']),
  phone: z.string().trim().regex(/^(\+?[0-9]{7,15})?$/, 'Phone must be 7-15 digits'),
  email: z.union([z.literal(''), z.string().trim().email('Enter a valid email')]),
  treatment_consent: z.boolean(),
});
type Values = z.infer<typeof schema>;

export function RegisterPatientForm({ onRegistered }: { onRegistered?: (p: Patient) => void }) {
  const { request } = useAuth();
  const qc = useQueryClient();
  const [created, setCreated] = useState<Patient | null>(null);
  const { register, handleSubmit, reset, formState: { errors } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { first_name: '', last_name: '', date_of_birth: '', gender: 'unknown', phone: '', email: '', treatment_consent: false },
  });

  const m = useMutation({
    mutationFn: (v: Values) => request<{ data: Patient }>('/patients', {
      method: 'POST',
      body: { ...v, phone: v.phone || undefined, email: v.email || undefined },
    }),
    onSuccess: (res) => {
      setCreated(res.data);
      reset();
      qc.invalidateQueries({ queryKey: ['patients'] });
      onRegistered?.(res.data);
    },
  });

  return (
    <Card title="Register new patient">
      <form noValidate className="grid gap-3 sm:grid-cols-2" onSubmit={handleSubmit((v) => { setCreated(null); m.mutate(v); })}>
        <Field label="First name" error={errors.first_name?.message}><input className={inputCls} {...register('first_name')} /></Field>
        <Field label="Last name" error={errors.last_name?.message}><input className={inputCls} {...register('last_name')} /></Field>
        <Field label="Date of birth" error={errors.date_of_birth?.message}><input type="date" className={inputCls} {...register('date_of_birth')} /></Field>
        <Field label="Gender" error={errors.gender?.message}>
          <select className={inputCls} {...register('gender')}>
            <option value="unknown">Unknown</option><option value="female">Female</option>
            <option value="male">Male</option><option value="other">Other</option>
          </select>
        </Field>
        <Field label="Phone (optional)" error={errors.phone?.message}><input className={inputCls} {...register('phone')} /></Field>
        <Field label="Email (optional)" error={errors.email?.message}><input type="email" className={inputCls} {...register('email')} /></Field>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" {...register('treatment_consent')} /> Patient gives treatment consent
        </label>
        <div className="space-y-2 sm:col-span-2">
          <ErrorText error={m.error} />
          {created ? <Notice>Registered {created.first_name} {created.last_name} ({created.mrn}).</Notice> : null}
          <Button type="submit" disabled={m.isPending}>{m.isPending ? 'Saving...' : 'Register patient'}</Button>
        </div>
      </form>
    </Card>
  );
}