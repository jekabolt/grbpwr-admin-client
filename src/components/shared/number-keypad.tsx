import type { CSSProperties, ReactNode } from 'react';
import { Button } from 'ui';

// The digit pad that stands in for the system keyboard. The host keeps the field focused (it
// prevents the default of `mousedown` on its own panel) and writes the text the pad returns.
export type KeypadKey = {
  /** Digit, `.`, `⌫`, `±`, a step such as `+0.1` / `−1`, or a command the host handles itself. */
  key: string;
  label?: ReactNode;
  name?: string;
  /** Grid area for a host that lays the keys out in another shape. */
  area?: string;
  tone?: 'side' | 'next';
  wide?: boolean;
  off?: boolean;
};

/** The field's text after one key; null when the key changes nothing. A fresh field is replaced. */
export function typeKeypadKeyV1(current: string, key: string, fresh: boolean): string | null {
  const value = current.replace(',', '.');
  const text = fresh ? (value === '-' ? '-' : '') : value;
  if (key === '±') return value.startsWith('-') ? value.slice(1) : '-' + value;
  if (key === '⌫') return text.slice(0, -1);
  if (/^[+−]\d/.test(key)) {
    const step = Number(key.slice(1)) * (key[0] === '+' ? 1 : -1);
    return String(Number(((Number(value) || 0) + step).toFixed(3)));
  }
  if (key === '.') return text.includes('.') ? null : (text === '-' ? '-0' : text || '0') + '.';
  return text + key;
}

export function NumberKeypad({
  keys,
  onPress,
}: {
  keys: readonly KeypadKey[];
  onPress: (key: string) => void;
}) {
  return (
    <div className='grid grid-cols-4 gap-1'>
      {keys.map(({ key, label, name, area, tone, wide, off }) => (
        <Button
          type='button'
          key={key}
          style={{ '--key': area ?? 'd' + key } as CSSProperties}
          variant='surface'
          aria-label={name}
          aria-disabled={off || undefined}
          className={
            'min-h-11 border border-borderColor tabular-nums disabled:opacity-30 aria-disabled:text-borderColor ' +
            (wide ? 'col-span-2 ' : '') +
            (tone === 'next'
              ? 'bg-highlightColor/10 text-highlightColor'
              : tone === 'side'
                ? 'bg-pageBg'
                : 'hover:bg-pageBg')
          }
          onClick={() => onPress(key)}
        >
          {label ?? key}
        </Button>
      ))}
    </div>
  );
}
