'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import { roleLabel } from '@/lib/format';
import { RoleDashboard } from '@/components/RoleDashboard';
import { Button } from '@/components/ui';

export default function DashboardPage() {
  const { status, user, logout } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();

  useEffect(() => {
    if (status === 'anonymous') router.replace('/login');
  }, [status, router]);

  if (status !== 'authenticated' || !user) return <p role="status" className="p-8">Loading...</p>;

  const onLogout = async () => {
    await logout();
    qc.clear(); // remove every cached patient record from memory
    router.replace('/login');
  };

  return (
    <div className="min-h-screen">
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between p-4">
          <div>
            <p className="font-semibold">MediCore</p>
            <p className="text-sm text-gray-600">{user.first_name} {user.last_name} - {roleLabel[user.role]}</p>
          </div>
          <Button variant="secondary" onClick={onLogout}>Log out</Button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl p-4">
        <RoleDashboard role={user.role} />
      </main>
    </div>
  );
}