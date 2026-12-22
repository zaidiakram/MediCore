'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button, ErrorText, Field, inputCls } from './ui';

export const loginSchema = z.object({
  email: z.string().trim().min(1, 'Email is required').email('Enter a valid email'),
  password: z.string().min(1, 'Password is required'),
});
type LoginValues = z.infer<typeof loginSchema>;

export function LoginForm({ onLogin }: { onLogin: (email: string, password: string) => Promise<void> }) {
  const [serverError, setServerError] = useState<unknown>(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<LoginValues>({ resolver: zodResolver(loginSchema) });

  const onSubmit = handleSubmit(async (v) => {
    setServerError(null);
    try {
      await onLogin(v.email, v.password);
    } catch (err) {
      setServerError(err);
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-3">
      <Field label="Email" error={errors.email?.message}>
        <input type="email" autoComplete="username" className={inputCls} {...register('email')} />
      </Field>
      <Field label="Password" error={errors.password?.message}>
        <input type="password" autoComplete="current-password" className={inputCls} {...register('password')} />
      </Field>
      <ErrorText error={serverError} />
      <Button type="submit" disabled={isSubmitting} className="w-full py-2">
        {isSubmitting ? 'Signing in...' : 'Sign in'}
      </Button>
    </form>
  );
}