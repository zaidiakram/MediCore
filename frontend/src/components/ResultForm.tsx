'use client';

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button, Field, inputCls } from './ui';

export const resultSchema = z.object({
  patient_mrn: z.string().trim().min(1, 'Type the MRN from the sample label'),
  value_numeric: z.number({ message: 'Enter a number' }),
  unit: z.string().max(30).optional(),
  reference_low: z.number({ message: 'Enter a number' }).optional(),
  reference_high: z.number({ message: 'Enter a number' }).optional(),
});
export type ResultValues = z.infer<typeof resultSchema>;

const asNumber = { setValueAs: (v: string) => (v === '' ? undefined : Number(v)) };
const asText = { setValueAs: (v: string) => (v === '' ? undefined : v) };

export function ResultForm({ onSubmit, pending = false }: { onSubmit: (v: ResultValues) => void; pending?: boolean }) {
  const { register, handleSubmit, formState: { errors } } = useForm<ResultValues>({ resolver: zodResolver(resultSchema) });

  return (
    <form noValidate className="grid gap-3 sm:grid-cols-2" onSubmit={handleSubmit(onSubmit)}>
      <Field label="MRN on sample label" error={errors.patient_mrn?.message}><input className={inputCls} {...register('patient_mrn')} /></Field>
      <Field label="Result value" error={errors.value_numeric?.message}><input inputMode="decimal" className={inputCls} {...register('value_numeric', asNumber)} /></Field>
      <Field label="Unit" error={errors.unit?.message}><input className={inputCls} {...register('unit', asText)} /></Field>
      <div />
      <Field label="Reference low" error={errors.reference_low?.message}><input inputMode="decimal" className={inputCls} {...register('reference_low', asNumber)} /></Field>
      <Field label="Reference high" error={errors.reference_high?.message}><input inputMode="decimal" className={inputCls} {...register('reference_high', asNumber)} /></Field>
      <div className="sm:col-span-2"><Button type="submit" disabled={pending}>{pending ? 'Saving...' : 'Save result'}</Button></div>
    </form>
  );
}