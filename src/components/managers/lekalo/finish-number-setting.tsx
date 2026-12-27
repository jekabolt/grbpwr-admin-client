import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { StepButtons } from 'components/shared/zoom-controls';
import { ConfirmationModal, Input, Text } from 'ui';

export function FinishNumberSetting({
  label,
  value,
  min,
  max,
  error,
  stepButtons,
  integer = false,
  readOnly = false,
  commitOnBlur = false,
  onChange,
  onInvalid,
}: {
  label: string;
  value: number;
  min: number;
  max?: number;
  error: string;
  stepButtons?: { name: string; step: number };
  integer?: boolean;
  readOnly?: boolean;
  commitOnBlur?: boolean;
  onChange: (value: number) => void;
  onInvalid?: (invalid: boolean) => void;
}) {
  const hint = useId();
  const [draft, setDraft] = useState<string>();
  const currentValidation = useRef({ invalid: false, onInvalid });
  currentValidation.current.onInvalid = onInvalid;
  useEffect(
    () => () => {
      if (currentValidation.current.invalid) currentValidation.current.onInvalid?.(false);
    },
    [],
  );
  const invalid = draft !== undefined && currentValidation.current.invalid;
  const input = (
    <Input
      name={stepButtons?.name}
      className={stepButtons ? 'w-16 text-center' : undefined}
      type='number'
      min={min}
      max={max}
      step={stepButtons?.step ?? (integer ? 1 : 'any')}
      readOnly={readOnly}
      value={draft ?? Number(value.toFixed(3))}
      aria-label={label}
      aria-invalid={invalid || undefined}
      aria-describedby={invalid ? hint : undefined}
      onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
        const raw = event.currentTarget.value;
        const next = Number(raw);
        const valid =
          raw !== '' &&
          Number.isFinite(next) &&
          next >= min &&
          (max === undefined || next <= max) &&
          (!integer || Number.isInteger(next));
        setDraft(raw);
        currentValidation.current.invalid = !valid;
        onInvalid?.(!valid);
        if (valid && !commitOnBlur) onChange(next);
      }}
      onBlur={() => {
        if (invalid) return;
        if (commitOnBlur && draft !== undefined && Number(draft) !== value) onChange(Number(draft));
        setDraft(undefined);
      }}
    />
  );
  const message = invalid && (
    <Text id={hint} component='span' role='alert' variant='errorLabel'>
      {error}
    </Text>
  );
  if (stepButtons) {
    const { name, step } = stepButtons;
    const change = (next: number) => {
      setDraft(undefined);
      currentValidation.current.invalid = false;
      onInvalid?.(false);
      onChange(next);
    };
    return (
      <div className='flex min-w-0 flex-wrap items-center gap-2 text-micro'>
        <label htmlFor={name}>{label}</label>
        <StepButtons
          decreaseLabel={`Decrease ${label}`}
          increaseLabel={`Increase ${label}`}
          canDecrease={!readOnly && value - step >= min}
          canIncrease={!readOnly && (max === undefined || value + step <= max)}
          onDecrease={() => change(value - step)}
          onIncrease={() => change(value + step)}
        >
          {input}
        </StepButtons>
        {message}
      </div>
    );
  }
  return (
    <label className='grid min-w-0 content-start gap-1 text-micro'>
      {label}
      {input}
      {message}
    </label>
  );
}

export type FinishFieldValidation = (field: string, invalid: boolean) => void;

export function useFinishFieldValidation() {
  const [fields, setFields] = useState<readonly string[]>([]);
  return {
    valid: !fields.length,
    report: (field: string, invalid: boolean) =>
      setFields((prior) =>
        invalid
          ? prior.includes(field)
            ? prior
            : [...prior, field]
          : prior.filter((item) => item !== field),
      ),
    reset: () => setFields([]),
  };
}

export function FinishValidationNotice() {
  return (
    <p role='status' className='border-t border-hairline px-2.5 py-1.5 text-micro text-error'>
      Check the highlighted fields.
    </p>
  );
}

export function FinishSettingsDialog({
  children,
  ...props
}: Omit<ComponentProps<typeof ConfirmationModal>, 'children'> & {
  children: (report: FinishFieldValidation) => ReactNode;
}) {
  const validation = useFinishFieldValidation();
  const opener = useRef(document.activeElement);
  return (
    <ConfirmationModal
      {...props}
      confirmDisabled={!validation.valid || props.confirmDisabled}
      onCloseAutoFocus={
        props.onCloseAutoFocus ??
        ((event) => {
          if (
            !(opener.current instanceof HTMLElement || opener.current instanceof SVGElement) ||
            !opener.current.isConnected
          )
            return;
          event.preventDefault();
          opener.current.focus({ preventScroll: true });
        })
      }
      dock={validation.valid && !props.confirmDisabled ? props.dock : <FinishValidationNotice />}
    >
      {children(validation.report)}
    </ConfirmationModal>
  );
}
