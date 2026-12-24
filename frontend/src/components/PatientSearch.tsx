'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth';
import type { Paged, Patient } from '@/lib/types';
import { Button, Card, QueryState, inputCls } from './ui';

export function PatientSearch({ onSelect }: { onSelect?: (p: Patient) => void }) {
  const { request } = useAuth();
  const [term, setTerm] = useState('');
  const [search, setSearch] = useState('');
  const q = useQuery({
    queryKey: ['patients', search],
    queryFn: () => request<Paged<Patient>>(`/patients?limit=20${search ? `&search=${encodeURIComponent(search)}` : ''}`),
  });

  return (
    <Card title="Find patient">
      <form className="mb-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); setSearch(term.trim()); }}>
        <label className="sr-only" htmlFor="patient-search">Name or MRN</label>
        <input id="patient-search" placeholder="Name or MRN" className={inputCls + ' mt-0'} value={term} onChange={(e) => setTerm(e.target.value)} />
        <Button type="submit">Search</Button>
      </form>
      <QueryState isPending={q.isPending} error={q.error} isEmpty={q.data?.data.length === 0} emptyText="No patients found.">
        <table className="w-full text-left text-sm">
          <thead><tr className="text-gray-600"><th className="py-1">MRN</th><th>Name</th><th>Date of birth</th><th /></tr></thead>
          <tbody>
            {q.data?.data.map((p) => (
              <tr key={p.id} className="border-t border-gray-100">
                <td className="py-1">{p.mrn}</td>
                <td>{p.first_name} {p.last_name}</td>
                <td>{p.date_of_birth}</td>
                <td className="text-right">{onSelect ? <Button variant="secondary" onClick={() => onSelect(p)}>Select</Button> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-gray-600">Showing {q.data?.data.length} of {q.data?.meta.total}</p>
      </QueryState>
    </Card>
  );
}