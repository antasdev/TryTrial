import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OTPInput } from '../auth/OTPInput';
import { Alert } from './Alert';
import { Button } from './Button';
import { Checkbox } from './Checkbox';
import { Input } from './Input';
import { Modal } from './Modal';
import { PasswordInput } from './PasswordInput';

describe('Reusable Common & Auth Components', () => {
  afterEach(() => {
    cleanup();
  });

  it('Button supports variants, loading state, and disabled state', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();

    const { rerender } = render(
      <Button variant="outline" onClick={onClick}>
        Submit
      </Button>,
    );

    const btn = screen.getByRole('button', { name: /submit/i });
    expect(btn).toBeEnabled();
    await user.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);

    rerender(
      <Button isLoading loadingText="Saving..." onClick={onClick}>
        Submit
      </Button>,
    );

    const loadingBtn = screen.getByRole('button', { name: /saving\.\.\./i });
    expect(loadingBtn).toBeDisabled();
    expect(loadingBtn).toHaveAttribute('aria-busy', 'true');
  });

  it('Input supports required indicator, error accessibility, and disabled state', () => {
    render(
      <Input
        id="club-name"
        label="CLUB NAME"
        required
        disabled
        error="Club name is required."
        placeholder="Bengaluru FC"
      />,
    );

    const input = screen.getByLabelText(/club name/i);
    expect(input).toBeDisabled();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', 'club-name-error');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Club name is required.',
    );
  });

  it('PasswordInput toggles visibility and displays error message', async () => {
    const user = userEvent.setup();

    render(
      <PasswordInput
        id="secret-pass"
        label="NEW PASSWORD"
        error="Too short."
      />,
    );

    const input = screen.getByLabelText(/^new password$/i);
    expect(input).toHaveAttribute('type', 'password');

    await user.click(
      screen.getByRole('button', { name: /show new password/i }),
    );
    expect(input).toHaveAttribute('type', 'text');
    expect(screen.getByRole('alert')).toHaveTextContent('Too short.');
  });

  it('OTPInput supports configurable length, numeric filter, paste, and error display', () => {
    const onChange = vi.fn();
    render(
      <OTPInput
        length={4}
        value=""
        onChange={onChange}
        error="Invalid 4-digit PIN"
      />,
    );

    expect(
      screen.getByRole('group', { name: /4-digit verification code/i }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('textbox')).toHaveLength(4);
    expect(screen.getByRole('alert')).toHaveTextContent('Invalid 4-digit PIN');

    fireEvent.paste(screen.getByLabelText('OTP digit 1'), {
      clipboardData: { getData: () => 'ab12cd34' },
    });
    expect(onChange).toHaveBeenCalledWith('1234');
  });

  it('Alert, Checkbox, and Modal render accessible roles and handle close', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(
      <>
        <Alert variant="success">Profile saved</Alert>
        <Checkbox
          id="consent"
          checked={true}
          onChange={() => undefined}
          label="Accept terms"
        />
        <Modal isOpen title="Policy" onClose={onClose}>
          Modal body text
        </Modal>
      </>,
    );

    expect(screen.getByRole('status')).toHaveTextContent('Profile saved');
    expect(screen.getByRole('checkbox')).toBeChecked();
    expect(screen.getByRole('dialog')).toHaveTextContent('Modal body text');

    await user.click(screen.getByRole('button', { name: /close dialog/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
