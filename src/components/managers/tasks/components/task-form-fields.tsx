import { addDays, format, startOfDay } from 'date-fns';
import { cn } from 'lib/utility';
import { useState } from 'react';
import { DayPicker } from 'react-day-picker';
import 'react-day-picker/style.css';
import { Button, Chip } from 'ui';
import { boardNameOf, useTaskBoards } from '../hooks/useTasks';
import { OptionRow, PickerSheet } from './task-form-shell';

/** Property chip footprint: 44px on the phone, compact on desktop. */
const PROP = 'min-h-11 px-3 md:[@media(pointer:fine)]:min-h-7';
/** A chip whose property is set: ink outline, not an ink fill (fill = toggle). */
const SET = 'border-textColor text-textColor';

// ── board ───────────────────────────────────────────────────────────────────────────────────

export function BoardPick({
  phone,
  value,
  onChange,
  quiet,
}: {
  phone: boolean;
  value: number;
  onChange: (id: number) => void;
  /** A grey underlined word instead of a framed chip — the new-task bar. */
  quiet?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { data: boards } = useTaskBoards();
  const label = `${boardNameOf(boards, value) || 'board'} ▾`;
  return (
    <PickerSheet
      phone={phone}
      open={open}
      onOpenChange={setOpen}
      title='board'
      trigger={
        quiet ? (
          <Button
            type='button'
            variant='underline'
            size='xs'
            aria-label='board'
            className='min-h-8 whitespace-nowrap text-labelColor hover:text-textColor'
          >
            {label}
          </Button>
        ) : (
          <Chip
            onClick={() => {}}
            className={cn(PROP, SET, 'md:[@media(pointer:fine)]:min-h-6')}
            aria-label='board'
          >
            {label}
          </Chip>
        )
      }
    >
      {(boards ?? []).map((b) => (
        <OptionRow
          key={b.id}
          selected={b.id === value}
          onClick={() => {
            onChange(b.id);
            setOpen(false);
          }}
        >
          {b.name}
        </OptionRow>
      ))}
    </PickerSheet>
  );
}

// ── dates ───────────────────────────────────────────────────────────────────────────────────

const iso = (d: Date) => startOfDay(d).toISOString();

export function DatePick({
  phone,
  value,
  onChange,
  name,
  emptyLabel,
  title,
  showName,
  quiet,
}: {
  phone: boolean;
  value: string | undefined;
  onChange: (next: string | undefined) => void;
  /** Accessible name of the chip. */
  name: string;
  emptyLabel: string;
  title: string;
  /** Prefix the value with the name («due 23 oct»). */
  showName?: boolean;
  /** A grey underlined word instead of a framed chip — the new-task bar. */
  quiet?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const date = value ? new Date(value) : undefined;
  const valid = date && !Number.isNaN(date.getTime()) ? date : undefined;
  const pick = (next: string | undefined) => {
    onChange(next);
    setOpen(false);
  };
  return (
    <PickerSheet
      phone={phone}
      open={open}
      onOpenChange={setOpen}
      title={title}
      trigger={
        quiet ? (
          <Button
            type='button'
            variant='underline'
            size='xs'
            aria-label={name}
            className='min-h-8 whitespace-nowrap text-labelColor hover:text-textColor'
          >
            {showName ? `${name} ` : ''}
            {valid ? format(valid, 'd MMM') : emptyLabel} ▾
          </Button>
        ) : (
          <Chip onClick={() => {}} className={cn(PROP, valid && SET)} aria-label={name}>
            {showName && <span className='text-labelColor'>{name}</span>}
            {valid ? format(valid, 'd MMM') : emptyLabel}
          </Chip>
        )
      }
    >
      <OptionRow onClick={() => pick(iso(new Date()))}>today</OptionRow>
      <OptionRow onClick={() => pick(iso(addDays(new Date(), 1)))}>tomorrow</OptionRow>
      <OptionRow onClick={() => pick(iso(addDays(new Date(), 7)))}>next week</OptionRow>
      {valid && <OptionRow onClick={() => pick(undefined)}>none</OptionRow>}
      <div className='flex justify-center px-4 pt-2 md:px-0'>
        <DayPicker
          mode='single'
          weekStartsOn={1}
          showOutsideDays
          selected={valid}
          defaultMonth={valid}
          onSelect={(d) => d && pick(d.toISOString())}
        />
      </div>
    </PickerSheet>
  );
}
