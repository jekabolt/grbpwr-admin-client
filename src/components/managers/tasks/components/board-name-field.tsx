import { cn } from 'lib/utility';
import { useEffect, useRef, useState } from 'react';
import { Button, Glyph, Input, Text } from 'ui';
import { BOARD_TICKER_MAX, deriveBoardTicker, isBoardTicker } from '../utils/board-ticker';

/**
 * CUSTOM-BOARDS (owner OK 21.10, mockup «+ board» / «rename»): a board name typed in place —
 * in the rail on desktop, in place of the board select on the phone. Enter or ✓ saves, Esc or ×
 * cancels (owner 18.12, mockup CwfwsBQ98E5B7c8xRUh31T «board name» B: ✓ × inside the field).
 *
 * TASK TICKERS (owner OK 16.12, mockup UXX2VcgmpEPWes99DWRUBz): under the name sits the board
 * key. A new board's key follows the name until it is typed over; a key another board has reads
 * «taken» in red and does not save.
 *
 * A press outside the name and the key closes the field the way Enter does: a valid change is
 * saved, anything else is dropped (owner 18.12). Windows, menus and their backdrops count as
 * inside — the delete confirmation opens from here.
 */
const PORTAL_UI =
  '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[data-radix-popper-content-wrapper]';
export function BoardNameField({
  initial = '',
  initialTicker = '',
  takenTickers,
  name,
  busy,
  onSubmit,
  onCancel,
  className,
  inputClassName,
  withKey = true,
  aside,
  row = false,
}: {
  initial?: string;
  /** The board's key when renaming; '' for a new board (the key is derived from the name). */
  initialTicker?: string;
  /** Keys of the other boards, upper-case. */
  takenTickers: Set<string>;
  name: string;
  busy?: boolean;
  /**
   * Called with the trimmed name and the key, only when something changed. The key is '' when it
   * stays as it was (rename).
   */
  onSubmit: (value: string, ticker: string) => void;
  onCancel: () => void;
  className?: string;
  /** Type of the name inside: the phone select is uppercase, the rail is not. */
  inputClassName?: string;
  /** Off in the board header: a rename saves without its key, which the rail still edits. */
  withKey?: boolean;
  /** Stays in the name's row and counts as inside (the count and delete in the header). */
  aside?: React.ReactNode;
  /**
   * One line of the boards list (owner 18.12): no box, the key quiet grey after the name and
   * typed over in place, ✓ × at the end. The width is the row's own.
   */
  row?: boolean;
}) {
  const [keyOpen, setKeyOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const [value, setValue] = useState(initial);
  // null = not typed over: a new board's key follows its name.
  const [typedTicker, setTypedTicker] = useState<string | null>(initialTicker || null);
  const ticker = typedTicker ?? (value.trim() ? deriveBoardTicker(value, takenTickers) : '');
  const taken = !!ticker && takenTickers.has(ticker);
  const invalid = !!ticker && !isBoardTicker(ticker);
  const keyProblem = taken ? 'taken' : invalid ? 'invalid' : '';

  const submit = () => {
    if (busy) return;
    const v = value.trim();
    if (!v) return onCancel();
    if (keyProblem) return;
    const keyChanged = ticker !== '' && ticker !== initialTicker;
    if (v === initial.trim() && !keyChanged) return onCancel();
    onSubmit(v, keyChanged ? ticker : '');
  };
  const leave = () => (keyProblem ? onCancel() : submit());
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (!target || !target.isConnected || boxRef.current?.contains(target)) return;
      if (target.closest(PORTAL_UI)) return;
      leaveRef.current();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, []);
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    }
  };
  const glyphButtons = (size: string) =>
    (
      [
        ['save name', 'check', submit],
        ['cancel', 'close', onCancel],
      ] as const
    ).map(([label, glyph, onClick]) => (
      <Button
        key={glyph}
        type='button'
        variant='default'
        aria-label={label}
        disabled={busy}
        onClick={onClick}
        className={cn(
          'flex shrink-0 items-center justify-center text-labelColor hover:text-textColor',
          size,
        )}
      >
        <Glyph name={glyph} className='size-3.5' />
      </Button>
    ));
  if (row) {
    const bare =
      'min-h-7 border-0 bg-transparent p-0 focus:border-0 [@media(pointer:coarse)]:min-h-11';
    return (
      <div
        ref={boxRef}
        className={cn(
          'flex items-center gap-1.5 border-b border-textColor px-2 [@media(pointer:coarse)]:flex-wrap [@media(pointer:coarse)]:justify-end',
          className,
        )}
      >
        <Input
          name={name}
          aria-label='board name'
          value={value}
          autoFocus
          disabled={busy}
          enterKeyHint='done'
          maxLength={64}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setValue(e.target.value)}
          onKeyDown={onKeyDown}
          className={cn(bare, 'min-w-0 flex-1 [@media(pointer:coarse)]:basis-full', inputClassName)}
        />
        {withKey &&
          (keyOpen ? (
            <Input
              name={`${name}-key`}
              aria-label='board key'
              aria-invalid={!!keyProblem}
              title={keyProblem || undefined}
              value={ticker}
              autoFocus
              onFocus={(e: React.FocusEvent<HTMLInputElement>) => e.currentTarget.select()}
              disabled={busy}
              enterKeyHint='done'
              maxLength={BOARD_TICKER_MAX}
              size={BOARD_TICKER_MAX}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                setTypedTicker(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
              }
              onKeyDown={onKeyDown}
              className={cn(
                bare,
                'w-auto shrink-0 text-right text-micro uppercase tracking-label',
                keyProblem ? 'text-error' : 'text-labelColor',
              )}
            />
          ) : (
            ticker && (
              <Button
                type='button'
                variant='default'
                aria-label='edit board key'
                title={keyProblem || undefined}
                disabled={busy}
                onClick={() => setKeyOpen(true)}
                className={cn(
                  'shrink-0 text-micro uppercase tracking-label hover:text-textColor [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11',
                  keyProblem ? 'text-error' : 'text-labelColor',
                )}
              >
                {ticker}
              </Button>
            )
          ))}
        {glyphButtons('min-h-7 w-7 [@media(pointer:coarse)]:size-11')}
        {aside}
      </div>
    );
  }
  const corner =
    'pointer-events-none absolute inset-y-0 right-2 flex items-center uppercase tracking-label';
  return (
    <div ref={boxRef} className={cn('flex flex-col gap-1.5', className)}>
      <div className='flex items-center gap-3.5'>
        <div className='relative flex min-w-0 flex-1'>
          <Input
            name={name}
            aria-label='board name'
            value={value}
            autoFocus
            disabled={busy}
            enterKeyHint='done'
            maxLength={64}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setValue(e.target.value)}
            onKeyDown={onKeyDown}
            className={cn(
              'min-w-0 flex-1 border-textColor pr-16 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:pr-22',
              inputClassName,
            )}
          />
          <span className='absolute inset-y-0 right-0 flex items-stretch'>
            {(
              [
                ['save name', 'check', submit],
                ['cancel', 'close', onCancel],
              ] as const
            ).map(([label, glyph, onClick]) => (
              <Button
                key={glyph}
                type='button'
                variant='default'
                aria-label={label}
                disabled={busy}
                onClick={onClick}
                className='flex w-8 items-center justify-center [@media(pointer:coarse)]:size-11 text-labelColor hover:text-textColor'
              >
                <Glyph name={glyph} className='size-4' />
              </Button>
            ))}
          </span>
        </div>
        {aside}
      </div>
      {withKey && (
        <div className='relative flex'>
          <Input
            name={`${name}-key`}
            aria-label='board key'
            aria-invalid={!!keyProblem}
            value={ticker}
            disabled={busy}
            enterKeyHint='done'
            maxLength={BOARD_TICKER_MAX}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
              setTypedTicker(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
            }
            onKeyDown={onKeyDown}
            className={cn(
              'min-w-0 flex-1 pr-14 uppercase tracking-label [@media(pointer:coarse)]:min-h-11',
              keyProblem ? 'border-error text-error' : 'border-textColor',
            )}
          />
          <Text
            size='nano'
            variant={keyProblem ? 'error' : 'label'}
            component='span'
            className={corner}
          >
            {keyProblem || 'key'}
          </Text>
        </div>
      )}
    </div>
  );
}
