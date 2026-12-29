import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ShieldCheck } from 'lucide-react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthFooter } from './AuthFooter';
import { AuthHeader } from './AuthHeader';
import { ButtonLink } from './ButtonLink';
import { CheckboxField } from './CheckboxField';
import { FeatureCard } from './FeatureCard';
import { FormField } from './FormField';
import { GoogleAuthButton } from './GoogleAuthButton';
import { Modal } from './Modal';
import { OTPInput } from './OTPInput';
import { PasswordInput } from './PasswordInput';
import { PasswordStrength } from './PasswordStrength';
import { TestimonialCard } from './TestimonialCard';

describe('Molecular Components', () => {
  afterEach(() => {
    cleanup();
  });

  it('FormField composes Label, Input, and FormError with accessible links', () => {
    render(
      <FormField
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
    expect(screen.getByText(/action required/i)).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Club name is required.',
    );
  });

  it('PasswordInput toggles visibility and keeps toggle visible on error', async () => {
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

  it('CheckboxField and Modal render accessible roles and handle close', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(
      <>
        <CheckboxField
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

    expect(screen.getByRole('checkbox')).toBeChecked();
    expect(screen.getByRole('dialog')).toHaveTextContent('Modal body text');

    await user.click(screen.getByRole('button', { name: /close dialog/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Modal renders in a document.body portal with centered viewport overlay, focus trap, scroll lock, and focus restoration', async () => {
    const user = userEvent.setup();
    const { useState } = await import('react');

    function ModalHarness() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <div data-testid="transformed-ancestor" className="animate-fade-in-up">
            <button type="button" onClick={() => setOpen(true)}>
              Open Trigger
            </button>
            <Modal
              isOpen={open}
              title="Portal Dialog"
              onClose={() => setOpen(false)}
              footer={
                <button type="button" onClick={() => setOpen(false)}>
                  Confirm Action
                </button>
              }
            >
              <input aria-label="Dialog Input" />
            </Modal>
          </div>
        </div>
      );
    }

    render(<ModalHarness />);
    const trigger = screen.getByRole('button', { name: /open trigger/i });
    await user.click(trigger);

    const overlay = screen.getByTestId('modal-overlay');
    const dialog = screen.getByRole('dialog', { name: /portal dialog/i });

    expect(overlay.parentElement).toBe(document.body);
    expect(
      screen.getByTestId('transformed-ancestor').contains(overlay),
    ).toBe(false);
    expect(overlay.className).toContain('fixed');
    expect(overlay.className).toContain('inset-0');
    expect(overlay.className).toContain('z-50');
    expect(overlay.className).toContain('items-center');
    expect(overlay.className).toContain('justify-center');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(document.body.style.overflow).toBe('hidden');
    expect(dialog).toHaveFocus();

    // Tab cycles strictly within modal controls
    await user.tab();
    expect(screen.getByRole('button', { name: /close dialog/i })).toHaveFocus();
    await user.tab();
    expect(screen.getByLabelText(/dialog input/i)).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: /confirm action/i })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: /close dialog/i })).toHaveFocus();

    // Escape closes and restores focus to trigger + releases body scroll lock
    await user.keyboard('{Escape}');
    expect(
      screen.queryByRole('dialog', { name: /portal dialog/i }),
    ).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe('');
    expect(trigger).toHaveFocus();
  });

  it('PasswordStrength renders score and requirement pills purely from props', () => {
    render(
      <PasswordStrength
        score={4}
        label="STRONG (4/4)"
        showRequirements
        requirements={[
          { label: '8+ chars', met: true },
          { label: 'Uppercase', met: true },
          { label: 'Lowercase', met: true },
          { label: 'Number', met: true },
          { label: 'Symbol', met: true },
        ]}
      />,
    );

    const bar = screen.getByRole('progressbar', { name: /password strength/i });
    expect(bar).toHaveAttribute('aria-valuenow', '4');
    expect(screen.getByText('STRONG (4/4)')).toBeInTheDocument();
    expect(screen.getByText('8+ chars')).toBeInTheDocument();
  });

  it('GoogleAuthButton delegates click action cleanly via callback prop', async () => {
    const user = userEvent.setup();
    const onStart = vi.fn();

    render(<GoogleAuthButton onStart={onStart} />);

    expect(screen.getByText('OR')).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: /continue with google/i }),
    );
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole('button', { name: /redirecting to google/i }),
    ).toBeDisabled();
  });

  it('AuthHeader, AuthFooter, ButtonLink, FeatureCard, and TestimonialCard render content cleanly', () => {
    render(
      <MemoryRouter>
        <AuthHeader
          title="SCOUT PORTAL"
          subtitle="Verified session"
          badgeText="ACTIVE"
          badgeTone="emerald"
        />
        <FeatureCard
          icon={<ShieldCheck className="h-4 w-4" />}
          title="Direct Invites"
          description="Official selection trials"
        />
        <TestimonialCard
          initials="RS"
          authorName="Rahul Sharma"
          badgeText="U-21 STRIKER"
          quote="Scouted fast."
        />
        <ButtonLink to="/login">GO LOGIN</ButtonLink>
        <AuthFooter
          promptText="Already registered?"
          linkLabel="SIGN IN"
          linkTo="/login"
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: /scout portal/i })).toBeInTheDocument();
    expect(screen.getByText('ACTIVE')).toBeInTheDocument();
    expect(screen.getByText('Direct Invites')).toBeInTheDocument();
    expect(screen.getByText('Rahul Sharma')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /go login/i })).toHaveAttribute(
      'href',
      '/login',
    );
    expect(screen.getByRole('link', { name: /sign in/i })).toHaveAttribute(
      'href',
      '/login',
    );
  });
});
