import { cascade } from './studio-solve';
import { useLayoutEffect, useMemo, useState } from 'react';
import { v4 as uuid } from 'uuid';
import { Select } from 'ui';
import { dist, pathOf, project } from 'lib/grade-map/geom';
import { useMediaQuery } from 'components/managers/tasks/hooks/useMediaQuery';
import type { ShirtPoint as Point } from './fixture';
import { Command, Fields } from './contour-controls';
import { coords } from './contour-review';
import { dartPaths } from './darts';
import { consequences, material, trial } from './desk-fit';
import type { DeskState, FitStep } from './contour-session';
import { section, operations, buildConstruction, type Operation } from './studio';
import type { FitProps } from './desk-fit-view';
const ink = 'var(--color-highlightColor)';
const prompt: Record<Operation, [string, string]> = {
  insert: ['Tap one end of the insert', 'Tap the opposite edge'],
  spread: ['Tap the hinge', 'Tap where to open'],
  pivot: ['Tap the pivot', 'Tap the end to rotate'],
  length: ['Tap one side of the panel', 'Tap the opposite edge across the panel'],
  taper: ['Tap the fixed end', 'Tap the wide end'],
  parallel: ['Tap where the offset starts', 'Tap the end of the edge'],
  mirror: ['Tap the start of the mirror axis', 'Tap the other end of the axis'],
  dart: ['Tap the new dart opening', ''],
};
export function StudioBoard({
  start,
  cancelFitting,
  state,
  active: id,
  skipped,
  tolerance,
  name,
  canvas,
  close,
  keep,
  message,
}: Omit<FitProps, 'initial'> & { start?: { mode: Operation; dart?: string } }) {
  const [mode, choose] = useState<Operation>(start?.mode ?? 'spread');
  const [pins, setPins] = useState<{ keys: string[]; steps: FitStep[]; state: DeskState }>({
    keys: [],
    steps: [],
    state,
  });
  const [reverse, flip] = useState(false),
    [amount, enter] = useState(
      start?.mode === 'dart' ? '100' : start?.mode === 'pivot' ? '5' : '30',
    );
  const [pad, keypad] = useState<number>(),
    [right, side] = useState(false);
  const [group, revert] = useState<{ prior: DeskState; changes: string[] }>();
  const [preview, show] = useState<DeskState>(),
    [before, compare] = useState(false),
    [error, warn] = useState('');
  const [fit, reset] = useState(0);
  const [dart, pickDart] = useState(start?.dart ?? '');
  const touch = useMediaQuery('(any-pointer: coarse)');
  const original = state.plan.candidate,
    base = pins.state.plan.candidate;
  const { ring, sewing } = material(base, id);
  const darts =
    original.authoredDarts?.filter((v) => v.dart.pieceId === id && v.dart.kind === 'edge') ?? [];
  const chosen = darts.find((v) => v.dart.id === dart) ?? darts[0];
  const spread = mode === 'spread' || mode === 'insert';
  const [cuts, setCuts] = useState(1);
  const complete = pins.keys.length === (mode === 'dart' ? 1 : spread ? cuts * 2 : 2);
  const current = preview && !before ? preview.plan.candidate : base;
  const marks = pins.keys.map((k) => ring.find((v) => v.vertexId === k)!.pointMm);
  const path =
    complete && mode !== 'dart' && !spread && mode !== 'length'
      ? section(ring, pins.keys, reverse).map((v) => v.pointMm)
      : marks;
  const impact = useMemo(
    () => (preview ? consequences(state.plan, preview.plan, id, skipped, tolerance) : undefined),
    [preview, state, id, skipped, tolerance],
  );
  const unitLabel = mode === 'pivot' ? '°' : mode === 'dart' ? '%' : 'mm';
  function clear() {
    revert(undefined);
    show(undefined);
    compare(false);
    warn('');
  }
  function restart() {
    clear();
    setCuts(1);
    setPins({ keys: [], steps: [], state });
    keypad(undefined);
  }
  useLayoutEffect(() => {
    cancelFitting.current = () => {
      if (pad !== undefined) keypad(undefined);
      else if (preview || error) clear();
      else if (pins.keys.length) restart();
      else return false;
      return true;
    };
    return () => {
      cancelFitting.current = undefined;
    };
  });
  function tap(p: Point, unit: number) {
    if (preview || pad !== undefined) return;
    try {
      if (complete) setCuts(1);
      const start = complete ? { keys: [], steps: [], state } : pins;
      const { ring, sewing } = material(start.state.plan.candidate, id);
      const pts = ring.map((v) => v.pointMm);
      const closest = ring.reduce((a, b) => (dist(p, a.pointMm) < dist(p, b.pointMm) ? a : b));
      const edge = pathOf(pts, true);
      if (!edge) return;
      const hit = project(edge, p);
      if (hit.d > 22 * unit) throw Error('Tap near the outline.');
      let key = closest.vertexId,
        next = start.state;
      const steps = [...start.steps];
      if (mode !== 'dart' && dist(p, closest.pointMm) > 12 * unit) {
        const i = ring.findIndex(
          (v, j) => edge.cum[j]! + dist(v.pointMm, pts[(j + 1) % ring.length]!) > hit.s,
        );
        if (i < 0) throw Error('Choose a contour point.');
        const a = ring[i]!,
          ratio = (hit.s - edge.cum[i]!) / dist(a.pointMm, pts[(i + 1) % ring.length]!);
        if (ratio > 0.001 && ratio < 0.999) {
          const split: FitStep = {
            pieceId: id,
            operation: { kind: 'split', start: a.vertexId, sewing, seed: uuid(), ratio },
          };
          next = trial(start.state, [split], 'Pin');
          const known = new Set(ring.map((v) => v.vertexId));
          const inserted = material(next.plan.candidate, id).ring.filter(
            (v) => !known.has(v.vertexId),
          );
          if (inserted.length !== 1) throw Error('Choose an existing point.');
          key = inserted[0]!.vertexId;
          steps.push(split);
        }
      }
      if (start.keys.includes(key)) throw Error('Choose another point.');
      clear();
      setPins({ keys: [...start.keys, key], steps, state: next });
    } catch (e) {
      warn((e as Error).message);
    }
  }
  function calculate() {
    clear();
    keypad(undefined);
    try {
      const result = buildConstruction(
        pins.state,
        id,
        pins.keys,
        mode,
        Number(amount.replace(',', '.')),
        reverse,
        chosen?.dart.id,
      );
      const command = result.past.at(-1)!;
      show(
        pins.steps.length && 'fitting' in command
          ? trial(state, [...pins.steps, ...command.steps], command.fitting)
          : result,
      );
    } catch (e) {
      warn((e as Error).message);
    }
  }
  return (
    <section
      data-fit-board='Construct'
      className='flex min-h-0 flex-1 flex-col bg-bgColor text-small'
    >
      <header className='flex shrink-0 items-center gap-1 border-b border-borderColor px-1'>
        <Command label='Back to contour' onClick={close}>
          ← Edit
        </Command>
        <Select
          native
          aria-label='Construction tool'
          className='min-w-0 flex-1 text-small'
          value={mode}
          onChange={(e) => {
            const op = e.target.value as Operation;
            restart();
            choose(op);
            flip(false);
            enter(op === 'spread' || op === 'insert' ? '30' : op === 'dart' ? '100' : '5');
          }}
        >
          {Object.entries(operations).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </Select>
        <Command onClick={restart}>Reset</Command>
        <Command label='Fit drawing' onClick={() => reset(fit + 1)}>
          ⛶
        </Command>
      </header>
      <div className='flex shrink-0 items-center gap-1 overflow-x-auto border-b border-borderColor px-2'>
        <div className='mr-auto flex min-w-0 flex-col sm:flex-row sm:gap-3'>
          <span className='truncate'>
            {name(id)} · {sewing ? 'Stitch line' : 'Cut line'}
          </span>
          {spread && cuts > 1 && (
            <span className='truncate tabular-nums'>
              <span className='sm:hidden'>
                {cuts} × {amount || '…'} mm
              </span>
              <span className='hidden sm:inline'>
                {cuts} openings · {amount || '…'} mm each
              </span>
            </span>
          )}
        </div>
        {spread && complete && !preview && cuts < 3 && (
          <Command
            label='Add slash'
            onClick={() => {
              clear();
              setCuts(cuts + 1);
            }}
          >
            + Slash
          </Command>
        )}
        {mode === 'dart' && darts.length > 1 && (
          <Select
            native
            aria-label='Source dart'
            value={chosen?.dart.id}
            onChange={(e) => {
              clear();
              pickDart(e.target.value);
            }}
          >
            {darts.map((d, i) => (
              <option key={d.dart.id} value={d.dart.id}>
                Dart {i + 1}
              </option>
            ))}
          </Select>
        )}
        <Command
          pressed={reverse}
          onClick={() => {
            clear();
            flip(!reverse);
          }}
        >
          Other side
        </Command>
        {preview && !before && (group || impact?.seams.some((s) => s.warning)) && (
          <Command
            label={group ? 'Undo linked fixes' : 'Preview linked fixes'}
            onClick={() => {
              warn('');
              if (group) {
                show(group.prior);
                revert(undefined);
                return;
              }
              try {
                const result = cascade(state, preview, id, skipped, tolerance);
                revert({ prior: preview, changes: result.changes });
                show(result.next);
              } catch (e) {
                warn((e as Error).message);
              }
            }}
          >
            <span className='sm:hidden'>{group ? 'Undo fixes' : 'Try fixes'}</span>
            <span className='hidden sm:inline'>
              {group ? 'Undo linked fixes' : 'Preview linked fixes'}
            </span>
          </Command>
        )}
        {preview && (
          <Command pressed={before} onClick={() => compare(!before)}>
            Before
          </Command>
        )}
      </div>
      <div className='relative flex min-h-0 flex-1'>
        {canvas({
          id,
          source: original,
          fixture: current,
          active: true,
          fit,
          activate: () => {},
          interrupt: () => {},
          pick: tap,
          handles: (unit) => (
            <g pointerEvents='none' fill={ink}>
              {!preview &&
                ring
                  .filter((_, i) => ring.length < 160 || i % Math.ceil(ring.length / 160) === 0)
                  .map((v) => (
                    <circle key={v.vertexId} cx={v.pointMm.x} cy={-v.pointMm.y} r={2 * unit} />
                  ))}
              {mode === 'dart' &&
                current.authoredDarts
                  ?.filter((d) => d.dart.pieceId === id)
                  .map((d) => (
                    <polyline
                      key={d.dart.id}
                      points={coords(dartPaths(d))}
                      stroke={d.dart.id === chosen?.dart.id ? ink : 'currentColor'}
                      strokeWidth={2 * unit}
                      fill='none'
                    />
                  ))}
              {spread &&
                Array.from({ length: Math.floor(marks.length / 2) }, (_, i) => (
                  <polyline
                    key={i}
                    data-construction-line=''
                    points={coords(marks.slice(2 * i, 2 * i + 2))}
                    stroke={ink}
                    strokeDasharray={unit * 5}
                    strokeWidth={unit * 2}
                    fill='none'
                  />
                ))}
              {!spread && path.length > 1 && (
                <polyline
                  data-construction-line=''
                  points={coords(path)}
                  stroke={ink}
                  strokeDasharray={unit * 5}
                  strokeWidth={unit * 2}
                  fill='none'
                />
              )}
              {marks.map((p, i) => (
                <circle
                  key={i}
                  data-construction-pin={i}
                  cx={p.x}
                  cy={-p.y}
                  r={unit * 5}
                  stroke='var(--color-bgColor)'
                  strokeWidth={unit}
                />
              ))}
            </g>
          ),
        })}
      </div>
      {error || message ? (
        <div role='alert' className='max-h-20 overflow-y-auto p-2 text-error'>
          {error || message}
        </div>
      ) : (
        <div
          role='status'
          className='flex gap-3 overflow-x-auto whitespace-nowrap border-t border-borderColor p-2'
        >
          {mode === 'dart' && !chosen
            ? 'Choose a panel with an edge dart'
            : preview
              ? 'Preview · ' + operations[mode]
              : complete
                ? 'Check the blue line · enter the change'
                : prompt[mode][pins.keys.length % 2]}
          {group && <span>{group.changes.join(' · ')}</span>}
          {impact &&
            [...impact.seams.map((s) => s.label), ...impact.checks, ...impact.measures].map(
              (s, i) => <span key={i}>{s}</span>,
            )}
        </div>
      )}
      <footer className='flex shrink-0 items-center gap-1 border-t border-borderColor px-1'>
        <Command onClick={preview ? clear : close}>Cancel</Command>
        {mode !== 'mirror' && (
          <div className='min-w-0 flex-1'>
            <Fields
              touch={touch}
              items={[
                {
                  label: unitLabel,
                  unit: unitLabel,
                  description: operations[mode],
                  value: amount,
                  update: (t) => {
                    clear();
                    enter(t);
                  },
                },
              ]}
              pad={pad}
              onPad={keypad}
              right={right}
              flip={() => side(!right)}
            />
          </div>
        )}
        <div className='ml-auto'>
          {preview ? (
            <Command
              label='Keep construction'
              main
              disabled={before}
              onClick={() => keep(preview, id)}
            >
              Keep
            </Command>
          ) : (
            <Command main disabled={!complete || (mode === 'dart' && !chosen)} onClick={calculate}>
              Preview
            </Command>
          )}
        </div>
      </footer>
    </section>
  );
}
