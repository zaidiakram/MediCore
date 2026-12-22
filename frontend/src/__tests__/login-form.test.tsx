import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LoginForm } from '@/components/LoginForm';
import { ApiError } from '@/lib/api';

describe('LoginForm', () => {
  it('shows validation errors and does not call the API for empty input', async () => {
    const onLogin = vi.fn();
    render(<LoginForm onLogin={onLogin} />);
    await userEvent.setup().click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByText('Email is required')).toBeInTheDocument();
    expect(screen.getByText('Password is required')).toBeInTheDocument();
    expect(onLogin).not.toHaveBeenCalled();
  });

  it('rejects an invalid email', async () => {
    const onLogin = vi.fn();
    const user = userEvent.setup();
    render(<LoginForm onLogin={onLogin} />);
    await user.type(screen.getByLabelText(/^email/i), 'not-an-email');
    await user.type(screen.getByLabelText(/^password/i), 'x');
    await user.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByText('Enter a valid email')).toBeInTheDocument();
    expect(onLogin).not.toHaveBeenCalled();
  });

  it('sends the trimmed email and password', async () => {
    const onLogin = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<LoginForm onLogin={onLogin} />);
    await user.type(screen.getByLabelText(/^email/i), '  dr.mehta@medicore.test  ');
    await user.type(screen.getByLabelText(/^password/i), 'Password@123');
    await user.click(screen.getByRole('button', { name: /sign in/i }));
    expect(onLogin).toHaveBeenCalledWith('dr.mehta@medicore.test', 'Password@123');
  });

  it('shows the server error message (failure path)', async () => {
    const onLogin = vi.fn().mockRejectedValue(new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect'));
    const user = userEvent.setup();
    render(<LoginForm onLogin={onLogin} />);
    await user.type(screen.getByLabelText(/^email/i), 'dr.mehta@medicore.test');
    await user.type(screen.getByLabelText(/^password/i), 'wrong');
    await user.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect');
  });
});