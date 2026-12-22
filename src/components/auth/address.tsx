import { authService } from 'api/api';
import { useEffect, useState } from 'react';

import { basePrefix, SheetInput } from './sheet';
import { checkSlug, type SlugCheck } from './slug';

// The team address row of sign up and `new team`: `<base>/`, the field, and free / taken.

const DEBOUNCE_MS = 300;

export function useSlugCheck(slug: string, name: string): SlugCheck {
  const local = checkSlug(slug);
  const [remote, setRemote] = useState<{ slug: string; available: boolean } | null>(null);
  const ask = local.status === 'free';

  useEffect(() => {
    if (!ask) return;
    let live = true;
    const t = setTimeout(() => {
      authService
        .CheckTeamSlug({ slug, name })
        .then((r) => live && setRemote({ slug, available: !!r.available }))
        .catch(() => live && setRemote(null));
    }, DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [ask, slug, name]);

  if (!ask) return local;
  if (!remote || remote.slug !== slug) return { slug, status: 'checking', word: '' };
  return remote.available
    ? { slug, status: 'free', word: 'free' }
    : { slug, status: 'taken', word: 'taken' };
}

export const isBadCheck = (c: SlugCheck) => c.status === 'bad' || c.status === 'taken';

export function AddressField({
  check,
  hideAvailable = false,
  onChange,
}: {
  check: SlugCheck;
  hideAvailable?: boolean;
  onChange: (value: string) => void;
}) {
  const bad = isBadCheck(check);
  return (
    <div className='lk-address'>
      <label className='lk-address-field'>
        <span id='address-prefix'>{basePrefix()}</span>
        <SheetInput
          name='address'
          value={check.slug}
          placeholder='your-team'
          autoComplete='off'
          autoCapitalize='none'
          aria-label='address'
          aria-describedby='address-prefix address-status'
          invalid={bad}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
            onChange(e.target.value.toLowerCase())
          }
        />
      </label>
      <span
        id='address-status'
        role='status'
        className={bad ? 'text-error' : hideAvailable ? 'sr-only' : 'text-success'}
      >
        {check.word}
      </span>
    </div>
  );
}
