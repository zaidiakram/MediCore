'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import type { InvoiceDetail, InvoiceSummary, Paged } from '@/lib/types';
import { Button, Card, ErrorText, Field, QueryState, StatusBadge, inputCls } from '../ui';

function InvoiceDetailCard({ id }: { id: string }) {
  const { request } = useAuth();
  const qc = useQueryClient();
  const [method, setMethod] = useState('upi_sandbox');
  const [payKey] = useState(() => crypto.randomUUID()); // same key on every click -> never charged twice

  const q = useQuery({ queryKey: ['invoice', id], queryFn: () => request<{ data: InvoiceDetail }>(`/invoices/${id}`) });
  const reload = () => {
    qc.invalidateQueries({ queryKey: ['invoice', id] });
    qc.invalidateQueries({ queryKey: ['invoices'] });
  };
  const issue = useMutation({ mutationFn: () => request(`/invoices/${id}/issue`, { method: 'POST' }), onSuccess: reload });
  const pay = useMutation({
    mutationFn: (amount: number) => request(`/invoices/${id}/pay`, {
      method: 'POST', body: { amount, method }, headers: { 'Idempotency-Key': payKey },
    }),
    onSuccess: reload,
  });

  const inv = q.data?.data;
  return (
    <Card title={inv ? `Invoice ${inv.invoice_no}` : 'Invoice'} actions={inv ? <StatusBadge status={inv.status} /> : null}>
      <QueryState isPending={q.isPending} error={q.error}>
        {inv ? (
          <div className="space-y-3 text-sm">
            <table className="w-full text-left">
              <thead><tr className="text-gray-600"><th>Item</th><th>Qty</th><th className="text-right">Price</th></tr></thead>
              <tbody>
                {inv.items.map((it) => (
                  <tr key={it.id} className="border-t border-gray-100"><td>{it.description}</td><td>{it.quantity}</td><td className="text-right">{it.unit_price}</td></tr>
                ))}
              </tbody>
            </table>
            <p className="text-right font-semibold">Total: {inv.currency} {inv.total_amount}</p>

            {inv.status === 'draft' ? <Button disabled={issue.isPending} onClick={() => issue.mutate()}>Issue invoice</Button> : null}

            {inv.status === 'issued' ? (
              <div className="flex flex-wrap items-end gap-2">
                <Field label="Method (sandbox)">
                  <select className={inputCls} value={method} onChange={(e) => setMethod(e.target.value)}>
                    <option value="upi_sandbox">UPI (sandbox)</option>
                    <option value="card_sandbox">Card (sandbox)</option>
                    <option value="cash">Cash</option>
                  </select>
                </Field>
                <Button disabled={pay.isPending} onClick={() => pay.mutate(Number(inv.total_amount))}>Record payment</Button>
              </div>
            ) : null}

            {inv.payment ? <p className="text-gray-700">Paid {inv.payment.amount} by {inv.payment.method} (ref {inv.payment.reference})</p> : null}
            <ErrorText error={issue.error ?? pay.error} />
            <p className="text-xs text-gray-500">Test mode only. No real money is processed.</p>
          </div>
        ) : null}
      </QueryState>
    </Card>
  );
}

export function BillingDashboard() {
  const { request } = useAuth();
  const [status, setStatus] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ['invoices', status],
    queryFn: () => request<Paged<InvoiceSummary>>(`/invoices?limit=50${status ? `&status=${status}` : ''}`),
  });

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Billing</h1>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Invoices" actions={
          <label className="text-sm">
            <span className="sr-only">Status</span>
            <select className={inputCls + ' mt-0'} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All</option><option value="draft">Draft</option><option value="issued">Issued</option>
              <option value="paid">Paid</option><option value="void">Void</option>
            </select>
          </label>
        }>
          <QueryState isPending={q.isPending} error={q.error} isEmpty={q.data?.data.length === 0} emptyText="No invoices.">
            <ul className="divide-y divide-gray-100">
              {q.data?.data.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-2 py-2">
                  <div>
                    <p className="font-medium">{i.invoice_no}</p>
                    <p className="text-sm text-gray-600">{i.first_name} {i.last_name} - {i.mrn} - {i.total_amount}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={i.status} />
                    <Button variant="secondary" onClick={() => setSelected(i.id)}>Open</Button>
                  </div>
                </li>
              ))}
            </ul>
          </QueryState>
        </Card>
        {selected ? <InvoiceDetailCard key={selected} id={selected} /> : null}
      </div>
    </div>
  );
}