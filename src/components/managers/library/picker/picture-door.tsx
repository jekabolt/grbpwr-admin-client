import { useQueryClient } from '@tanstack/react-query';
import { type PickedLogo, readLogo } from 'components/auth/logo';
import { usePermissions } from 'components/managers/accounts/utils/permissions';
import { fetchMediaBlob } from 'lib/features/media-blob';
import { useScreenFileDrop } from 'lib/file-drop';
import { currentHost } from 'lib/host';
import { useSnackBarStore } from 'lib/stores/store';
import { featureOn } from 'lib/workspace/features';
import { useWorkspace } from 'lib/workspace/use-workspace';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { type LibraryItem, type LibraryRef, refKey, type RefKey } from '../api/types';
import { invalidateLibrary } from '../hooks/useLibraryMutations';
import type { UploadAs } from '../upload/route';
import { uploadOne } from '../upload/use-library-upload';
import { LibraryPicker } from './library-picker';
import {
  pictureDoorOf,
  pictureUrlOf,
  SQUARE_PICTURE_KINDS,
  toSquarePicture,
} from './square-picture';

// THE DOOR OF A PICTURE SQUARE (the team logo of /workspace, the avatar of /me). Owner 20.12:
// «Оба через библиотеку». On a team address, for a person who reads the library and may upload
// into it, a click opens the one library window: pick a picture, or upload one into the library
// with the window's own door; a file dropped on the screen goes into the library too. Anywhere
// else (a legacy host, no library right) the square keeps the plain file of before.

/** Which way a new file goes into the library; null — the plain file. */
export function useLibraryPictureDoor(): UploadAs | null {
  const { workspace } = useWorkspace();
  const { hasSection, resolved } = usePermissions();
  if (!workspace || !resolved) return null;
  return pictureDoorOf(currentHost().kind, (gate) => featureOn(workspace, gate), hasSection);
}

/** One file into the library, then into the square: both or neither. */
async function intoLibrary(
  file: File,
  as: UploadAs,
): Promise<
  { ok: true; ref: LibraryRef; picture: PickedLogo | null } | { ok: false; reason: string }
> {
  const [upload, picture] = await Promise.all([
    uploadOne(file, as),
    toSquarePicture(file).catch(() => null),
  ]);
  if (!upload.ok) {
    if (picture) URL.revokeObjectURL(picture.preview);
    return upload;
  }
  return { ok: true, ref: upload.ref, picture };
}

function SquarePictureWindow({
  open,
  onOpenChange,
  title,
  uploadAs,
  onPicked,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  uploadAs: UploadAs;
  onPicked: (picture: PickedLogo) => void;
}) {
  const qc = useQueryClient();
  const { showMessage } = useSnackBarStore();
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<LibraryRef[]>([]);
  const [errors, setErrors] = useState<Partial<Record<RefKey, string>>>({});

  useEffect(() => {
    if (!open) {
      setBusy(false);
      setSelected([]);
      setErrors({});
    }
  }, [open]);

  const done = (picture: PickedLogo) => {
    onPicked(picture);
    onOpenChange(false);
  };

  const choose = async (refs: LibraryRef[], items: LibraryItem[]) => {
    const ref = refs[0];
    if (!ref || busy) return;
    const url = pictureUrlOf(items[0]);
    const key = refKey(ref);
    setSelected([ref]);
    setBusy(true);
    try {
      const picture = url ? await toSquarePicture(await fetchMediaBlob(url)) : null;
      if (picture) return done(picture);
      setErrors((e) => ({ ...e, [key]: 'not usable' }));
      setSelected([]);
    } catch {
      setErrors((e) => ({ ...e, [key]: 'not read' }));
      setSelected([]);
    } finally {
      setBusy(false);
    }
  };

  const upload = async (files: File[]) => {
    const file = files[0];
    if (!file || busy) return;
    setBusy(true);
    try {
      const got = await intoLibrary(file, uploadAs);
      if (!got.ok) return showMessage(got.reason, 'error');
      void invalidateLibrary(qc);
      if (got.picture) return done(got.picture);
      setErrors((e) => ({ ...e, [refKey(got.ref)]: 'not usable' }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <LibraryPicker
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      accept='visual'
      kinds={SQUARE_PICTURE_KINDS}
      multiple={false}
      selected={selected}
      onSelectionChange={(refs, items) => void choose(refs, items)}
      onUpload={(files) => void upload(files)}
      pasteSelects
      errors={errors}
      hint={busy ? 'working…' : undefined}
      busy={busy}
    />
  );
}

export type PictureDoor = {
  /** The square opens the library window (`open`); false — the plain file input (`pickFile`). */
  library: boolean;
  open: () => void;
  /** The plain door: a file from the system window. */
  pickFile: (file: File | undefined) => void;
  /** A dropped file is on its way into the library. */
  busy: boolean;
  /** The window; render it beside the square. */
  window: ReactNode;
};

/**
 * The door of one picture square. `label` names it (the window's title and the drop's words);
 * `enabled` off — no drop target, no window. A picture that passes reaches `onPicked`; one the
 * square cannot send (not a PNG / JPEG of at most 1 MB, nothing to draw) reaches `onBad`.
 */
export function usePictureDoor({
  label,
  enabled,
  onPicked,
  onBad,
}: {
  label: string;
  enabled: boolean;
  onPicked: (picture: PickedLogo) => void;
  onBad: () => void;
}): PictureDoor {
  const qc = useQueryClient();
  const { showMessage } = useSnackBarStore();
  const uploadAs = useLibraryPictureDoor();
  const library = enabled && uploadAs !== null;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const pickFile = (file: File | undefined) => {
    if (!file) return;
    void readLogo(file).then((read) => (read ? onPicked(read) : onBad()));
  };

  const dropped = async (file: File | undefined) => {
    if (!file || !uploadAs || busyRef.current) return;
    // Not a picture: nothing goes into the library, the square turns red as before.
    if (!file.type.startsWith('image/')) return onBad();
    busyRef.current = true;
    setBusy(true);
    try {
      const got = await intoLibrary(file, uploadAs);
      if (!got.ok) return showMessage(got.reason, 'error');
      void invalidateLibrary(qc);
      if (got.picture) onPicked(got.picture);
      else onBad();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  // A drop anywhere in the window sets the picture (lib/file-drop); with the library door it goes
  // into the library first. The open window takes drops itself (its target is the newer one).
  useScreenFileDrop({
    enabled,
    label,
    onFiles: (files) => (library ? void dropped(files[0]) : pickFile(files[0])),
  });

  return {
    library,
    open: () => setOpen(true),
    pickFile,
    busy,
    window:
      library && uploadAs ? (
        <SquarePictureWindow
          open={open}
          onOpenChange={setOpen}
          title={label}
          uploadAs={uploadAs}
          onPicked={onPicked}
        />
      ) : null,
  };
}
