import { useEffect, useRef, useState } from 'react';
import { Button, ConfirmationModal, Text } from 'ui';
import { adminService } from 'api/api';
import { downloadFile } from 'lib/pattern-export/download';
import { readShirtProjectArchive } from './export-project';
import { displayPatternProjectTitle } from './project-store';
import {
  type SaveAttempt,
  type SaveCopy,
  type Receipt,
  checkReceipt,
  changedPieces,
  listSaveCopies,
  forgetSaveCopy,
  loadSaveCopy,
} from './project-recovery';

export type InterruptedSave = SaveAttempt & { reason: 'conflict' | 'unknown' | 'rejected' };

type Props = {
  attempt?: InterruptedSave;
  account: string;
  changed: boolean;
  projectId?: string;
  canCopy: boolean;
  close: () => void;
  retry: (confirmed?: Receipt) => Promise<void>;
  saveAs: () => void;
  reload: (server: NonNullable<Receipt['server']>) => Promise<boolean>;
  open?: (file: File) => Promise<boolean>;
};
const size = 'min-h-11 min-w-11';
export function ProjectRecovery({
  attempt,
  account,
  changed,
  projectId,
  canCopy,
  close,
  retry,
  saveAs,
  reload,
  open,
}: Props) {
  const [receipt, setReceipt] = useState<Receipt>();
  const [diff, setDiff] = useState<string[]>();
  const [confirm, setConfirm] = useState('');
  const [copies, setCopies] = useState<SaveCopy[]>();
  const [checked, showChecked] = useState<{ key: string; message: string }>();
  const [busy, setBusy] = useState(false);
  const [error, warn] = useState('');
  const [round, check] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    async function read() {
      if (!attempt) {
        const rows = await listSaveCopies(account);
        if (live) setCopies(rows);
        return;
      }
      const result = await checkReceipt(adminService, attempt);
      if (!live) return;
      setReceipt(result);
      if (result.state === 'conflict') {
        try {
          const a = await readShirtProjectArchive(new File([attempt.blob], 'local.zip'));
          const b = await readShirtProjectArchive(result.server.archive);
          if (live) setDiff(changedPieces(a.project, b.project));
        } catch {
          // A receipt is still valid when the editor cannot compare this archive version.
        }
      }
    }
    void read().catch(() => {
      if (live)
        warn(
          attempt
            ? 'Could not check the server. Keep this tab open or download the ZIP.'
            : 'Cannot read local copies in this browser.',
        );
    });
    return () => {
      live = false;
    };
  }, [account, attempt, round]);
  async function run(work: () => Promise<void>) {
    if (busy) return;
    warn('');
    setBusy(true);
    try {
      await work();
    } catch {
      warn('Could not complete the action. Keep this tab open and download the ZIP.');
    } finally {
      setBusy(false);
    }
  }
  const state = receipt?.state;
  const server = receipt?.server;
  const conflict = attempt?.reason === 'conflict' || state === 'conflict';
  const refresh = () => {
    setReceipt(undefined);
    setConfirm('');
    setDiff(undefined);
    warn('');
    check((n) => n + 1);
  };
  const same = state === 'saved' || state === 'match';
  const title =
    state === 'match'
      ? 'matching project'
      : !attempt
        ? 'local copies'
        : state === 'saved'
          ? 'save verified'
          : conflict
            ? 'project changed'
            : attempt.reason === 'rejected'
              ? 'save failed'
              : 'save unconfirmed';
  const download = (blob: Blob) => {
    if (ref.current) downloadFile(blob, 'lekalo-local-copy.zip', 'application/zip', ref.current);
  };
  return (
    <ConfirmationModal
      open
      sheet
      hideActions
      title={title}
      bodyRef={ref}
      contentData={{ 'data-cad-dialog': '' }}
      onOpenChange={(v) => {
        if (!v && !busy) close();
      }}
      onConfirm={() => {
        if (!busy) close();
      }}
    >
      <div
        data-project-recovery={attempt ? state ?? 'checking' : 'copies'}
        className='grid min-w-0 gap-3 text-small [@media(any-pointer:coarse)]:[--menu-row:calc(var(--spacing)*11)] [&_button]:min-h-11 [&_button]:min-w-11'
      >
        {attempt ? (
          <div className='grid min-w-0 gap-3'>
            <p className='break-words'>
              {displayPatternProjectTitle(attempt.copy.name)} · {attempt.copy.size}
            </p>
            <div
              className='grid min-w-0 grid-cols-2 gap-3 border-y border-borderColor py-2'
              aria-live='polite'
            >
              <div>
                this tab
                <p className='text-labelColor'>
                  {attempt.copy.version ? 'from v' + attempt.copy.version : 'new project'}
                </p>
                <p>{attempt.stored ? 'ZIP kept on this device' : 'ZIP in this tab only'}</p>
              </div>
              <div>
                server
                <p className='text-labelColor'>
                  {server
                    ? 'v' + server.project.currentRevision
                    : error
                      ? 'unavailable'
                      : state
                        ? 'unconfirmed'
                        : 'checking…'}
                </p>
                <p>
                  {same
                    ? 'same ZIP'
                    : state === 'unchanged'
                      ? 'unchanged'
                      : state === 'conflict'
                        ? 'different version'
                        : ''}
                </p>
              </div>
            </div>
            {!!diff?.length && (
              <p className='break-words'>
                Pieces that differ · {diff.slice(0, 5).join(', ')}
                {diff.length > 5 ? ' +' + (diff.length - 5) : ''}
              </p>
            )}
            {changed && (
              <p role='status'>
                There are newer edits in this tab. The ZIP is from the last save attempt.
              </p>
            )}
            {!attempt.stored && (
              <p role='alert'>Browser storage unavailable. Download this ZIP before leaving.</p>
            )}
            {state === 'match' && server && (
              <p>
                The ZIP matches project {server.project.id}. Choose whether to continue in that
                project.
              </p>
            )}
            {state === 'unknown' && (
              <p>No verified receipt. Check your projects before creating another copy.</p>
            )}
            {state === 'conflict' && !attempt.stored && (
              <p>Reload is unavailable until a local copy can be kept.</p>
            )}
            {confirm === 'load' && server ? (
              <>
                <p>
                  Replace this tab with server v{server.project.currentRevision}? A separate ZIP of
                  your current work will stay in local copies.
                </p>
                <div className='flex flex-wrap justify-end gap-2'>
                  <Button className={size} size='xs' disabled={busy} onClick={() => setConfirm('')}>
                    cancel
                  </Button>
                  <Button
                    className={size}
                    size='xs'
                    variant='main'
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        if (await reload(server)) close();
                        else
                          warn(
                            'Server version not loaded. Check the version and local storage before trying again.',
                          );
                      })
                    }
                  >
                    load server version
                  </Button>
                </div>
              </>
            ) : (
              <>
                <div className='flex flex-wrap gap-2'>
                  <Button
                    className={size}
                    size='xs'
                    variant='underline'
                    disabled={busy}
                    onClick={() => download(attempt.blob)}
                  >
                    download zip
                  </Button>
                  {!same && (
                    <Button
                      className={size}
                      size='xs'
                      variant='underline'
                      disabled={busy}
                      onClick={refresh}
                    >
                      check again
                    </Button>
                  )}
                  {state === 'conflict' &&
                    attempt.stored &&
                    server &&
                    projectId === server.project.id && (
                      <Button
                        className={size}
                        size='xs'
                        variant='underline'
                        disabled={busy}
                        onClick={() => setConfirm('load')}
                      >
                        reload…
                      </Button>
                    )}
                </div>
                <div className='flex flex-wrap justify-end gap-2'>
                  <Button
                    className={size}
                    size='xs'
                    variant='secondary'
                    disabled={busy}
                    onClick={close}
                  >
                    keep editing
                  </Button>
                  {!same && canCopy && (
                    <Button
                      className={size}
                      size='xs'
                      variant='secondary'
                      disabled={busy}
                      onClick={saveAs}
                    >
                      save as copy
                    </Button>
                  )}
                  {(same || (state === 'unchanged' && !conflict)) && (
                    <Button
                      className={size}
                      size='xs'
                      variant='main'
                      disabled={busy}
                      onClick={() => void run(() => retry(receipt))}
                    >
                      {state === 'match'
                        ? 'use matching project'
                        : state === 'saved'
                          ? 'use receipt'
                          : 'retry save'}
                    </Button>
                  )}
                </div>
              </>
            )}
          </div>
        ) : (
          <>
            <Text component='p'>
              Local ZIPs from interrupted saves in this browser. Opening a copy leaves the server
              version unchanged.
            </Text>
            {!copies?.length && !error && <p>{copies ? 'No local copies.' : 'Reading copies…'}</p>}
            {copies?.map((c) => (
              <div key={c.key} className='grid gap-1 border-t border-borderColor pt-2'>
                <p className='break-words'>
                  {displayPatternProjectTitle(c.name)} · {c.size}
                  {c.version ? ' · v' + c.version : ''}
                </p>
                <span className='text-labelColor'>{new Date(c.saved).toLocaleString()}</span>
                {checked?.key === c.key && <p role='status'>{checked.message}</p>}
                {confirm === c.key ? (
                  <>
                    <p>Delete this local ZIP from this browser?</p>
                    <div className='flex flex-wrap justify-end gap-2'>
                      <Button
                        className={size}
                        size='xs'
                        disabled={busy}
                        onClick={() => setConfirm('')}
                      >
                        cancel
                      </Button>
                      <Button
                        className={size}
                        size='xs'
                        variant='main'
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await forgetSaveCopy(account, c.key);
                            refresh();
                          })
                        }
                      >
                        delete local zip
                      </Button>
                    </div>
                  </>
                ) : (
                  <div className='flex flex-wrap justify-end gap-2'>
                    {(c.creationId || c.projectId) && (
                      <Button
                        className={size}
                        size='xs'
                        variant='secondary'
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            showChecked(undefined);
                            const blob = await loadSaveCopy(account, c.key);
                            const status = await checkReceipt(adminService, {
                              copy: c,
                              blob,
                              stored: true,
                            });
                            showChecked({
                              key: c.key,
                              message:
                                status.state === 'saved'
                                  ? 'Saved on server · v' + status.server.project.currentRevision
                                  : status.state === 'conflict'
                                    ? 'Server version differs. Keep this ZIP.'
                                    : 'No confirmed save. Keep this ZIP.',
                            });
                          })
                        }
                      >
                        check server
                      </Button>
                    )}
                    <Button
                      className={size}
                      size='xs'
                      variant='underline'
                      disabled={busy}
                      onClick={() => setConfirm(c.key)}
                    >
                      delete
                    </Button>
                    <Button
                      className={size}
                      size='xs'
                      variant='secondary'
                      disabled={busy}
                      onClick={() =>
                        void run(async () => download(await loadSaveCopy(account, c.key)))
                      }
                    >
                      download zip
                    </Button>
                    {open && (
                      <Button
                        className={size}
                        size='xs'
                        variant='main'
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            if (await open(await loadSaveCopy(account, c.key))) close();
                            else warn('This copy could not be opened. You can still download it.');
                          })
                        }
                      >
                        open copy
                      </Button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </>
        )}
        {error && <p role='alert'>{error}</p>}
      </div>
    </ConfirmationModal>
  );
}
