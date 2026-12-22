import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { ApiError } from '@/lib/api';

export const inputCls =
  'mt-1 w-full rounded border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-blue-700 focus:outline-none focus:ring-1 focus:ring-blue-700';

export function Card({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm" aria-label={title}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

type Variant = 'primary' | 'secondary' | 'danger';
const variants: Record<Variant, string> = {
  primary: 'bg-blue-700 text-white hover:bg-blue-800',
  secondary: 'border border-gray-300 bg-white text-gray-800 hover:bg-gray-100',
  danger: 'bg-red-700 text-white hover:bg-red-800',
};

export function Button({ variant = 'primary', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type="button"
      {...props}
      className={`rounded px-3 py-1.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-700 focus:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${className}`}
    />
  );
}

// Safe, user-friendly message. Never shows stack traces.
export function errorMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 403) return 'You do not have permission to see or do this.';
    return error.message;
  }
  return 'Something went wrong. Please try again.';
}

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  const details = error instanceof ApiError ? error.details : undefined;
  return (
    <div role="alert" className="rounded bg-red-50 p-2 text-sm text-red-800">
      <p>{errorMessage(error)}</p>
      {details?.length ? (
        <ul className="mt-1 list-disc pl-5">
          {details.map((d) => <li key={d.field + d.message}>{d.field}: {d.message}</li>)}
        </ul>
      ) : null}
    </div>
  );
}

export function Notice({ children }: { children: ReactNode }) {
  return <p role="status" className="rounded bg-green-50 p-2 text-sm text-green-800">{children}</p>;
}

// Loading / error / empty / content - used by every list
export function QueryState({ isPending, error, isEmpty, emptyText = 'Nothing to show.', children }: {
  isPending: boolean; error: unknown; isEmpty?: boolean; emptyText?: string; children: ReactNode;
}) {
  if (isPending) return <p role="status" className="text-sm text-gray-600">Loading...</p>;
  if (error) return <ErrorText error={error} />;
  if (isEmpty) return <p className="text-sm text-gray-600">{emptyText}</p>;
  return <>{children}</>;
}

const badgeColors: Record<string, string> = {
  scheduled: 'bg-blue-100 text-blue-800',
  checked_in: 'bg-amber-100 text-amber-900',
  completed: 'bg-green-100 text-green-800',
  finished: 'bg-green-100 text-green-800',
  paid: 'bg-green-100 text-green-800',
  granted: 'bg-green-100 text-green-800',
  in_progress: 'bg-amber-100 text-amber-900',
  issued: 'bg-blue-100 text-blue-800',
  cancelled: 'bg-gray-200 text-gray-700',
  revoked: 'bg-gray-200 text-gray-700',
  void: 'bg-gray-200 text-gray-700',
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${badgeColors[status] ?? 'bg-gray-100 text-gray-800'}`}>
      {status.split('_').join(' ')}
    </span>
  );
}

export function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <label className="block text-sm font-medium text-gray-700">
      {label}
      {children}
      {error ? <span role="alert" className="mt-1 block text-xs text-red-700">{error}</span> : null}
    </label>
  );
}