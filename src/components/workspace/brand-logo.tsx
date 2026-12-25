import { usePictureDoor } from 'components/managers/library/picker/picture-door';
import { LogoPicker } from './logo-picker';

// The logo square of the brand block (fix mockup `fLogo`): for an editor the square is the door,
// hatched with `logo` while empty, the picture once picked, × in the corner; anyone else sees a
// bare square. PNG / JPEG of at most 1 MB (the server refuses SVG, W-spec §4). The door is the
// library window (owner 20.12 «Оба через библиотеку»), a plain file without a library right.

/** The local pick: untouched, a new picture, or removed. */
export type LogoState =
  | { kind: 'keep' }
  | { kind: 'set'; base64: string; preview: string }
  | { kind: 'remove' };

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
  // A drop anywhere in the window sets the logo too (lib/file-drop, through the door).
  const door = usePictureDoor({
    label: 'logo',
    enabled: live,
    onPicked: (read) => onPick({ kind: 'set', base64: read.base64, preview: read.preview }),
    onBad,
  });

  return (
    <>
      <LogoPicker
        src={src}
        label='logo'
        readOnly={!live}
        bad={bad}
        busy={door.busy}
        onBrowse={door.library ? door.open : undefined}
        onFile={door.pickFile}
        onRemove={() => onPick({ kind: 'remove' })}
      />
      {live && door.window}
    </>
  );
}
