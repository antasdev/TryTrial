import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AuthenticationTemplate } from './AuthenticationTemplate';
import { CenteredStatusTemplate } from './CenteredStatusTemplate';

describe('Template Components', () => {
  afterEach(() => {
    cleanup();
  });

  it('AuthenticationTemplate renders branding and main slots independently', () => {
    render(
      <AuthenticationTemplate branding={<aside>Branding Slot</aside>}>
        <section>Form Slot</section>
      </AuthenticationTemplate>,
    );

    expect(screen.getByText('Branding Slot')).toBeInTheDocument();
    expect(screen.getByText('Form Slot')).toBeInTheDocument();
  });

  it('CenteredStatusTemplate renders centered status slot', () => {
    render(
      <CenteredStatusTemplate>
        <div>Session Loading</div>
      </CenteredStatusTemplate>,
    );

    expect(screen.getByRole('main')).toHaveTextContent('Session Loading');
  });
});
