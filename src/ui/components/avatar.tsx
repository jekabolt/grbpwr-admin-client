import { avatarImageUrl } from 'components/people/avatar-url';
import { Button } from './button';
import { monster } from 'components/people/monsters';
import { recognizeMonster } from 'components/people/recognize-monster';
import { PatternFace } from 'components/people/pattern-face';
import { patternFor } from 'components/people/patterns';
import { cn } from 'lib/utility';
import { useState } from 'react';

/** First letters of the first two words, Cyrillic-safe. Falls back to the first two chars. */
export function initials(name: string): string {
  const words = name
    .trim()
    .split(/[\s._-]+/)
    .filter(Boolean);
  if (!words.length) return '';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export function Avatar({
  name,
  identity,
  src,
  size = 20,
  title,
  className,
}: {
  /** Empty / undefined renders the unassigned state. */
  name?: string;
  /** Stable handle, independent of the display name. */
  identity?: string;
  /** A missing or broken photo falls back to the person's pattern. */
  src?: string;
  size?: number;
  title?: string;
  className?: string;
}) {
  const assigned = !!name?.trim();
  const [broken, setBroken] = useState('');
  const [restored, setRestored] = useState<{ src: string; id: number }>();
  const [plain, setPlain] = useState('');
  const id = src && restored?.src === src ? restored.id : undefined;
  const photo = !!src && broken !== src && id === undefined;
  const check =
    !!src &&
    plain !== src &&
    (src.includes('/api/auth/avatar/') || src.startsWith('data:image/png'));

  const pattern = assigned && !photo;
  return (
    <span
      role={pattern ? 'img' : undefined}
      aria-label={pattern ? name : undefined}
      title={title ?? (assigned ? name : 'unassigned')}
      style={{ width: size, height: size, flex: `0 0 ${size}px` }}
      className={cn(
        'relative inline-flex items-center justify-center rounded-full text-nano leading-none',
        pattern
          ? ''
          : photo
            ? 'overflow-hidden'
            : 'border border-dashed border-borderColor text-labelColor',
        className,
      )}
    >
      {pattern && (
        <PatternFace
          {...(id === undefined ? patternFor(identity?.trim() || name!) : monster(id))}
          size={size}
        />
      )}
      {!assigned && !photo && '?'}
      {photo && (
        <img
          key={check ? 'readable' : 'plain'}
          crossOrigin={check ? 'anonymous' : undefined}
          src={avatarImageUrl(src)}
          onLoad={
            check
              ? (e) => {
                  const id = recognizeMonster(e.currentTarget);
                  if (id !== undefined) setRestored({ src, id });
                }
              : undefined
          }
          alt=''
          loading='lazy'
          onError={() => (check ? setPlain(src) : setBroken(src))}
          className='absolute inset-0 block size-full object-cover'
        />
      )}
    </span>
  );
}

/**
 * A person in words: the name in ink and the quiet `@username` beside it; no name → `@username`;
 * neither (outside teams mode) → `fallback`, the account's handle as it always read.
 * `short` prefers the unique @username where a list has no room for both.
 */
export function PersonName({
  name,
  username,
  fallback,
  short,
  className,
}: {
  name?: string;
  /** The effective @username without the `@`; empty outside teams mode. */
  username?: string;
  fallback?: string;
  short?: boolean;
  className?: string;
}) {
  const n = name?.trim() ?? '';
  const u = username?.trim() ?? '';
  return (
    <span className={cn('inline-flex min-w-0 items-baseline gap-1.5', className)}>
      <span className='min-w-0 truncate'>
        {short && u ? `@${u}` : n || (u ? `@${u}` : fallback || '')}
      </span>
      {n && u && !short && <span className='min-w-0 truncate text-labelColor'>@{u}</span>}
    </span>
  );
}

// Keep the selection key independent of the public tag shown beside each portrait.
export function AvatarPicker({
  people,
  selected,
  onSelect,
  className,
}: {
  people: { name: string; tag?: string; avatarUrl?: string; count: number }[];
  /** `''` selects the unassigned pile; `undefined` means no filter. */
  selected?: string;
  onSelect: (name: string | undefined) => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-1.5',
        className,
      )}
    >
      {people.map(({ name, tag, avatarUrl, count }) => {
        const label = tag || (name ? `@${name}` : 'unassigned');
        const active = selected === name;
        return (
          <Button
            variant='surface'
            key={name}
            type='button'
            aria-pressed={active}
            aria-label={`${label} ${count}`}
            onClick={() => onSelect(active ? undefined : name)}
            className={cn(
              'ui-menu-row flex min-h-8 min-w-0 items-center gap-1.5 border px-1.5 py-1 text-left text-micro normal-case',
              label.length + String(count).length > 12 && 'col-span-full',
              active
                ? 'border-textColor bg-textColor text-bgColor'
                : 'border-borderColor text-textColor hover:border-textColor',
            )}
          >
            <Avatar name={name} identity={name} src={avatarUrl} title={label} />
            <span className='min-w-0 [overflow-wrap:anywhere]'>{label}</span>
            <span className={cn('ml-auto shrink-0 tabular-nums', !active && 'text-labelColor')}>
              {count}
            </span>
          </Button>
        );
      })}
    </div>
  );
}
