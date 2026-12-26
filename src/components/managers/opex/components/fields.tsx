import { ReactNode } from 'react';
import { Input, Select, Text } from 'ui';
import { opexCategorySelectOptions, opexCurrencyOptions } from '../utils/options';

// Shared OPEX form primitives, used by both the creation wizard and the edit modals so the two
// creation/edit paths can never drift (same category set, same currency list, same styling).

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
}) {
  return (
    <label className='flex flex-col gap-1'>
      <Text size='micro' variant='label' tracking='label' component='span' className='uppercase'>
        {label}
      </Text>
      {children}
      {error ? (
        <Text variant='error' size='micro' component='span'>
          {error}
        </Text>
      ) : hint ? (
        <Text variant='label' size='micro' component='span'>
          {hint}
        </Text>
      ) : null}
    </label>
  );
}

// Category is a CLOSED set backend-side — a native select prevents the "invalid opex category"
// InvalidArgument a free-text field used to allow.
export function CategorySelect({
  value,
  onChange,
  id,
}: {
  value: string;
  onChange: (v: string) => void;
  id?: string;
}) {
  return (
    <Select native id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      {opexCategorySelectOptions.map((c) => (
        <option key={c.value} value={c.value}>
          {c.label}
        </option>
      ))}
    </Select>
  );
}

export function CurrencySelect({
  value,
  onChange,
  id,
}: {
  value: string;
  onChange: (v: string) => void;
  id?: string;
}) {
  return (
    <Select native id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      {opexCurrencyOptions.map((c) => (
        <option key={c.value} value={c.value}>
          {c.value}
        </option>
      ))}
    </Select>
  );
}

export function AmountInput({
  value,
  onChange,
  id,
  autoFocus,
  invalid,
}: {
  value: string;
  onChange: (v: string) => void;
  id?: string;
  autoFocus?: boolean;
  invalid?: boolean;
}) {
  return (
    <Input
      id={id}
      type='number'
      step='0.01'
      min='0'
      inputMode='decimal'
      placeholder='0.00'
      autoFocus={autoFocus}
      aria-invalid={invalid || undefined}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

export function MonthInput({
  value,
  onChange,
  id,
  min,
  invalid,
}: {
  value: string;
  onChange: (v: string) => void;
  id?: string;
  min?: string;
  invalid?: boolean;
}) {
  return (
    <Input
      id={id}
      type='month'
      value={value}
      min={min}
      aria-invalid={invalid || undefined}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}
