'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { LoginForm } from '@/components/LoginForm';

const DEMO = ['patient.aarav', 'reception', 'dr.mehta', 'nurse.rao', 'lab.singh', 'billing.das', 'admin'];

export default function LoginPage() {
  const { status, login } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status === 'authenticated') router.replace('/dashboard');
  }, [status, router]);

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-4 rounded-lg border border-gray-200 bg-white p-6 shadow-sm">
        <div>
          <h1 className="text-2xl font-semibold">MediCore</h1>
          <p className="text-sm text-gray-600">Sign in to continue</p>
        </div>
        <LoginForm onLogin={async (email, password) => { await login(email, password); router.replace('/dashboard'); }} />
        {process.env.NODE_ENV !== 'production' ? (
          <div className="rounded bg-gray-50 p-3 text-xs text-gray-600">
            <p className="font-semibold">Local demo accounts (synthetic data)</p>
            <p>{DEMO.map((d) => `${d}@medicore.test`).join(', ')}</p>
            <p>Password: Password@123</p>
          </div>
        ) : null}
      </div>
    </main>
  );
}