import { usePictureDoor } from 'components/managers/library/picker/picture-door';
import { cn } from 'lib/utility';
import { Button, PLACEHOLDER_SURFACE, placeholderClass, Text } from 'ui';

// The logo square of the brand block (fix mockup `fLogo`): for an editor the square is the door,
// hatched with `logo` while empty, the picture once picked, `remove` under it; anyone else sees a
// bare square. PNG / JPEG of at most 1 MB (the server refuses SVG, W-spec §4). The door is the
// library window (owner 20.12 «Оба через библиотеку»), a plain file without a library right.

/** The local pick: untouched, a new picture, or removed. */
export type LogoState =
  | { kind: 'keep' }
  | { kind: 'set'; base64: string; preview: string }
  | { kind: 'remove' };

const SQUARE =
  'relative flex size-30 flex-none items-center justify-center border bg-bgColor p-2.5 md:size-32';

export function BrandLogo({
  src,
  live,
  bad,
  onPick,
  onBad,
}: {
  src: string;
  live: boolean;
  bad: boolean;
  onPick: (next: LogoState) => void;
  onBad: () => void;
}) {
  const pic = src ? <img src={src} alt='logo' className='block size-full object-contain' /> : null;

  // A drop anywhere in the window sets the logo too (lib/file-drop, through the door).
  const door = usePictureDoor({
    label: 'logo',
    enabled: live,
    onPicked: (read) => onPick({ kind: 'set', base64: read.base64, preview: read.preview }),
    onBad,
  });

  if (!live)
    return (
      <div className='flex flex-col items-start gap-2'>
        <span
          className={cn(SQUARE, 'border-borderColor')}
          style={src ? undefined : PLACEHOLDER_SURFACE}
        >
          {pic}
        </span>
      </div>
    );

  const face = pic ?? (
    <Text
      size='micro'
      variant={bad ? 'errorLabel' : 'label'}
      tracking='label'
      component='span'
      className={placeholderClass({ part: 'plate' })}
    >
      logo
    </Text>
  );
  const squareClass = cn(
    SQUARE,
    'cursor-pointer transition-colors duration-150 ease-out hover:border-textColor',
    bad ? 'border-error' : 'border-borderColor',
  );
  const hatch = src ? undefined : PLACEHOLDER_SURFACE;

  return (
    <div className='flex flex-col items-start gap-2'>
      {door.library ? (
        <Button
          aria-label='logo'
          aria-invalid={bad || undefined}
          aria-busy={door.busy || undefined}
          disabled={door.busy}
          onClick={door.open}
        >
          <span className={squareClass} style={hatch}>
            {face}
          </span>
        </Button>
      ) : (
        <label
          style={hatch}
          className={cn(
            squareClass,
            'has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-textColor',
          )}
        >
          <input
            type='file'
            accept='image/png,image/jpeg'
            aria-label='logo'
            aria-invalid={bad || undefined}
            className='pointer-events-none absolute size-px opacity-0'
            onChange={(e) => {
              door.pickFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          {face}
        </label>
      )}
      {src && (
        <Button variant='underline' onClick={() => onPick({ kind: 'remove' })}>
          remove
        </Button>
      )}
      {door.window}
    </div>
  );
}
