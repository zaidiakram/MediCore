export type Role = 'patient' | 'receptionist' | 'doctor' | 'nurse' | 'lab_technician' | 'billing_officer' | 'admin';

export interface Me {
  id: string; email: string; role: Role;
  first_name: string | null; last_name: string | null;
  staff_id: string | null; patient_id: string | null;
}
export interface Paged<T> { data: T[]; meta: { page: number; limit: number; total: number } }
export interface Appointment {
  id: string; patient_id: string; patient_name: string; doctor_id: string; doctor_name: string;
  starts_at: string; ends_at: string; status: string; reason: string | null;
}
export interface Patient {
  id: string; mrn: string; first_name: string; last_name: string;
  date_of_birth?: string; gender?: string; phone?: string | null; email?: string | null; address?: string | null;
}
export interface Doctor { id: string; first_name: string; last_name: string; specialty: string | null; department_name: string | null }
export interface Department { id: string; name: string }
export interface Slot { local_time: string; starts_at: string; ends_at: string }
export interface Consent { id: string; consent_type: string; status: string; granted_at: string; revoked_at: string | null }
export interface LabOrder {
  id: string; test_code: string; test_name: string; status: string; ordered_at: string;
  mrn: string; first_name: string; last_name: string;
}
export interface InvoiceSummary {
  id: string; invoice_no: string; status: string; issued_at: string | null;
  mrn: string; first_name: string; last_name: string; total_amount: string;
}
export interface InvoiceDetail {
  id: string; invoice_no: string; status: string; currency: string; total_amount: string;
  items: { id: string; description: string; quantity: number; unit_price: string }[];
  payment: { id: string; amount: string; method: string; reference: string } | null;
}
export interface Encounter {
  id: string; status: string; started_at: string;
  diagnoses: { id: string; code: string; description: string }[];
  prescriptions: { id: string; medication_name: string; dosage: string; frequency: string; duration_days: number; status: string }[];
}