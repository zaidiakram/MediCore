'use client';

import { useState } from 'react';
import { AppointmentList, CheckInButton, DateFilter } from '../Appointments';
import { EncounterPanel, StartEncounterButton } from '../Encounter';
import { PatientRecord } from '../PatientRecord';
import { Button, Card } from '../ui';

export function ClinicianDashboard({ role }: { role: 'doctor' | 'nurse' }) {
  const [date, setDate] = useState('');
  const [patientId, setPatientId] = useState<string | null>(null);
  const [encounterId, setEncounterId] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{role === 'doctor' ? 'Doctor workspace' : 'Nurse workspace'}</h1>
      <DateFilter value={date} onChange={setDate} />
      <div className="grid gap-4 lg:grid-cols-2">
        <AppointmentList
          title={role === 'doctor' ? 'My appointments' : 'Department appointments'}
          date={date || undefined}
          renderActions={(a) => (
            <>
              <Button variant="secondary" onClick={() => { setPatientId(a.patient_id); setEncounterId(null); }}>View patient</Button>
              {role === 'nurse' && a.status === 'scheduled' ? <CheckInButton id={a.id} /> : null}
              {role === 'doctor' && a.status === 'checked_in'
                ? <StartEncounterButton appointmentId={a.id} onStarted={(id) => { setEncounterId(id); setPatientId(a.patient_id); }} />
                : null}
            </>
          )}
        />
        <div className="space-y-4">
          {patientId
            ? <PatientRecord patientId={patientId} />
            : <Card title="Patient record"><p className="text-sm text-gray-600">Choose View patient on an appointment.</p></Card>}
          {encounterId ? <EncounterPanel encounterId={encounterId} /> : null}
        </div>
      </div>
    </div>
  );
}