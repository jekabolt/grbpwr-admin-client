import { useMemo, useState } from 'react';
import { Select } from 'ui';
import { Command, Fields } from './contour-controls';
import { mm } from './contour-review';
import type { ShirtSeam } from './fixture';
import { easeWalk, splitEase } from './desk-ease';
import { stageDesk, type DeskState } from './contour-session';

export function EaseBar({
  state,
  name,
  seam,
  close,
  keep,
  touch,
  index,
  select,
}: {
  name: (id: string) => string;
  index: number;
  select: (index: number) => void;
  state: DeskState;
  seam: ShirtSeam;
  close: () => void;
  keep: (s: DeskState) => void;
  touch: boolean;
}) {
  const data = useMemo(() => {
    try {
      const walk = easeWalk(state.plan.candidate, seam);
      const prev = state.source.seams.find((v) => v.id === seam.id);
      let initial;
      if (prev)
        try {
          const old = easeWalk(state.source, prev);
          if (
            old.sections.length === walk.sections.length &&
            old.sections.every((s, i) => s.key === walk.sections[i]?.key)
          )
            initial = old.sections.map((v) => v.deltaMm.toFixed(3));
        } catch {
          /* No matching baseline. */
        }
      return { walk, initial };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [state, seam]);
  const parts = data.walk?.sections ?? [];
  const [values, set] = useState(() =>
    parts.map((p) =>
      p.easeMm !== undefined
        ? String(p.easeMm)
        : seam.plannedRatio !== undefined
          ? String(+(p.aMm * (seam.plannedRatio - 1)).toFixed(3))
          : '',
    ),
  );
  const [pad, pick] = useState<number>(),
    [right, flip] = useState(true);
  const [total, distribute] = useState(''),
    [error, warn] = useState('');
  const sideA = name(seam.sideA.pieceId),
    sideB = name(seam.sideB.pieceId);
  const part = parts[index],
    all = index === parts.length;
  const text = all ? total : values[index] ?? '';
  const current = part?.deltaMm ?? parts.reduce((s, v) => s + v.deltaMm, 0);
  const num = (v: string) => (v.trim() ? Number(v.replace(',', '.')) : NaN);
  const magnitude = text.replace(/^-/, '');
  const negative = text.startsWith('-');
  const value = num(text);
  function input(amount: string, extraOnA: boolean) {
    warn('');
    const v = (extraOnA ? '-' : '') + amount.replace(/^-/, '');
    if (all) distribute(v);
    else set(values.map((old, i) => (index === i ? v : old)));
  }
  function change(i: number) {
    select(i);
    pick(undefined);
    warn('');
  }
  function save() {
    try {
      const next = all ? splitEase(data.walk!, value) : values.map(num);
      if (next.some((n) => !Number.isFinite(n) || Math.abs(n) > 500))
        throw Error('Set each section or distribute a total.');
      keep(
        stageDesk(state, [
          {
            pieceId: seam.sideB.pieceId,
            ease: {
              seam: seam.id,
              sections: parts.map((p, i) => ({ section: p.key, easeMm: next[i]! })),
            },
          },
        ]),
      );
    } catch (e) {
      warn((e as Error).message);
    }
  }
  return (
    <div
      data-ease-plan=''
      className='flex max-h-[55%] min-w-0 shrink-0 flex-col gap-1 overflow-y-auto border-t border-borderColor bg-bgColor px-2 py-1 text-small'
    >
      {data.error ? (
        <span role='alert'>{data.error}</span>
      ) : (
        <>
          <div className='flex shrink-0 items-center gap-1 overflow-x-auto'>
            {parts.length > 1 && (
              <Command pressed={all} onClick={() => change(parts.length)}>
                Distribute total
              </Command>
            )}
            {parts.map((p, i) => (
              <Command key={p.key} pressed={index === i} onClick={() => change(i)}>
                {i === 0 ? 'start' : 'notch ' + i} →{' '}
                {i === parts.length - 1 ? 'end' : 'notch ' + (i + 1)}
              </Command>
            ))}
          </div>
          <div>
            {Math.abs(current) < 0.005
              ? 'Equal lengths'
              : (current > 0 ? sideB : sideA) + ' longer · ' + mm(Math.abs(current))}
            {Number.isFinite(value) &&
              (Math.abs(current - value) < 0.005
                ? ' · on target'
                : ' · off plan ' + mm(Math.abs(current - value)))}
          </div>
          <div className='flex shrink-0 items-center gap-1 overflow-x-auto'>
            <span>{all ? 'Total on' : 'Ease on'}</span>
            <Select
              native
              className='min-w-0 text-small'
              aria-label='Longer side'
              value={negative ? 'a' : 'b'}
              onChange={(e) => input(magnitude, e.target.value === 'a')}
            >
              <option value='b'>{sideB}</option>
              <option value='a'>{sideA}</option>
            </Select>
            <Fields
              floating
              items={[
                {
                  label: 'mm',
                  description: 'Planned ease',
                  value: magnitude,
                  update: (v) => input(v, v.startsWith('-') ? !negative : negative),
                },
              ]}
              pad={pad}
              onPad={pick}
              touch={touch}
              right={right}
              flip={() => flip(!right)}
            />
          </div>
          {all && <span>Distributed by stitch length</span>}
          {parts.length === 1 && <span>Kept as a length ratio when the seam changes</span>}
          {error && (
            <div role='alert' className='text-error'>
              {error}
            </div>
          )}
        </>
      )}
      <div className='flex shrink-0 flex-wrap items-center justify-between'>
        <Command onClick={close}>Cancel</Command>
        {data.walk && (
          <>
            <Command
              onClick={() => {
                set(parts.map((p) => p.deltaMm.toFixed(3)));
                change(0);
              }}
            >
              Use current
            </Command>
            {data.initial && (
              <Command
                onClick={() => {
                  set(data.initial!);
                  change(0);
                }}
              >
                Use original
              </Command>
            )}
          </>
        )}
        {data.walk && (
          <Command main label='Keep planned ease' onClick={save}>
            Keep ease
          </Command>
        )}
      </div>
    </div>
  );
}
