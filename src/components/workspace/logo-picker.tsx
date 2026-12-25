import { cn } from 'lib/utility';
import { useRef } from 'react';
import { Button, Close, Placeholder } from 'ui';

/** Registration picks a local file. Inside a workspace the same square can open the library. */
export function LogoPicker({
  src,
  bad,
  busy,
  readOnly,
  label = src ? 'change logo' : 'upload logo',
  onBrowse,
  onFile,
  onRemove,
}: {
  src?: string;
  bad: boolean;
  busy: boolean;
  readOnly?: boolean;
  label?: string;
  onBrowse?: () => void;
  onFile: (file: File | undefined) => void;
  onRemove: () => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const face = src ? (
    <img
      src={src}
      alt='logo'
      className={cn(
        'block size-full border border-borderColor bg-bgColor object-contain p-2.5 group-hover:border-textColor',
        bad && 'border-error',
      )}
    />
  ) : (
    <Placeholder
      aspect='square'
      label={readOnly ? undefined : 'logo'}
      tone={bad ? 'error' : 'default'}
      className='size-full group-hover:border-textColor'
    />
  );

  return (
    <div className='relative size-28 shrink-0 self-start sm:size-32'>
      {readOnly ? (
        face
      ) : (
        <>
          {!onBrowse && (
            <input
              ref={file}
              type='file'
              accept='image/png,image/jpeg'
              hidden
              disabled={busy}
              onChange={(e) => {
                onFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          )}
          <Button
            type='button'
            variant={null}
            className='group block size-full'
            aria-label={label}
            aria-invalid={bad || undefined}
            aria-busy={busy || undefined}
            title={label}
            disabled={busy}
            onClick={onBrowse ?? (() => file.current?.click())}
          >
            {face}
          </Button>
          {src && (
            <Close
              type='button'
              size='sm'
              aria-label='remove logo'
              title='remove logo'
              className='absolute top-px right-px size-5 bg-bgColor text-textBaseSize hover:bg-textColor hover:text-bgColor hover:no-underline'
              disabled={busy}
              onClick={onRemove}
            />
          )}
        </>
      )}
    </div>
  );
}
