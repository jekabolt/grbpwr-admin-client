import { LogoPicker } from 'components/workspace/logo-picker';
import { BRAND_NAME_FIELD } from 'lib/workspace/brand-fields';
import { cn } from 'lib/utility';
import { type ChangeEvent, useEffect, useState } from 'react';
import { Text } from 'ui';

import { type PickedLogo, readLogo } from './logo';
import { teamLogoUrl } from './oauth';
import { SheetForm, SheetInput, SheetSubmit } from './sheet';
import { useScreenFileDrop } from 'lib/file-drop';

/**
 * A team's square: hairline border, the logo fitted inside, empty when there is none (never a
 * hole). `side` — 44px under a sheet's wordmark; `row` — the 20px switcher mark; `sheet` —
 * the team plate beside a team's sheet (44px on the phone, 120px beside the form). `letter` — the
 * team's first letter, drawn when it has no logo.
 */
export function TeamMark({
  src,
  size = 'side',
  letter,
  className,
}: {
  src?: string;
  size?: 'side' | 'row' | 'plate' | 'sheet';
  className?: string;
  letter?: string;
}) {
  const glyph = !src && letter ? letter.trim().charAt(0).toUpperCase() : '';
  return (
    <span
      aria-hidden={src ? undefined : 'true'}
      className={cn(
        'flex flex-none items-center justify-center overflow-hidden border border-borderColor bg-bgColor',
        size === 'row' && 'size-5 p-0.75',
        size === 'side' && 'size-11 p-1',
        size === 'plate' && 'size-24 p-3 lg:size-40 lg:p-5',
        size === 'sheet' && 'size-11 p-1.75 sm:size-30 sm:p-4.5',
        glyph && 'p-0 sm:p-0',
        className,
      )}
    >
      {src && <img src={src} alt='' className='block size-full object-contain' />}
      {glyph && (
        <svg viewBox='0 0 10 10' className='block size-full text-textColor'>
          <text
            x='5'
            y='5'
            textAnchor='middle'
            dominantBaseline='central'
            fontSize={size === 'row' ? 5 : 4}
            fontWeight='700'
            fill='currentColor'
          >
            {glyph}
          </text>
        </svg>
      )}
    </span>
  );
}

/**
 * A team's public logo before sign-in (the same address the invite uses): the URL once the picture
 * has loaded, `undefined` while it loads, `null` when the team has none or it fails.
 */
export function useTeamLogo(slug: string): string | null | undefined {
  const [state, setState] = useState<{ src: string; ok: boolean }>();
  const src = slug ? teamLogoUrl(slug) : '';
  useEffect(() => {
    if (!src) return;
    const img = new Image();
    img.onload = () => setState({ src, ok: true });
    img.onerror = () => setState({ src, ok: false });
    img.src = src;
    return () => {
      img.onload = null;
      img.onerror = null;
    };
  }, [src]);
  if (!src) return null;
  if (state?.src !== src) return undefined;
  return state.ok ? src : null;
}

export function LogoStep({
  logo,
  onLogo,
  bad,
  onBad,
  brandName,
  onBrandName,
  invalid,
  busy,
  note,
  onSend,
}: {
  logo: PickedLogo | null;
  onLogo: (logo: PickedLogo | null) => void;
  /** The picture was refused (here or by the server's `bad_logo`): the square turns red. */
  bad: boolean;
  onBad: (bad: boolean) => void;
  brandName: string;
  onBrandName: (value: string) => void;
  invalid: boolean;
  busy: boolean;
  note: string;
  onSend: () => void;
}) {
  const field = BRAND_NAME_FIELD;
  const pick = async (f: File | undefined) => {
    if (!f) return;
    const read = await readLogo(f);
    if (!read) {
      onBad(true);
      return;
    }
    onBad(false);
    onLogo(read);
  };

  // A drop anywhere in the window takes the picture (lib/file-drop).
  useScreenFileDrop({ enabled: !busy, label: 'logo', onFiles: (files) => void pick(files[0]) });

  return (
    <SheetForm note={note} onSubmit={() => !busy && onSend()}>
      <div className='grid gap-4 pb-4'>
        <div className='justify-self-center'>
          <LogoPicker
            src={logo?.preview}
            bad={bad}
            busy={busy}
            onFile={pick}
            onRemove={() => {
              onBad(false);
              onLogo(null);
            }}
          />
        </div>
        <div className='grid min-w-0 gap-1'>
          <Text component='label' htmlFor='brand-name' variant='label'>
            {field.label}
          </Text>
          <SheetInput
            id='brand-name'
            name='brand-brandName'
            type={field.type}
            value={brandName}
            maxLength={field.max}
            autoComplete={field.autoComplete}
            invalid={invalid}
            onChange={(e: ChangeEvent<HTMLInputElement>) => onBrandName(e.target.value)}
          />
        </div>
      </div>
      <SheetSubmit loading={busy}>create workspace</SheetSubmit>
    </SheetForm>
  );
}
