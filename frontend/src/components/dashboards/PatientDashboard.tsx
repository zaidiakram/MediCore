'use client';

import { useAuth } from '@/lib/auth';
import { AppointmentList } from '../Appointments';
import { BookAppointment } from '../BookAppointment';
import { ConsentPanel } from '../ConsentPanel';
import { PatientRecord } from '../PatientRecord';

export function PatientDashboard() {
  const { user } = useAuth();
  const patientId = user?.patient_id;
  if (!patientId) return <p role="alert">No patient profile is linked to this account.</p>;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Patient portal</h1>
      <div className="grid gap-4 lg:grid-cols-2">
        <PatientRecord patientId={patientId} title="My details" />
        <AppointmentList title="My appointments" />
        <BookAppointment patientId={patientId} />
        <ConsentPanel patientId={patientId} />
      </div>
    </div>
  );
}