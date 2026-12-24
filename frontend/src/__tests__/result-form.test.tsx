import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ResultForm } from '@/components/ResultForm';

describe('ResultForm (lab)', () => {
  it('requires the MRN from the sample label and a numeric value', async () => {
    const onSubmit = vi.fn();
    render(<ResultForm onSubmit={onSubmit} />);
    await userEvent.setup().click(screen.getByRole('button', { name: /save result/i }));
    expect(await screen.findByText('Type the MRN from the sample label')).toBeInTheDocument();
    expect(screen.getByText('Enter a number')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('sends typed numbers when the form is valid', async () => {
    const onSubmit = vi.fn();
    const user = userEvent.setup();
    render(<ResultForm onSubmit={onSubmit} />);
    await user.type(screen.getByLabelText(/mrn on sample label/i), 'MRN-0003');
    await user.type(screen.getByLabelText(/result value/i), '11.5');
    await user.type(screen.getByLabelText(/reference low/i), '13');
    await user.type(screen.getByLabelText(/reference high/i), '17');
    await user.click(screen.getByRole('button', { name: /save result/i }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ patient_mrn: 'MRN-0003', value_numeric: 11.5, reference_low: 13, reference_high: 17 }),
      expect.anything(),
    );
  });
});