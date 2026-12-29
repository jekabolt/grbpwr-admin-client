import * as Popover from '@radix-ui/react-popover';
import { format, isValid, parseISO } from 'date-fns';
import { useRef, useState } from 'react';
import { FIELD_FRAME, FIELD_HEIGHT } from './input';
import { DayPicker, type DateRange } from 'react-day-picker';
import 'react-day-picker/style.css';
import { cn } from 'lib/utility';
import { Arrow } from '../icons/arrow';
import { Button } from './button';
import { PopoverContent } from './popover';
import { Close } from './close';

interface DatePickerProps {
  id?: string;
  value?: Date;
  onChange: (date: Date | undefined) => void;
  disabled?: boolean;
  placeholder?: string;
  /**
   * Chip row look: one 11px uppercase line, short date (`31 JUL 2026`), no underline, the clear ×
   * and the arrow in the text colour — so a red (overdue) chip stays red end to end.
   */
  compact?: boolean;
  /** Distinguish several date fields that share the same empty text. */
  label?: string;
  /** Select-sized field for dense filter rows. */
  boxed?: boolean;
}

const BOXED_TRIGGER = cn(FIELD_FRAME, FIELD_HEIGHT, 'ui-menu-row uppercase');

const rangeDate = (value?: string): Date | undefined => {
  if (!value) return undefined;
  const date = parseISO(value);
  return isValid(date) ? date : undefined;
};

const isoDate = (value?: Date): string => (value ? format(value, 'yyyy-MM-dd') : '');

const yearSuffix = (date: Date): string =>
  date.getFullYear() === new Date().getFullYear() ? '' : ` ${format(date, 'yyyy')}`;

function rangeLabel(from?: Date, to?: Date): string {
  if (from && to) {
    const sameMonth = from.getFullYear() === to.getFullYear() && from.getMonth() === to.getMonth();
    if (sameMonth) return `${format(from, 'dd')}–${format(to, 'dd MMM')}${yearSuffix(to)}`;

    const fromYear = from.getFullYear() === to.getFullYear() ? '' : yearSuffix(from);
    return `${format(from, 'dd MMM')}${fromYear}–${format(to, 'dd MMM')}${yearSuffix(to)}`;
  }
  if (from) return `from ${format(from, 'dd MMM')}${yearSuffix(from)}`;
  if (to) return `to ${format(to, 'dd MMM')}${yearSuffix(to)}`;
  return '';
}

// Monochrome, portalled date field. The calendar internals are themed globally
// via `.rdp-*` overrides in global.css; here we theme the trigger + popover
// surface. Rendered through a Portal at z-[var(--z-popover)] so it clears the create/edit
// modal (z-50) and escapes its overflow/stacking context.
export function DatePicker({
  id,
  value,
  onChange,
  disabled,
  placeholder = 'pick a date',
  compact,
  label,
  boxed,
}: DatePickerProps) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const display = value ? format(value, compact ? 'd MMM yyyy' : 'PPP') : placeholder;

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <span className='flex w-full min-w-0 items-center gap-1'>
        <Popover.Trigger asChild>
          <Button
            id={id}
            ref={trigger}
            variant='surface'
            disabled={disabled}
            aria-label={label ? `${label} · ${display}` : undefined}
            className={cn(
              'flex min-w-0 flex-1 items-center justify-between gap-2 bg-bgColor text-left text-textBaseSize disabled:opacity-50',
              boxed
                ? BOXED_TRIGGER
                : compact
                  ? 'min-h-8 border-b-0 bg-transparent py-0 text-control uppercase leading-none tracking-label focus:outline-none'
                  : 'min-h-8 border-b border-borderColor py-1 focus:outline-none',
            )}
          >
            <span className={cn('min-w-0 truncate', !value && 'text-labelColor')}>{display}</span>
            {!value && (
              // Та же стрелка, что у Select: один глиф раскрытия на весь экран.
              <span
                aria-hidden
                className={cn('shrink-0 rotate-180', compact ? 'text-current' : 'text-textColor')}
              >
                <Arrow />
              </span>
            )}
          </Button>
        </Popover.Trigger>
        {value && (
          <Close
            aria-label='clear date'
            disabled={disabled}
            className={cn(
              !boxed && '[@media(pointer:coarse)]:size-11',
              compact && 'text-current',
              boxed && 'border border-borderColor bg-bgColor',
            )}
            onClick={() => {
              onChange(undefined);
              trigger.current?.focus({ preventScroll: true });
            }}
          />
        )}
      </span>
      <PopoverContent
        noTail
        sideOffset={4}
        className='w-max max-w-[calc(100vw-1rem)] text-textColor'
      >
        <DayPicker
          mode='single'
          weekStartsOn={1}
          showOutsideDays
          selected={value}
          defaultMonth={value}
          onSelect={(d) => {
            onChange(d);
            if (d) setOpen(false);
          }}
          disabled={disabled}
        />
      </PopoverContent>
    </Popover.Root>
  );
}

export function DateRangePicker({
  from,
  to,
  onChange,
  placeholder = 'dates',
  className,
}: {
  from?: string;
  to?: string;
  onChange: (from: string, to: string) => void;
  placeholder?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const fromDate = rangeDate(from);
  const toDate = rangeDate(to);
  const label = rangeLabel(fromDate, toDate);
  const hasValue = !!fromDate || !!toDate;

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <div className={cn('flex min-w-0 w-full items-center gap-1', className)}>
        <Popover.Trigger asChild>
          <Button
            ref={trigger}
            type='button'
            variant='surface'
            aria-label={placeholder}
            className={cn(
              BOXED_TRIGGER,
              'flex flex-1 items-center justify-between gap-2 text-left',
            )}
          >
            <span className={cn('min-w-0 truncate whitespace-nowrap', !label && 'text-labelColor')}>
              {label || placeholder}
            </span>
            {!hasValue && (
              <span aria-hidden className='shrink-0 rotate-180 text-textColor'>
                <Arrow />
              </span>
            )}
          </Button>
        </Popover.Trigger>
        {hasValue && (
          <Close
            aria-label='clear dates'
            className='border border-borderColor bg-bgColor'
            onClick={() => {
              onChange('', '');
              trigger.current?.focus({ preventScroll: true });
            }}
          />
        )}
      </div>
      <PopoverContent
        noTail
        sideOffset={4}
        className='w-max max-w-[calc(100vw-1rem)] text-textColor'
      >
        <RangeCalendar
          from={fromDate}
          to={toDate}
          onChange={(f, t) => {
            onChange(isoDate(f), isoDate(t));
            if (f && t && f.getTime() !== t.getTime()) setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover.Root>
  );
}

/** The range calendar of `DateRangePicker` on its own, for a surface that already exists. */
export function RangeCalendar({
  from,
  to,
  onChange,
}: {
  from?: Date;
  to?: Date;
  /** `day` is the day that was clicked, for a caller that starts a fresh range on it. */
  onChange: (from?: Date, to?: Date, day?: Date) => void;
}) {
  return (
    <DayPicker
      mode='range'
      weekStartsOn={1}
      showOutsideDays
      selected={{ from, to } as DateRange}
      defaultMonth={from ?? to}
      onSelect={(range, day) => onChange(range?.from, range?.to, day)}
    />
  );
}
