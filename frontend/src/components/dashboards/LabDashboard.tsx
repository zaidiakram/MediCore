'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import { formatDateTime } from '@/lib/format';
import type { LabOrder, Paged } from '@/lib/types';
import { ResultForm, type ResultValues } from '../ResultForm';
import { Button, Card, ErrorText, Notice, QueryState, StatusBadge, inputCls } from '../ui';

export function LabDashboard() {
  const { request } = useAuth();
  const qc = useQueryClient();
  const [status, setStatus] = useState('');
  const [active, setActive] = useState<LabOrder | null>(null);
  const [lastFlag, setLastFlag] = useState<string | null>(null);

  const q = useQuery({
    queryKey: ['lab-orders', status],
    queryFn: () => request<Paged<LabOrder>>(`/lab-orders?limit=50${status ? `&status=${status}` : ''}`),
  });
  const reload = () => qc.invalidateQueries({ queryKey: ['lab-orders'] });

  const move = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'collect' | 'start' }) => request(`/lab-orders/${id}/${action}`, { method: 'POST' }),
    onSuccess: reload,
  });
  const result = useMutation({
    mutationFn: (v: ResultValues) => request<{ data: { flag: string | null } }>(`/lab-orders/${active?.id}/results`, { method: 'POST', body: v }),
    onSuccess: (res) => { setLastFlag(res.data.flag ?? 'not calculated'); setActive(null); reload(); },
  });

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Laboratory</h1>
      <Card title="Worklist" actions={
        <label className="text-sm">
          <span className="sr-only">Status</span>
          <select className={inputCls + ' mt-0'} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Pending</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option>
          </select>
        </label>
      }>
        <QueryState isPending={q.isPending} error={q.error} isEmpty={q.data?.data.length === 0} emptyText="No lab orders.">
          <ul className="divide-y divide-gray-100">
            {q.data?.data.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <p className="font-medium">{o.test_name} ({o.test_code})</p>
                  <p className="text-sm text-gray-600">{o.first_name} {o.last_name} - {o.mrn} - {formatDateTime(o.ordered_at)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={o.status} />
                  {o.status === 'ordered' ? <Button variant="secondary" disabled={move.isPending} onClick={() => move.mutate({ id: o.id, action: 'collect' })}>Collect sample</Button> : null}
                  {o.status === 'sample_collected' ? <Button variant="secondary" disabled={move.isPending} onClick={() => move.mutate({ id: o.id, action: 'start' })}>Start</Button> : null}
                  {o.status === 'in_progress' ? <Button onClick={() => { setActive(o); setLastFlag(null); }}>Enter result</Button> : null}
                </div>
              </li>
            ))}
          </ul>
        </QueryState>
        <ErrorText error={move.error} />
      </Card>

      {active ? (
        <Card title={`Result for ${active.test_name}`}>
          <p className="mb-2 text-sm text-gray-600">Check the sample label. The MRN must match, or the result is not saved.</p>
          <ResultForm onSubmit={(v) => result.mutate(v)} pending={result.isPending} />
          <div className="mt-2"><ErrorText error={result.error} /></div>
        </Card>
      ) : null}
      {lastFlag ? <Notice>Result saved. Flag: {lastFlag}.</Notice> : null}
    </div>
  );
}