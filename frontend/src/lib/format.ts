import type { Role } from './types';

const TZ = 'Asia/Kolkata';

export const formatDateTime = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: TZ }).format(new Date(iso));

// YYYY-MM-DD in the hospital time zone
export const todayIST = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());

export const roleLabel: Record<Role, string> = {
  patient: 'Patient',
  receptionist: 'Receptionist',
  doctor: 'Doctor',
  nurse: 'Nurse',
  lab_technician: 'Lab technician',
  billing_officer: 'Billing officer',
  admin: 'Administrator',
};