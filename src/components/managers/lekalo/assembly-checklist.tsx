import { useEffect, useState } from 'react';
import { Button, Close, GroupLabel, Text } from 'ui';

import { cn } from 'lib/utility';

import type { AssemblyError, AssemblyKind, FixId } from './assembly-error';

const GROUPS: readonly (readonly [label: string, kind: AssemblyKind])[] = [
  ['seams', 'seam'],
  ['layout', 'placement'],
  ['pieces', 'piece-mesh'],
  ['folds', 'fold'],
  ['hems', 'hem'],
  ['pleats', 'pleat'],
  ['collar', 'collar'],
  ['fasteners', 'fastener'],
  ['edits', 'project-data'],
  ['fabric', 'material'],
  ['mannequin', 'mannequin'],
  ['browser', 'runtime'],
];

/** The row's «where» when the problem names no seam or piece. */
const WHERE: Readonly<Record<AssemblyKind, string>> = {
  seam: 'seam',
  placement: 'layout',
  'piece-mesh': 'piece',
  fold: 'fold',
  hem: 'hem',
  pleat: 'pleat',
  collar: 'collar',
  fastener: 'fastening',
  'project-data': 'project',
  material: 'fabric',
  mannequin: 'mannequin',
  runtime: '3d',
};

const FIX_LABEL: Readonly<Record<FixId, string>> = {
  skip: 'skip in 3d',
  'step-apart': 'step apart',
  'reset-layout': 'reset layout',
  fast: 'fast mesh',
  'hold-out': 'hold out',
  retry: 'retry',
};

const ROW =
  'flex min-h-8 w-full items-center gap-2 px-1.5 py-1 text-left text-control [overflow-wrap:anywhere]';

export type AssemblySkipped = Readonly<{ id: string; name: string }>;

export type AssemblyChecklistProps = Readonly<{
  /** Undefined until the checks ran: the header then shows no count. */
  problems: readonly AssemblyError[] | undefined;
  /** Seams the 3D build leaves out; each row undoes its skip. */
  skippedSeams: readonly AssemblySkipped[];
  /** Pieces held out of the 3D build; each row brings its piece back. */
  heldOutPieces: readonly AssemblySkipped[];
  /** Seam or piece names of the problem's target, never ids. */
  where: (problem: AssemblyError) => string | undefined;
  /** The full message for a hover, with names in place of ids. */
  detail: (problem: AssemblyError) => string;
  /** Fixes the problem's target can take now. */
  fixes: (problem: AssemblyError) => readonly FixId[];
  disabled?: boolean;
  onSelect: (problem: AssemblyError) => void;
  onFix: (fix: FixId, problem: AssemblyError) => void;
  onUnskipSeam: (id: string) => void;
  onRestorePiece: (id: string) => void;
  onPlayAnyway: () => void;
  /** The rail mounts the checklist only while it is open; the screen keeps its status line otherwise. */
  onShownChange?: (shown: boolean) => void;
}>;

const problemKey = ({ kind, message, target }: AssemblyError) =>
  JSON.stringify([kind, message, target?.seamId, target?.pieceId, target?.markId]);

/** Every problem that stops the 3D build, grouped by what the user changes, each with its fixes. */
export function AssemblyChecklist({
  problems,
  skippedSeams,
  heldOutPieces,
  where,
  detail,
  fixes,
  disabled,
  onSelect,
  onFix,
  onUnskipSeam,
  onRestorePiece,
  onPlayAnyway,
  onShownChange,
}: AssemblyChecklistProps) {
  const [selectedKey, setSelectedKey] = useState<string>();
  const count = problems?.length ?? 0;
  useEffect(() => {
    onShownChange?.(true);
    return () => onShownChange?.(false);
  }, [onShownChange]);

  return (
    <section aria-label='assembly' className='mb-4'>
      <div className='flex min-h-6 items-center gap-2'>
        <Text component='h3' className='font-bold'>
          assembly
        </Text>
        {count ? (
          <Text component='span' variant='errorLabel'>
            {count} to fix
          </Text>
        ) : (
          problems && (
            <Text component='span' variant='label'>
              ready
            </Text>
          )
        )}
        {count > 0 && (
          <Button
            type='button'
            variant='underline'
            size='xs'
            className='ml-auto'
            disabled={disabled}
            onClick={onPlayAnyway}
          >
            play anyway
          </Button>
        )}
      </div>
      {GROUPS.map(([label, kind]) => {
        const items = problems?.filter((problem) => problem.kind === kind) ?? [];
        const skipped = kind === 'seam' ? skippedSeams : [];
        const heldOut = kind === 'piece-mesh' ? heldOutPieces : [];
        if (!items.length && !skipped.length && !heldOut.length) return null;
        return (
          <div key={kind}>
            <GroupLabel>{label}</GroupLabel>
            <ol className='divide-y divide-hairline' aria-label={label}>
              {items.map((problem) => {
                const key = problemKey(problem);
                const selected = key === selectedKey;
                const available = selected ? fixes(problem) : [];
                return (
                  <li key={key}>
                    <Button
                      type='button'
                      aria-expanded={selected}
                      title={detail(problem)}
                      className={cn(
                        ROW,
                        'hover:bg-pageBg focus-visible:-outline-offset-2 press:bg-pageBg press:text-textColor',
                        selected && 'bg-pageBg',
                      )}
                      onClick={() => {
                        setSelectedKey(selected ? undefined : key);
                        if (!selected) onSelect(problem);
                      }}
                    >
                      <span className='min-w-0 flex-1'>{where(problem) ?? WHERE[kind]}</span>
                      <span className='shrink-0 text-error'>{problem.what}</span>
                    </Button>
                    {available.length > 0 && (
                      <div className='flex flex-wrap gap-1 bg-pageBg px-1.5 pb-1.5'>
                        {available.map((fix) => (
                          <Button
                            key={fix}
                            type='button'
                            size='xs'
                            variant='secondary'
                            className='bg-bgColor'
                            disabled={disabled}
                            onClick={() => {
                              setSelectedKey(undefined);
                              onFix(fix, problem);
                            }}
                          >
                            {FIX_LABEL[fix]}
                          </Button>
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
              {[
                ...skipped.map((item) => ({ ...item, restore: onUnskipSeam })),
                ...heldOut.map((item) => ({ ...item, restore: onRestorePiece })),
              ].map(({ id, name, restore }) => (
                <li key={'skipped:' + id} className={ROW}>
                  <span className='min-w-0 flex-1'>{name}</span>
                  <Text component='span' variant='label' className='shrink-0'>
                    skipped in 3d
                  </Text>
                  <Close
                    size='sm'
                    aria-label={'back in 3d: ' + name}
                    disabled={disabled}
                    onClick={() => restore(id)}
                  />
                </li>
              ))}
            </ol>
          </div>
        );
      })}
    </section>
  );
}
