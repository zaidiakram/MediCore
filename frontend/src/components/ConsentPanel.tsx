'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import type { Consent } from '@/lib/types';
import { Button, Card, ErrorText, QueryState, StatusBadge } from './ui';

const TYPES = ['treatment', 'data_sharing', 'fhir_exchange', 'communication'] as const;

export function ConsentPanel({ patientId }: { patientId: string }) {
  const { request } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['consents', patientId],
    queryFn: () => request<{ data: Consent[] }>(`/patients/${patientId}/consents`),
  });

  const change = useMutation({
    mutationFn: ({ type, grant }: { type: string; grant: boolean }) => grant
      ? request(`/patients/${patientId}/consents`, { method: 'POST', body: { consent_type: type } })
      : request(`/patients/${patientId}/consents/${type}/revoke`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['consents', patientId] }),
  });

  const isActive = (type: string) => q.data?.data.some((c) => c.consent_type === type && c.status === 'granted') ?? false;

  return (
    <Card title="Consent">
      <QueryState isPending={q.isPending} error={q.error}>
        <ul className="divide-y divide-gray-100">
          {TYPES.map((type) => {
            const active = isActive(type);
            return (
              <li key={type} className="flex items-center justify-between py-2">
                <span className="text-sm">{type.split('_').join(' ')}</span>
                <div className="flex items-center gap-2">
                  <StatusBadge status={active ? 'granted' : 'revoked'} />
                  <Button
                    variant={active ? 'danger' : 'secondary'}
                    disabled={change.isPending}
                    onClick={() => {
                      if (active && type === 'treatment'
                        && !window.confirm('Revoking treatment consent stops doctors and nurses from seeing this record. Continue?')) return;
                      change.mutate({ type, grant: !active });
                    }}
                  >
                    {active ? 'Revoke' : 'Grant'}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      </QueryState>
      <ErrorText error={change.error} />
    </Card>
  );
}