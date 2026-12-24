'use client';

import { useState } from 'react';
import type { Patient } from '@/lib/types';
import { AppointmentList, CancelButton, CheckInButton, DateFilter } from '../Appointments';
import { BookAppointment } from '../BookAppointment';
import { ConsentPanel } from '../ConsentPanel';
import { PatientSearch } from '../PatientSearch';
import { RegisterPatientForm } from '../RegisterPatientForm';
import { Card } from '../ui';

export function ReceptionDashboard() {
  const [selected, setSelected] = useState<Patient | null>(null);
  const [date, setDate] = useState('');

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Front desk</h1>
      <div className="grid gap-4 lg:grid-cols-2">
        <PatientSearch onSelect={setSelected} />
        <RegisterPatientForm onRegistered={setSelected} />
      </div>

      {selected ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-4">
            <Card title="Selected patient">
              <p className="text-sm">{selected.first_name} {selected.last_name} ({selected.mrn})</p>
            </Card>
            <BookAppointment patientId={selected.id} />
          </div>
          <ConsentPanel patientId={selected.id} />
        </div>
      ) : null}

      <DateFilter value={date} onChange={setDate} />
      <AppointmentList
        title="All appointments"
        date={date || undefined}
        renderActions={(a) => (
          <>
            {a.status === 'scheduled' ? <CheckInButton id={a.id} /> : null}
            {a.status === 'scheduled' || a.status === 'checked_in' ? <CancelButton id={a.id} /> : null}
          </>
        )}
      />
    </div>
  );
}