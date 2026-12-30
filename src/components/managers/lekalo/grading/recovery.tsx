import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, ConfirmationModal, Text } from 'ui';
import { wsKey, wsLocal } from 'lib/workspace/storage';
import { downloadFile } from 'lib/pattern-export/download';
import {
  makeShirtProjectDownload,
  type ShirtDxfSource,
  type ShirtProjectState,
} from '../export-project';
import type { ShirtFixture } from '../fixture';
import type { PatternSourceFiles } from '../pattern-source';
import type { ShirtSizeRangeEdits } from '../size-range';
import { captureSizeRange } from './grade-archive';
import { listGradeBackups, readGradeBackup, writeGradeBackup, type GradeBackup } from './backup';

type Props = {
  record: readonly [string, string | null];
  current: ShirtFixture;
  fixture: ShirtFixture;
  project: ShirtProjectState;
  source: ShirtDxfSource;
  files?: PatternSourceFiles;
  range: ShirtSizeRangeEdits;
  onAvailable: (recovery?: { open: () => void }) => void;
};

function keepRange(files: PatternSourceFiles | undefined, current: ShirtFixture) {
  // Capture before the storage event. A later export must not pick up a
  // different writer's size cuts or fail because that writer removed them.
  const saved = files?.rul
    ? captureSizeRange(files, current).then(
        (read) => ({ read }),
        (error: unknown) => ({ error }),
      )
    : undefined;
  return async () => {
    const result = await saved;
    if (result && 'error' in result) throw result.error;
    return result?.read?.();
  };
}

type BackupInputs = Pick<
  Props,
  'current' | 'fixture' | 'source' | 'files' | 'range' | 'project'
> & {
  records: (Props['record'] | undefined)[];
  local: boolean;
  ready: boolean;
};

// Keep the previous backup when the user simply opens a file, changes the
// camera, or undoes the first rule. Never promote another tab's stale state.
export function useGradeBackup(input: BackupInputs) {
  const [status, setStatus] = useState<'saving' | 'failed' | 'idle'>('idle');
  const previous = useRef(input);
  const pending = useRef(0);
  useEffect(() => {
    const { records, local, ready, current, project, source, fixture, files, range } = input;
    const old = previous.current;
    const outline = records[0];
    if (
      !local ||
      !old.local ||
      current !== old.current ||
      !outline ||
      !project.editable?.geometry.grading
    ) {
      previous.current = input;
      return;
    }
    if (!ready) return;
    previous.current = input;
    if (range === old.range && records.every((record, i) => record?.[1] === old.records[i]?.[1]))
      return;
    const revision = ++pending.current;
    setStatus('saving');
    async function save(key: string) {
      const info = {
        key,
        id: crypto.randomUUID(),
        saved: Date.now(),
        size: current.projection.sizeToken,
        name: project.editable?.draftName ?? source.fileName,
      };
      const consistent = () => records.every((row) => row && wsLocal.getItem(row[0]) === row[1]);
      if (!consistent()) throw Error('Drawing changed.');
      const collectSizeRange = keepRange(files, current);
      // Collapse a burst of edits before encoding a large pattern. The range
      // has already been captured so waiting cannot pull in a later cut.
      await new Promise<void>((resolve) => window.setTimeout(resolve, 150));
      if (pending.current !== revision) return;
      const { blob } = await makeShirtProjectDownload(
        fixture,
        source,
        { ...project, collectSizeRange },
        'recovery',
      );
      if (pending.current !== revision) return;
      if (!consistent()) throw Error('Drawing changed.');
      await writeGradeBackup(info, blob, () => pending.current === revision && consistent());
    }
    void save(outline[0]).then(
      () => {
        if (pending.current === revision) setStatus('idle');
      },
      () => {
        if (pending.current === revision) setStatus('failed');
      },
    );
  }, [input]);
  return status;
}

export function GradeBackups({
  status,
  onClose,
  onOpen,
}: {
  status: ReturnType<typeof useGradeBackup>;
  onClose: () => void;
  onOpen?: (file: File) => Promise<boolean>;
}) {
  const [rows, setRows] = useState<GradeBackup[]>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let active = true;
    void listGradeBackups().then(
      (list) => {
        if (active) setRows(list);
      },
      () => {
        if (active) setError('Local storage is unavailable.');
      },
    );
    return () => {
      active = false;
    };
  }, [status]);
  async function load(id: string, open?: typeof onOpen) {
    setBusy(true);
    setError('');
    try {
      const file = await readGradeBackup(id);
      if (!body.current) return;
      if (open) {
        if (await open(file)) onClose();
        else setError('Could not open this copy. The ZIP is still available.');
      } else downloadFile(file, file.name, file.type, body.current);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load this backup.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <ConfirmationModal
      open
      sheet
      hideActions
      bodyRef={body}
      title='Grading backups'
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      onConfirm={onClose}
    >
      <div className='flex flex-col gap-3'>
        <Text component='p'>
          Latest applied grading for up to five local projects in this browser.
        </Text>
        {status === 'saving' && (
          <Text component='p' role='status'>
            Saving grading…
          </Text>
        )}
        {status === 'failed' && (
          <Text component='p' role='alert' variant='errorLabel'>
            Latest changes could not be backed up. Export the project ZIP before closing.
          </Text>
        )}
        {error && (
          <Text component='p' role='alert' variant='errorLabel'>
            {error}
          </Text>
        )}
        {rows?.length === 0 && status === 'idle' && <Text component='p'>No backups yet.</Text>}
        {rows?.map((row) => (
          <div
            className='flex flex-wrap items-center gap-2 border-t border-borderColor pt-3'
            key={row.id}
          >
            <div className='min-w-0 flex-1 basis-44 [overflow-wrap:anywhere]'>
              <Text component='p'>
                <strong>
                  {row.name} · {row.size}
                </strong>
              </Text>
              <Text component='p'>{new Date(row.saved).toLocaleString()}</Text>
            </div>
            <div className='flex gap-2'>
              <Button
                variant='secondary'
                size='xs'
                className='min-h-11'
                disabled={busy}
                onClick={() => void load(row.id)}
              >
                download zip
              </Button>
              {onOpen && (
                <Button
                  variant='main'
                  size='xs'
                  className='min-h-11'
                  disabled={busy}
                  onClick={() => void load(row.id, onOpen)}
                >
                  open copy
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>
    </ConfirmationModal>
  );
}

// Only the already applied project in this tab, never a transient preview,
// is offered for rescue. No automatic merge or writes to shared storage.
export function GradeRecovery({
  record,
  current,
  fixture,
  project,
  source,
  files,
  range,
  onAvailable,
}: Props) {
  const [key, expected] = record;
  const body = useRef<HTMLDivElement>(null);
  const snapshot = useRef<ReturnType<typeof keepRange> | undefined>(undefined);
  const [copy, setCopy] = useState<() => ReturnType<typeof makeShirtProjectDownload>>();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dismissed = useRef<string | null | undefined>(undefined);
  const originKey = current.gradingOriginKey;
  useLayoutEffect(() => {
    if (!copy) return;
    onAvailable({ open: () => setOpen(true) });
    return () => onAvailable();
  }, [copy, onAvailable]);
  useLayoutEffect(() => {
    snapshot.current = keepRange(files, current);
  }, [files, current, range]);
  const last = useRef({ fixture, project, source });
  useLayoutEffect(() => {
    last.current = { fixture, project, source };
  }, [fixture, project, source]);
  useLayoutEffect(() => {
    const watched = originKey ?? key;
    const storageKey = wsKey(watched);
    let before: string | null;
    try {
      before = originKey ? wsLocal.getItem(watched) : expected;
    } catch {
      return;
    }
    if (before === null) return;
    const check = () => {
      let actual: string | null;
      try {
        actual = wsLocal.getItem(watched);
      } catch {
        return;
      }
      if (before === actual) {
        dismissed.current = undefined;
        setCopy(undefined);
        return;
      }
      if (actual === dismissed.current) return;
      dismissed.current = actual;
      const { fixture, source, project } = last.current;
      const collectSizeRange = snapshot.current;
      setError('');
      setOpen(true);
      setCopy(
        () => () => makeShirtProjectDownload(fixture, source, { ...project, collectSizeRange }),
      );
    };
    const changed = (event: StorageEvent) => {
      if (event.key === null || event.key === storageKey) check();
    };
    window.addEventListener('storage', changed);
    window.addEventListener('pageshow', check);
    window.addEventListener('focus', check);
    check();
    return () => {
      window.removeEventListener('storage', changed);
      window.removeEventListener('pageshow', check);
      window.removeEventListener('focus', check);
    };
  }, [key, expected, originKey]);
  if (!copy || !open) return null;
  async function save() {
    if (!copy || busy) return;
    setBusy(true);
    setError('');
    try {
      const { blob, fileName } = await copy();
      if (!body.current) return;
      downloadFile(blob, fileName.replace(/\.zip$/i, '-copy.zip'), blob.type, body.current);
      setOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not prepare the project ZIP.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <ConfirmationModal
      open
      sheet
      bodyRef={body}
      contentData={{ 'data-grade-review': 'recovery' }}
      title='Pattern changed in another tab'
      confirmLabel='Download copy'
      cancelLabel='Stay here'
      confirmLoading={busy}
      cancelDisabled={busy}
      closeOnConfirm={false}
      preventOutsideDismiss
      onOpenChange={(next) => {
        if (!busy) setOpen(next);
      }}
      onConfirm={() => void save()}
    >
      <Text component='p'>
        Download this tab’s grading before reloading. The ZIP includes applied changes only. The
        other tab keeps its edits.
      </Text>
      {error && (
        <Text component='p' role='alert' variant='errorLabel'>
          {error}
        </Text>
      )}
    </ConfirmationModal>
  );
}
