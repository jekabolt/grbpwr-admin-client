import { useId } from 'react';
import { cva, VariantProps } from 'class-variance-authority';

import { cn } from 'lib/utility';
import { Close } from './close';
import { HEADER_TEXT } from './section-header';

const CHIP_PRESS =
  'ui-hit justify-center select-none press:translate-y-px ' +
  'press:border-textColor ' +
  'press:bg-textColor ' +
  'press:text-bgColor';

/**
 * Interactive counterpart of `Pill` — filters, toggles, removable selections.
 * `selected` fills with ink. Use `ChipRow` as the wrapper so nobody hand-rolls
 * `flex flex-wrap gap-1`.
 */
const chipVariants = cva(
  'inline-flex items-center gap-1 whitespace-nowrap border px-2 py-px text-micro uppercase tracking-pill transition-colors disabled:cursor-not-allowed',
  {
    variants: {
      selected: {
        true: ['border-textColor', 'bg-textColor', 'text-bgColor'],
        false: ['border-borderColor', 'bg-bgColor', 'text-labelColor', 'hover:text-textColor'],
      },
      tone: {
        default: [],
        // A chip pointing at broken data (a dangling piece code, a missing material).
        error: ['border-error', 'text-error'],
        // Blue — mid-flight, needs a human (the same tone as `Pill` `attention` and the «drafted»
        // mark): a chip standing for something a draft proposed and nobody has accepted yet.
        attention: ['border-warning', 'text-warning'],
      },
      dashed: { true: ['border-dashed'], false: [] },
    },
    compoundVariants: [
      { selected: true, tone: 'error', className: 'bg-error text-bgColor border-error' },
      { selected: true, tone: 'attention', className: 'bg-warning text-bgColor border-warning' },
    ],
    defaultVariants: { selected: false, tone: 'default', dashed: false },
  },
);

interface Props extends VariantProps<typeof chipVariants> {
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
  /** Renders a trailing ✕ that calls this instead of `onClick`. */
  onRemove?: () => void;
  disabled?: boolean;
  title?: string;
  /** Set for toggle chips so screen readers announce the pressed state. */
  pressed?: boolean;
  /**
   * Render as a `span` with a button role instead of a real `<button>`.
   *
   * For chips that must keep working inside a `<fieldset disabled>` — a read-only view control
   * (switch the view, reset a layout) on a frozen record. `disabled` is INHERITED by every form
   * control under a disabled fieldset and `aria-disabled` does not undo it, so a plain chip there
   * is dead however its own props read. Only for controls that change no data: anything that
   * writes must stay a real button so the fieldset can stop it.
   */
  nonForm?: boolean;
  /**
   * IN A BLOCK OR GROUP HEADER (owner, item 38): no frame — the chip is an underlined word, the
   * same metric as `Button variant='underline' size='xs'`; a `selected` one is plain ink text
   * (it is where you are, not a door). `dashed` means nothing without a border and is ignored.
   */
  quiet?: boolean;
  /** Anything else (draggable, onDragStart, onKeyDown, data-*, role, tabIndex…). */
  [k: string]: unknown;
}

export function Chip({
  children,
  className,
  selected,
  tone,
  dashed,
  onClick,
  onRemove,
  disabled,
  pressed,
  nonForm,
  quiet,
  ...props
}: Props) {
  const interactive = !!onClick;
  const asSpan = !interactive || nonForm;
  const Component = asSpan ? 'span' : 'button';
  // `nonForm` управляет ролью, фокусом и клавиатурой сам — эти четыре пропа он у вызывающего
  // ПЕРЕХВАТЫВАЕТ, а не дополняет; чужой `onKeyDown` composed поверх встроенного, чтобы
  // родительские горячие клавиши не потерялись.
  const outerKeyDown = props.onKeyDown as ((e: React.KeyboardEvent) => void) | undefined;
  const spanRole =
    nonForm && interactive
      ? {
          role: 'button' as const,
          tabIndex: disabled ? undefined : 0,
          onClick: disabled ? undefined : onClick,
          'aria-disabled': disabled || undefined,
          onKeyDown: (e: React.KeyboardEvent) => {
            outerKeyDown?.(e);
            if (disabled || e.defaultPrevented) return;
            if (e.key !== 'Enter' && e.key !== ' ') return;
            // Автоповтор удерживаемой клавиши не должен переключать по разу на каждое событие —
            // нативная кнопка так себя не ведёт.
            if (e.repeat) return;
            e.preventDefault();
            onClick?.();
          },
          className: disabled ? 'cursor-not-allowed' : 'cursor-pointer',
        }
      : {};
  const skin = quiet
    ? cn(
        'inline-flex items-center gap-1 px-1.5 py-px transition-colors',
        HEADER_TEXT,
        selected ? 'text-textColor' : 'text-labelColor underline hover:text-textColor',
        tone === 'error' && 'text-error',
        tone === 'attention' && 'text-warning',
        'disabled:cursor-not-allowed disabled:text-borderColor',
        nonForm && disabled && 'text-borderColor',
      )
    : chipVariants({ selected, tone, dashed });
  const action = cn(
    spanRole.className,
    interactive && CHIP_PRESS,
    interactive && tone === 'error' && 'press:border-error press:bg-error',
    interactive && tone === 'attention' && 'press:border-warning press:bg-warning',
  );
  const target = interactive && !nonForm ? { type: 'button' as const, disabled, onClick } : {};
  const labelId = useId();
  if (onRemove) {
    // Separate focus stops. A label with no action stays plain text, and removing
    // must never press the adjacent action or submit the surrounding form.
    return (
      <span
        title={props.title ?? (typeof children === 'string' ? children : undefined)}
        className={cn(skin, className, 'max-w-full min-w-0 gap-0 select-none p-0')}
      >
        <Component
          {...props}
          {...spanRole}
          {...target}
          aria-pressed={pressed}
          className={cn(
            'inline-flex flex-1 items-center px-2 text-left',
            interactive ? action : 'min-w-0',
            !quiet && '-my-px',
          )}
        >
          <span id={labelId} className='min-w-0 overflow-hidden text-ellipsis'>
            {children}
          </span>
        </Component>
        <Close
          aria-label='remove'
          aria-describedby={labelId}
          disabled={disabled}
          onClick={(event) => {
            event.stopPropagation();
            onRemove();
          }}
          className={cn(!quiet && '-my-px', selected && !quiet && 'text-bgColor')}
        />
      </span>
    );
  }
  return (
    <Component
      {...props}
      {...spanRole}
      {...target}
      aria-pressed={pressed}
      className={cn(skin, action, className)}
    >
      {children}
    </Component>
  );
}

export function ChipRow({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={cn('flex flex-wrap items-center gap-1', className)}>{children}</div>;
}
