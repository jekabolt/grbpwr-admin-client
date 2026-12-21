import { useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { Button, Input } from 'ui';

export function Options({
  label,
  items,
  selected,
  choose,
}: {
  label: string;
  items: readonly string[];
  selected: number;
  choose: (index: number) => void;
}) {
  return (
    <div className='lp-options' role='group' aria-label={label}>
      {items.map((item, i) => (
        <Button key={item} aria-pressed={i === selected} onClick={() => choose(i)}>
          {item}
        </Button>
      ))}
    </div>
  );
}

export function Amount({
  label,
  unit,
  min,
  max,
  step,
  value,
  onChange,
}: {
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
}) {
  const [draft, setDraft] = useState<string>();
  return (
    <label className='lp-amount'>
      <span>{label}</span>
      <span>
        <Input
          type='number'
          inputMode={step < 1 ? 'decimal' : 'numeric'}
          min={min}
          max={max}
          step={step}
          value={draft ?? value}
          aria-label={label}
          onChange={(e: ChangeEvent<HTMLInputElement>) => {
            setDraft(e.target.value);
            if (e.target.validity.valid && e.target.value !== '') onChange(e.target.valueAsNumber);
          }}
          onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
          onBlur={() => setDraft(undefined)}
        />
        <span>{unit}</span>
      </span>
    </label>
  );
}
