import { v4 as uuidv4 } from 'uuid';
import { useState, type ChangeEvent, type PointerEvent } from 'react';
import { Button, Input } from 'ui';
import { ptsAttr } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import type { ShirtFixture } from './fixture';
import type { PatternMark } from './pattern-marks';
import { stiffenFactor } from './piece-hold';
import { cellMm } from './piece-mesh';
import { PURPOSE } from 'lib/pattern-import/fabrics/scope';

export function MeshIcon() {
  return (
    <svg
      viewBox='0 0 18 18'
      width={18}
      height={18}
      stroke='currentColor'
      fill='none'
      strokeWidth={1.2}
      strokeLinejoin='round'
    >
      <path d='M2 2H16V16H2Z M2 9H16 M9 2V16 M2 9L9 2L16 9L9 16Z M2 2L9 9L16 16 M2 16L9 9L16 2' />
    </svg>
  );
}

export function FreezeIcon() {
  return (
    <svg
      viewBox='0 0 18 18'
      width={18}
      height={18}
      stroke='currentColor'
      fill='none'
      strokeWidth={1.4}
      strokeLinecap='round'
    >
      {[0, 60, 120].map((a) => (
        <path
          key={a}
          transform={`rotate(${a} 9 9)`}
          d='M9 1V17 M6.8 2.8L9 5L11.2 2.8 M6.8 15.2L9 13L11.2 15.2'
        />
      ))}
    </svg>
  );
}

export function StiffenIcon() {
  return (
    <svg
      viewBox='0 0 18 18'
      width={18}
      height={18}
      stroke='currentColor'
      fill='none'
      strokeWidth={1.5}
      strokeLinejoin='round'
    >
      <path d='M1 9L9 5L17 9L9 13Z M1 12L9 16L17 12 M9 5V1 M6 4L9 1L12 4' />
    </svg>
  );
}

export function SkipPieceIcon() {
  return (
    <svg
      viewBox='0 0 18 18'
      width={18}
      height={18}
      stroke='currentColor'
      fill='none'
      strokeWidth={1.4}
      strokeLinecap='round'
      strokeLinejoin='round'
    >
      <path d='M3 11V2H7Q7 6 11 6H14V7 M15 10V16H6 M2 16L16 2' />
    </svg>
  );
}

type PieceTool = 'mesh' | 'freeze' | 'stiffen' | 'skip piece';
export function usePieceTools(
  fixture: ShirtFixture,
  marks: readonly PatternMark[],
  write: (marks: readonly PatternMark[]) => void,
) {
  const [active, setActive] = useState<PieceTool>();
  const freeze = active === 'freeze',
    stiff = active === 'stiffen',
    skip = active === 'skip piece';
  const matches = (m: PatternMark) =>
    skip
      ? m.skipFitting
      : freeze
        ? m.hold && 'frozen' in m.hold
        : stiff
          ? m.hold && 'stiffnessMultiplier' in m.hold
          : m.meshMm !== undefined;
  const [selected, select] = useState<string>();
  const [draft, setDraft] = useState<{ pieceId: string; source?: PatternMark; value: string }>();
  const saved = marks.find((m) => m.pieceId === selected && matches(m));
  const previous =
    stiff && saved?.hold && 'stiffnessMultiplier' in saved.hold
      ? saved.hold.stiffnessMultiplier
      : saved?.meshMm;
  const value =
    draft && draft.pieceId === selected && draft.source === saved
      ? draft.value
      : String(previous ?? '');
  const piece = (id: string) => fixture.pieces.find((p) => p.pieceId === id);
  const unavailable =
    skip &&
    selected &&
    !saved &&
    (fixture.patternSlots?.get(selected) === PURPOSE.interfacing
      ? 'interfacing'
      : !fixture.pieces.some(
            ({ pieceId }) =>
              pieceId !== selected &&
              fixture.patternSlots?.get(pieceId) !== PURPOSE.interfacing &&
              !marks.some((m) => m.pieceId === pieceId && m.skipFitting),
          )
        ? 'last piece'
        : undefined);
  const schema = stiff ? stiffenFactor : cellMm;
  const size = schema.safeParse(Number(value));
  function reset(id?: string) {
    select(id);
    setDraft(undefined);
  }
  function close() {
    reset();
    setActive(undefined);
  }
  function pick(event: PointerEvent<HTMLDivElement>) {
    if (
      !active ||
      event.button !== 0 ||
      event.shiftKey ||
      event.metaKey ||
      event.ctrlKey ||
      !(event.target instanceof Element)
    )
      return false;
    const id =
      event.target.closest('[data-mesh-piece]')?.getAttribute('data-mesh-piece') ??
      event.target
        .closest('[data-cad-zero-connect-piece]')
        ?.getAttribute('data-cad-zero-connect-piece');
    if (!id || !piece(id)) return false;
    event.preventDefault();
    event.stopPropagation();
    reset(id);
    return true;
  }
  function save() {
    if (!selected || !piece(selected)) return;
    if (unavailable) return;
    let settings: Pick<PatternMark, 'hold' | 'meshMm' | 'skipFitting'>;
    if (skip) settings = { skipFitting: true };
    else if (freeze) settings = { hold: { frozen: true } };
    else {
      if (!size.success) return;
      settings = stiff ? { hold: { stiffnessMultiplier: size.data } } : { meshMm: size.data };
    }
    const mark: PatternMark = {
      id: saved?.id ?? uuidv4(),
      pieceId: selected,
      mode: 'line',
      points: [],
      guideline: true,
      ...settings,
    };
    write(saved ? marks.map((m) => (m === saved ? mark : m)) : [...marks, mark]);
    setDraft(undefined);
  }
  function overlay(id: string) {
    const panel = piece(id);
    if (!active || !panel) return null;
    const chosen = id === selected;
    const assigned = marks.some((m) => m.pieceId === id && matches(m));
    return (
      <g data-mesh-piece={id}>
        <polygon
          points={ptsAttr(panel.contours[0].vertices.map((v) => v.pointMm))}
          fill={chosen ? 'var(--color-highlightColor)' : 'transparent'}
          fillOpacity={0.15}
          stroke={
            chosen ? 'var(--color-highlightColor)' : assigned ? 'var(--color-textColor)' : 'none'
          }
          strokeDasharray={chosen ? undefined : '4 3'}
          strokeWidth={2}
          vectorEffect='non-scaling-stroke'
          pointerEvents='fill'
          className='cursor-pointer'
        />
      </g>
    );
  }
  const controls = active ? (
    <section
      aria-label={active}
      className='pointer-events-auto grid max-w-full gap-2 border border-borderColor bg-bgColor p-2 text-micro [&_button]:min-h-7 [&_button]:normal-case!'
    >
      <div className='flex items-center gap-2'>
        <span className='mr-auto font-bold'>{active}</span>
        <Button type='button' size='xs' variant='underline' onClick={close}>
          close
        </Button>
      </div>
      {selected && piece(selected) ? (
        <>
          {skip && <span role='status'>{unavailable || (saved ? 'skipped' : 'included')}</span>}
          {(freeze || stiff) && <span>during drape</span>}
          {!freeze && !skip && (
            <label className='flex items-center gap-2'>
              {stiff ? 'factor' : 'cell mm'}
              <Input
                type='number'
                step='any'
                min={schema.minValue ?? undefined}
                max={schema.maxValue ?? undefined}
                value={value}
                className='min-h-7 w-16 px-1 text-micro'
                onChange={(event: ChangeEvent<HTMLInputElement>) =>
                  setDraft({ pieceId: selected, source: saved, value: event.target.value })
                }
              />
            </label>
          )}
          {!size.success && value ? (
            <span role='status'>
              {stiff ? 'above 1' : `${cellMm.minValue}–${cellMm.maxValue} mm`}
            </span>
          ) : null}
          <div className='flex gap-1'>
            <Button
              type='button'
              size='xs'
              variant='main'
              disabled={
                freeze || skip ? !!saved || !!unavailable : !size.success || size.data === previous
              }
              onClick={save}
            >
              {skip ? 'skip' : saved ? (freeze ? 'frozen' : 'update') : 'apply'}
            </Button>
            {saved ? (
              <Button
                type='button'
                size='xs'
                variant='secondary'
                onClick={() => {
                  write(marks.filter((m) => m !== saved));
                  reset(selected);
                }}
              >
                {skip ? 'include' : 'remove'}
              </Button>
            ) : null}
          </div>
        </>
      ) : (
        <span>pick piece</span>
      )}
    </section>
  ) : null;
  return {
    active,
    begin: (tool: PieceTool) => {
      reset();
      setActive(tool);
    },
    close,
    pick,
    overlay,
    controls,
  };
}
