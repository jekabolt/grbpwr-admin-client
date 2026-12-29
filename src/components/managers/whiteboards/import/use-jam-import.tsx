import { type ChangeEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { generatePath, useNavigate } from 'react-router-dom';
import { ROUTES } from 'constants/routes';
import { Button, ConfirmationModal, Progress, Text } from 'ui';
import { UNTITLED } from '../api/types';
import { useActor, useSettle } from '../api/useWhiteboards';
import { importJam, type ImportResult } from './import-jam';
import { JamError } from './jam-error';
import { resultRows } from './result-rows';

type State =
  | { step: 'running'; name: string; done: number; total?: number }
  | { step: 'done'; result: ImportResult }
  | { step: 'failed'; reason: string };

export const isJam = (file: File) => /\.jam$/i.test(file.name);

/** Import of a FigJam board: `choose` opens the file picker, `view` holds the picker and dialog. */
export function useJamImport(): {
  choose: () => void;
  start: (file: File) => void;
  view: ReactNode;
} {
  const navigate = useNavigate();
  const author = useActor();
  const settle = useSettle();
  const picker = useRef<HTMLInputElement>(null);
  const running = useRef<AbortController | null>(null);
  const [state, setState] = useState<State | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  const choose = () => picker.current?.click();

  async function start(file: File) {
    if (running.current) return;
    const task = new AbortController();
    running.current = task;
    setState({ step: 'running', name: file.name, done: 0 });
    try {
      const result = await importJam(file, {
        author,
        signal: task.signal,
        onProgress: (done, total) => {
          if (!task.signal.aborted) setState({ step: 'running', name: file.name, done, total });
        },
      });
      void settle(result.board);
      if (!task.signal.aborted) setState({ step: 'done', result });
    } catch (error) {
      if (task.signal.aborted) return;
      setState({
        step: 'failed',
        reason: error instanceof JamError ? error.message : 'Could not import this board.',
      });
    } finally {
      if (running.current === task) running.current = null;
    }
  }

  // The last picture is followed by one write of the whole board, which cannot be taken back.
  const saving = state?.step === 'running' && state.done === state.total;
  function close() {
    if (saving) return;
    running.current?.abort();
    running.current = null;
    setState(null);
  }

  const view = (
    <>
      <input
        ref={picker}
        type='file'
        // iOS does not know the extension and would grey the file out.
        accept={window.matchMedia('(pointer: coarse)').matches ? undefined : '.jam'}
        className='hidden'
        aria-label='FigJam board file'
        onChange={(e: ChangeEvent<HTMLInputElement>) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void start(file);
        }}
      />
      <ConfirmationModal
        open={!!state}
        width='sm'
        title={
          state?.step === 'done'
            ? 'import complete'
            : state?.step === 'failed'
              ? 'import failed'
              : 'importing'
        }
        hideActions={state?.step === 'running'}
        confirmLabel={state?.step === 'failed' ? 'choose file' : 'open board'}
        cancelLabel='close'
        closeOnConfirm={false}
        preventOutsideDismiss={state?.step === 'running'}
        onOpenChange={(open) => !open && close()}
        onConfirm={() => {
          if (state?.step === 'done')
            navigate(generatePath(ROUTES.whiteboard, { id: state.result.board.uuid }));
          else choose();
          close();
        }}
      >
        {state?.step === 'running' && (
          <div className='flex flex-col gap-2.5'>
            <Text size='small' className='[overflow-wrap:anywhere]'>
              {state.name}
            </Text>
            <Progress
              value={state.total ? (state.done / state.total) * 100 : undefined}
              label='Import progress'
            />
            <div className='flex items-center justify-between gap-2'>
              <Text size='small' variant='label' className='tabular-nums'>
                {state.total === undefined
                  ? 'reading'
                  : saving
                    ? 'saving'
                    : `pictures ${state.done} / ${state.total}`}
              </Text>
              <Button
                variant='secondary'
                size='sm'
                className='uppercase'
                disabled={saving}
                onClick={close}
              >
                cancel
              </Button>
            </div>
          </div>
        )}
        {state?.step === 'done' && (
          <>
            <Text size='small' className='mb-2 block [overflow-wrap:anywhere]'>
              {state.result.board.title || UNTITLED}
            </Text>
            {resultRows(state.result).map(([label, count]) => (
              <div
                key={label}
                className='flex justify-between gap-4 border-b border-hairline py-1.5 last:border-b-0'
              >
                <Text size='small'>{label}</Text>
                <Text size='small' className='tabular-nums'>
                  {count.toLocaleString('en-US')}
                </Text>
              </div>
            ))}
          </>
        )}
        {state?.step === 'failed' && (
          <Text size='small' role='alert'>
            {state.reason}
          </Text>
        )}
      </ConfirmationModal>
    </>
  );
  return { choose, start: (file) => void start(file), view };
}
