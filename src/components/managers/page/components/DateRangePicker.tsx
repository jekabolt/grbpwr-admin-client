import * as Popover from '@radix-ui/react-popover';
import type { CompareMode } from 'api/proto-http/admin';
import { format } from 'date-fns';
import { FC, useState } from 'react';
import { DateRange, DayPicker } from 'react-day-picker';
import 'react-day-picker/style.css';
import { Button, Select, Text, PopoverContent } from 'ui';
import type { MetricsPeriod } from '../useMetricsQuery';
import { PERIOD_OPTIONS } from '../useMetricsQuery';
import { compareModeHintLine } from '../utils';

interface MetricsPeriodPickerProps {
  period: MetricsPeriod;
  compareMode: CompareMode;
  customFrom?: Date;
  customTo?: Date;
  // Arbitrary compare baseline window ("this week vs launch week"). Set → overrides the preset.
  compareFrom?: Date;
  compareTo?: Date;
  onPeriodChange: (p: MetricsPeriod) => void;
  onCompareModeChange: (m: CompareMode) => void;
  onCustomRangeChange?: (from: Date, to: Date) => void;
  onCompareBaselineChange?: (from: Date, to: Date) => void;
}

type CompareChoice = 'none' | 'previous' | 'custom';

const COMPARE_CHOICES: Array<{ value: CompareChoice; label: string }> = [
  { value: 'none', label: 'No comparison' },
  { value: 'previous', label: 'Previous period' },
  { value: 'custom', label: 'Custom baseline' },
];

function formatDateRange(from?: Date, to?: Date): string {
  if (!from || !to) return 'Select range';
  return `${format(from, 'MMM d')} – ${format(to, 'MMM d')}`;
}

export const DateRangePicker: FC<MetricsPeriodPickerProps> = ({
  period,
  compareMode,
  customFrom,
  customTo,
  compareFrom,
  compareTo,
  onPeriodChange,
  onCompareModeChange,
  onCustomRangeChange,
  onCompareBaselineChange,
}) => {
  const [open, setOpen] = useState(false);
  const [selectingRange, setSelectingRange] = useState<DateRange | undefined>(undefined);
  const [compareOpen, setCompareOpen] = useState(false);
  const [selectingCompare, setSelectingCompare] = useState<DateRange | undefined>(undefined);

  const handleCustomSelect = (range: DateRange | undefined) => {
    if (!range) {
      setSelectingRange(undefined);
      return;
    }
    setSelectingRange(range);
    if (range.from && range.to && range.from.getTime() !== range.to.getTime()) {
      onCustomRangeChange?.(range.from, range.to);
      setOpen(false);
      setSelectingRange(undefined);
    }
  };

  const handleCompareSelect = (range: DateRange | undefined) => {
    if (!range) {
      setSelectingCompare(undefined);
      return;
    }
    setSelectingCompare(range);
    if (range.from && range.to && range.from.getTime() !== range.to.getTime()) {
      onCompareBaselineChange?.(range.from, range.to);
      setCompareOpen(false);
      setSelectingCompare(undefined);
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) setSelectingRange(undefined);
    setOpen(nextOpen);
  };

  const handleCompareOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) setSelectingCompare(undefined);
    setCompareOpen(nextOpen);
  };

  const isCustom = period === 'custom';
  const hasBaseline = !!(compareFrom && compareTo);
  const [compareChoice, setCompareChoice] = useState<CompareChoice>(
    compareMode === 'COMPARE_MODE_NONE' ? 'none' : hasBaseline ? 'custom' : 'previous',
  );

  const handleCompareChoice = (value: CompareChoice) => {
    setCompareChoice(value);
    if (value === 'none') onCompareModeChange('COMPARE_MODE_NONE');
    else if (value === 'previous') onCompareModeChange('COMPARE_MODE_PREVIOUS_PERIOD');
    else setCompareOpen(true); // custom — open the baseline picker; commit on range select
  };

  const compareHint = hasBaseline
    ? `Deltas compare to ${formatDateRange(compareFrom, compareTo)} (custom baseline).`
    : compareModeHintLine(compareMode, period, customFrom, customTo);

  return (
    <div className='grid min-w-0 grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-start gap-stack md:flex md:flex-wrap'>
      <div className='flex min-w-0 max-w-full flex-col gap-1'>
        <Text variant='uppercase' className='text-labelColor'>
          period
        </Text>
        <div className='flex flex-wrap gap-2'>
          <Select
            native
            value={period}
            onChange={(e) => onPeriodChange(e.target.value as MetricsPeriod)}
            aria-label='period'
            className='w-full uppercase md:w-32'
          >
            {PERIOD_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </Select>
          {isCustom && (
            <Popover.Root open={open} onOpenChange={handleOpenChange}>
              <Popover.Trigger asChild>
                <Button
                  variant='secondary'
                  size='sm'
                  className='flex max-w-full items-center gap-2 text-left'
                >
                  {formatDateRange(customFrom, customTo)}
                </Button>
              </Popover.Trigger>
              <PopoverContent
                noTail
                className='w-max max-w-[calc(100vw-1rem)]'
                align='start'
                onOpenAutoFocus={(e) => e.preventDefault()}
                onInteractOutside={(e) => {
                  if (selectingRange?.from && !selectingRange?.to) {
                    e.preventDefault();
                  }
                }}
              >
                <DayPicker
                  mode='range'
                  selected={
                    selectingRange ??
                    (customFrom && customTo ? { from: customFrom, to: customTo } : undefined)
                  }
                  onSelect={handleCustomSelect}
                  numberOfMonths={2}
                  defaultMonth={customFrom ?? new Date()}
                />
              </PopoverContent>
            </Popover.Root>
          )}
        </div>
      </div>
      <div className='flex min-w-0 flex-col gap-1 max-w-md'>
        <Text variant='uppercase' className='text-labelColor'>
          compare
        </Text>
        <div className='flex flex-wrap gap-2'>
          <Select
            native
            value={compareChoice}
            onChange={(e) => handleCompareChoice(e.target.value as CompareChoice)}
            aria-label='compare'
            className='w-full uppercase md:w-45'
          >
            {COMPARE_CHOICES.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </Select>
          {compareChoice === 'custom' && (
            <Popover.Root open={compareOpen} onOpenChange={handleCompareOpenChange}>
              <Popover.Trigger asChild>
                <Button
                  variant='secondary'
                  size='sm'
                  className='flex max-w-full items-center gap-2 text-left'
                >
                  {hasBaseline ? formatDateRange(compareFrom, compareTo) : 'Select baseline'}
                </Button>
              </Popover.Trigger>
              <PopoverContent
                noTail
                className='w-max max-w-[calc(100vw-1rem)]'
                align='start'
                onOpenAutoFocus={(e) => e.preventDefault()}
                onInteractOutside={(e) => {
                  if (selectingCompare?.from && !selectingCompare?.to) {
                    e.preventDefault();
                  }
                }}
              >
                <DayPicker
                  mode='range'
                  selected={
                    selectingCompare ??
                    (compareFrom && compareTo ? { from: compareFrom, to: compareTo } : undefined)
                  }
                  onSelect={handleCompareSelect}
                  numberOfMonths={2}
                  defaultMonth={compareFrom ?? new Date()}
                />
              </PopoverContent>
            </Popover.Root>
          )}
        </div>
        {compareHint && (
          <Text className='text-micro text-labelColor leading-snug mt-0.5'>{compareHint}</Text>
        )}
      </div>
    </div>
  );
};
