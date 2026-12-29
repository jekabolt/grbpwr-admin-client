import { useMemo, useState } from 'react';
import { Input, Select } from 'ui';
import { Command } from './contour-controls';
import { coords, mm } from './contour-review';
import type { ShirtFixture } from './fixture';
import { shownPrecisionCut } from './precision-pattern-preview';
import { shirtConstructionFeatures, shirtStitchingContour } from './sewing';
import { CadTablePieceFeatureMarks } from './vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-feature-marks-v1';
import { MeasureInk } from './desk-ruler';
import type { MeasureValue } from './desk-measures';
import {
  prepareWalk,
  alignSeam,
  initialAlignment,
  checkEnd,
  type Alignment,
  type AlignmentView,
} from './desk-align';

const ink = 'var(--color-highlightColor)',
  text = 'var(--color-textColor)',
  paper = 'var(--color-bgColor)';
export function useAlignment(
  f: ShirtFixture,
  source: ShirtFixture,
  id: string | undefined,
  active: string,
  name: (id: string) => string,
  candidate?: ShirtFixture,
) {
  const [view, set] = useState<AlignmentView & { id: string }>();
  const [options, expand] = useState(false);
  const on = !!id && view?.id === id;
  const basePlan = useMemo(() => (on ? prepareWalk(f, id) : undefined), [on, f, id]);
  const plan = useMemo(
    () => (on && candidate ? prepareWalk(candidate, id) : basePlan),
    [on, candidate, id, basePlan],
  );
  function resolve(fixture: ShirtFixture, walk: typeof plan) {
    if (!walk || !view) return;
    if (walk.status === 'blocked') return { message: walk.message };
    try {
      return { aligned: alignSeam(fixture, view.id, walk, active, view) };
    } catch (e) {
      return { message: e instanceof Error ? e.message : 'Review the seam first.' };
    }
  }
  // The pivot moves in the preview, but the edit surface must stay under the pointer.
  const base = useMemo(() => resolve(f, basePlan), [f, basePlan, active, view]);
  const result = useMemo(
    () => (candidate ? resolve(candidate, plan) : base),
    [candidate, plan, active, view, base],
  );
  const aligned = result?.aligned;
  const focus = base?.aligned?.fixed.at;
  const end = aligned?.end;
  const before = useMemo(
    () => (end && id ? checkEnd(source, id, end) : undefined),
    [end, source, id],
  );
  const toggle = () => {
    expand(false);
    set(id && !on ? { id, ...initialAlignment } : undefined);
  };
  if (!view || !on || !plan) return { toggle, on };
  const { progress, stop, mirror, turn } = view;
  const point = aligned?.progress ?? progress;
  const joint = aligned?.joint;
  const turned = mirror || turn !== 0;
  const bar = (
    <div
      data-align-bar=''
      className='relative flex flex-wrap items-center gap-x-2 border-b border-borderColor bg-bgColor px-1 tabular-nums'
    >
      {plan.status === 'ready' && (
        <>
          <Select
            native
            aria-label='Align at'
            value={plan.stops.findIndex((s) => s.landmark === stop)}
            className='w-auto bg-bgColor text-small'
            onChange={(e) => {
              const stop = Number(e.currentTarget.value);
              set({
                ...view,
                stop: plan.stops[stop]!.landmark,
                progress: plan.stops[stop]!.progress,
              });
            }}
          >
            <option value={-1} disabled>
              {Math.round(point * 100)}%
            </option>
            {plan.stops.map((_, i) => (
              <option key={i} value={i}>
                {i === 0 ? 'Start' : i === plan.stops.length - 1 ? 'End' : 'Notch ' + i}
              </option>
            ))}
          </Select>
          <Input
            aria-label='Walk aligned seam'
            type='range'
            min={0}
            step='any'
            max={1}
            value={point}
            className='min-w-0 flex-1 touch-none'
            onChange={(e) => {
              const progress = e.currentTarget.valueAsNumber;
              const i = plan.stops.findIndex((s) => Math.abs(s.progress - progress) < 0.002);
              set({ ...view, progress, stop: plan.stops[i]?.landmark });
            }}
          />
          <Command
            pressed={options || turned}
            label='Alignment options'
            onClick={() => expand(!options)}
          >
            View{turned ? ' *' : ''}
          </Command>
          {options && (
            <div
              data-align-options=''
              className='absolute right-0 top-full z-10 flex flex-wrap items-center gap-1 border border-borderColor bg-bgColor px-1'
            >
              <Command pressed={mirror} onClick={() => set({ ...view, mirror: !mirror })}>
                Flip
              </Command>
              <Input
                type='range'
                className='min-w-0 flex-1 touch-none'
                aria-label='Rotate other piece'
                min={-180}
                max={180}
                step={1}
                value={turn}
                onChange={(e) => set({ ...view, turn: e.currentTarget.valueAsNumber })}
              />
              <span>{turn}°</span>
              <Command onClick={() => set({ ...view, mirror: false, turn: 0 })}>Reset view</Command>
            </div>
          )}
        </>
      )}
      {result?.message && (
        <span role='status' className='py-1 text-error'>
          {result.message}
        </span>
      )}
      {aligned && (
        <div data-joint-readout='' className='flex flex-wrap gap-x-2 py-1'>
          <span title={name(aligned.other.id)} className='text-highlightColor'>
            {name(aligned.other.id)}
            {turned ? ' · preview' : ''}
          </span>
          {end && (
            <span>
              {joint
                ? 'Angle ' +
                  (before && Math.abs(before.gapDegrees - joint.gapDegrees) > 0.05
                    ? before.gapDegrees.toFixed(1) + '° → '
                    : '') +
                  joint.gapDegrees.toFixed(1) +
                  '°'
                : 'Angle unavailable'}
            </span>
          )}
          <span>
            {aligned.residual === undefined
              ? 'Review planned ease'
              : point === 0
                ? 'Slide to walk'
                : aligned.residual < 0.005
                  ? 'On length'
                  : (aligned.longer === aligned.other.id ? 'Extra ' : name(aligned.longer) + ' +') +
                    mm(aligned.residual) +
                    ' after ease'}
          </span>
        </div>
      )}
    </div>
  );
  return { bar, toggle, on, aligned, focus };
}

export function AlignedPiece({
  aligned,
  source,
  unit,
  measure,
}: {
  aligned: Alignment;
  source: ShirtFixture;
  unit: number;
  measure?: MeasureValue;
}) {
  const { fixture: f, other, transform, paths } = aligned,
    id = other.id;
  const cut = shownPrecisionCut(f, f.pieces.find((p) => p.pieceId === id)!);
  const before = shownPrecisionCut(source, source.pieces.find((p) => p.pieceId === id)!);
  const sewing = shirtStitchingContour(f, id);
  const features = shirtConstructionFeatures(f, id);
  const rings = [
    cut,
    ...(f.tableProjection.pieces
      .find((p) => p.pieceId === id)
      ?.contours.filter((c) => c.role === 'hole')
      .map((c) => c.vertices.map((v) => v.pointMm)) ?? []),
  ];
  return (
    <>
      <g transform={transform.svg} pointerEvents='none' data-aligned-peer={id} fill='none'>
        <path
          d={rings.map((r) => 'M' + coords(r) + 'Z').join(' ')}
          fillRule='evenodd'
          fill={ink}
          fillOpacity={0.07}
          stroke={ink}
          strokeWidth={unit}
        />
        <polygon
          points={coords(before)}
          stroke={text}
          strokeOpacity={0.5}
          strokeDasharray={unit * 4}
          strokeWidth={unit}
        />
        {sewing && (
          <polygon
            points={coords(sewing)}
            stroke={ink}
            strokeWidth={unit}
            strokeDasharray={unit * 3}
          />
        )}
        {features && (
          <CadTablePieceFeatureMarks
            features={features}
            materialRings={rings}
            unit={unit}
            hiddenLayers={new Set(['pieceLabel', 'materialLabel', 'textMarks'])}
            notchDisplay={{ showAllowance: true, resolveId: () => '', onSelect: () => {} }}
          />
        )}
        {paths.map(
          (path, i) =>
            path.id === id && (
              <polyline key={i} points={coords(path.points)} stroke={ink} strokeWidth={unit * 2} />
            ),
        )}
      </g>
      <MeasureInk
        reading={
          measure && {
            mm: measure.mm,
            segments: measure.segments
              .filter((s) => s.pieceId === id)
              .map((s) => ({
                ...s,
                points: s.points.map(transform.movePoint),
                guides: s.guides?.map((g) => g.map(transform.movePoint)),
              })),
          }
        }
        id={id}
        unit={unit}
      />
    </>
  );
}
export function JointGuide({ aligned, unit }: { aligned: Alignment; unit: number }) {
  const { fixed, transform, joint } = aligned,
    p = fixed.at;
  const step = aligned.residual ?? 0;
  const direction = aligned.longer === fixed.id ? 1 : -1;
  const showStep = step > 0.01 && step / unit >= 2;
  const side = joint?.sides.find((s) => s.pieceId === fixed.id);
  return (
    <g data-joint-guide='' pointerEvents='none' fill='none' strokeWidth={unit * 1.5}>
      {side && (
        <line
          x1={p.x}
          y1={-p.y}
          x2={p.x - side.tangent.x * 42}
          y2={-p.y + side.tangent.y * 42}
          stroke={text}
          strokeDasharray={unit * 4}
        />
      )}
      {joint?.sides.map((s) => (
        <polyline
          key={s.pieceId}
          points={coords(s.before)}
          strokeWidth={unit * 2}
          transform={s === side ? undefined : transform.svg}
          stroke={s === side ? text : ink}
        />
      ))}
      {showStep && (
        <g
          data-length-step=''
          transform={
            'translate(' +
            p.x +
            ' ' +
            -p.y +
            ') rotate(' +
            (-Math.atan2(fixed.tangent.y, fixed.tangent.x) * 180) / Math.PI +
            ')'
          }
          stroke={text}
        >
          <path
            d={
              'M0 ' +
              -unit * 15 +
              'v' +
              -unit * 10 +
              'm0 ' +
              unit * 5 +
              'h' +
              direction * step +
              'm0 ' +
              -unit * 5 +
              'v' +
              unit * 10
            }
          />
        </g>
      )}
      <circle cx={p.x} cy={-p.y} r={unit * 9} stroke={paper} strokeWidth={unit * 3} />
      <circle cx={p.x} cy={-p.y} r={unit * 9} stroke={ink} />
    </g>
  );
}
