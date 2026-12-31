import { useRef, type ReactNode } from 'react';
import { Button, Input } from 'ui';
import { gradeNumber } from './rules';

export function GradeKeypad({
  label,
  text,
  onEdit,
  onCancel,
  onApply,
  onNavigate,
  group,
  disabled,
  tools,
  signControl,
  max,
  unit = 'mm',
  confirm,
}: {
  label: string;
  text: string;
  onEdit: (value: string) => void;
  onCancel: () => void;
  onApply: () => void;
  onNavigate?: (step: -1 | 0 | 1) => void;
  group: boolean;
  disabled?: boolean;
  tools?: ReactNode;
  signControl?: ReactNode;
  max?: string;
  unit?: string;
  confirm?: string;
}) {
  const first = useRef(true);
  function type(key: string) {
    let value = first.current ? '' : text;
    if (key === 'MAX' && max !== undefined) {
      value = max;
    } else if (key === '±') {
      value = text.startsWith('-') ? text.slice(1) : '-' + text.replace(/^\+/, '');
    } else if (key === '⌫') {
      value = value.slice(0, -1);
    } else if (key === '.') {
      if (/[.,]/.test(value)) return;
      value += value === '' || value === '-' ? '0.' : '.';
    } else value += key;
    first.current = false;
    onEdit(value);
  }
  return (
    <div
      className='grade-matrix grade-keypad flex min-h-0 flex-col overflow-y-auto overscroll-contain bg-bgColor px-2 py-1'
      aria-label='Grade keypad'
    >
      <div className='flex flex-wrap items-center justify-between gap-1'>
        <span>{label}</span>
        {tools}
        <Input
          aria-label={unit === 'mm' ? 'Grade value in millimetres' : 'Angle in degrees'}
          autoFocus
          inputMode='none'
          className='max-w-28 text-right'
          value={text}
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            first.current = false;
            onEdit(e.target.value);
          }}
          onKeyDown={(e) => {
            if (onNavigate && e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey) {
              e.preventDefault();
              e.stopPropagation();
              if (!disabled) onNavigate(e.shiftKey ? -1 : 1);
            }
            if (e.key === 'Escape' || e.key === 'Enter') {
              e.preventDefault();
              e.stopPropagation();
              if (e.key === 'Escape') onCancel();
              else if (onNavigate && !disabled) onNavigate(0);
              else if (!disabled && gradeNumber(text) !== undefined) onApply();
            }
          }}
        />
        <span>{unit}</span>
      </div>
      <div className='mt-1 grid grid-cols-5 gap-1'>
        {[
          '7',
          '8',
          '9',
          max === undefined ? '±' : 'MAX',
          '⌫',
          '4',
          '5',
          '6',
          '0',
          '.',
          '1',
          '2',
          '3',
        ].map((key) =>
          key === '±' && signControl ? (
            <div className='flex justify-center' key={key}>
              {signControl}
            </div>
          ) : (
            <Button type='button' size='xs' variant='secondary' key={key} onClick={() => type(key)}>
              {key}
            </Button>
          ),
        )}
        <Button type='button' size='xs' variant='secondary' onClick={onCancel}>
          CANCEL
        </Button>
        <Button
          type='button'
          size='xs'
          disabled={disabled || gradeNumber(text) === undefined}
          onClick={onApply}
        >
          {confirm ?? (group ? 'PREVIEW' : 'APPLY')}
        </Button>
      </div>
    </div>
  );
}
