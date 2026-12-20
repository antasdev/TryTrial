import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Alert } from './Alert';
import { Badge } from './Badge';
import { Button } from './Button';
import { Card } from './Card';
import { Checkbox } from './Checkbox';
import { Divider } from './Divider';
import { FormError } from './FormError';
import { Input } from './Input';
import { Label } from './Label';
import { Loader } from './Loader';

describe('Atomic UI Primitives', () => {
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

  it('Input primitive renders native input, adornments, disabled, and error state', () => {
    render(
      <Input
        aria-label="Player handle"
        hasError
        disabled
        leftAdornment={<span>@</span>}
        placeholder="rahul_striker9"
      />,
    );

    const input = screen.getByLabelText(/player handle/i);
    expect(input).toBeDisabled();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('@')).toBeInTheDocument();
  });

  it('Label supports required indicator, error badge, and rightLabel', () => {
    const { rerender } = render(
      <Label htmlFor="club" required rightLabel="Optional helper">
        CLUB NAME
      </Label>,
    );

    expect(screen.getByText(/club name/i)).toBeInTheDocument();
    expect(screen.getByText('*')).toBeInTheDocument();
    expect(screen.getByText(/optional helper/i)).toBeInTheDocument();

    rerender(
      <Label htmlFor="club" required showErrorStatus rightLabel="Optional helper">
        CLUB NAME
      </Label>,
    );

    expect(screen.getByText(/action required/i)).toBeInTheDocument();
    expect(screen.queryByText(/optional helper/i)).not.toBeInTheDocument();
  });

  it('Checkbox, Alert, FormError, Loader, Badge, Divider, and Card render cleanly', () => {
    render(
      <Card tone="success">
        <Badge tone="emerald" showDot>
          VERIFIED
        </Badge>
        <Alert variant="success">Profile saved</Alert>
        <Checkbox
          id="atom-consent"
          aria-label="Consent"
          checked={true}
          onChange={() => undefined}
        />
        <FormError id="atom-err" message="Field required" />
        <Loader size="sm" label="Syncing" />
        <Divider label="OR" />
      </Card>,
    );

    expect(screen.getByText('VERIFIED')).toBeInTheDocument();
    expect(screen.getAllByRole('status')).toHaveLength(2);
    expect(screen.getByRole('checkbox', { name: /consent/i })).toBeChecked();
    expect(screen.getByRole('alert')).toHaveTextContent('Field required');
    expect(screen.getByText('OR')).toBeInTheDocument();
  });
});
