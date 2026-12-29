import { useMemo } from 'react';
import { Button, Input } from 'ui';
import type { ShirtFixture } from './fixture';
import type { Change } from './contour-fit';
import { seamWithinTolerance, type Tolerance } from './contour-seams';
import { sewingDifferenceOutsideTolerance } from './seam-length-check';
import {
  planSeamWalk,
  seamWalkContact,
  seamWalkPosition,
  seamWalkSliderPosition,
  type SeamWalkPlan,
} from './seam-walk';

export const exactMm = (n: number) => Math.abs(n).toFixed(2) + ' mm';
const stopName = (i: number, n: number) =>
  i === 0 ? 'Start' : i === n ? 'End' : n === 2 ? 'Notch' : 'Notch ' + i;
export function walkContacts(plan: SeamWalkPlan, progress: number) {
  const { section, fraction } = at(plan, progress);
  return sides.map((side) => seamWalkContact(section[side], fraction));
}
const sides = ['a', 'b'] as const;

export function useTableWalk(fixture: ShirtFixture, change: Change, ratio: number | undefined) {
  const row = change.row;
  const result = useMemo(() => {
    if (!row || row.passes)
      return {
        status: 'blocked' as const,
        message: row
          ? 'Review separate sewing passes in Check lengths.'
          : 'Verify the stitch line in Check lengths.',
      };
    const plan = planSeamWalk(fixture, row.seam);
    if (
      plan.status === 'ready' &&
      (!plan.sections.length || plan.staleEase || row.notches?.message)
    )
      return {
        status: 'blocked' as const,
        message: row.notches?.message ?? 'Check notch pairs and ease targets in Walk.',
      };
    return plan;
  }, [fixture, row]);
  const plan = result.status === 'ready' ? result : undefined;
  const initial = change.check.index;
  const progress =
    ratio ??
    (plan && initial !== undefined && plan.stops[initial + 1]
      ? change.check.kind === 'notch'
        ? plan.stops[initial + 1]!.progress
        : (plan.stops[initial]!.progress + plan.stops[initial + 1]!.progress) / 2
      : plan?.stops[1]?.notch
        ? plan.stops[1].progress
        : 0.5);
  return { plan, progress, blocked: result.status === 'blocked' ? result.message : undefined };
}
function at(plan: SeamWalkPlan, progress: number) {
  return seamWalkPosition(plan, seamWalkSliderPosition(plan, progress));
}
function distance(plan: SeamWalkPlan, side: 'a' | 'b', progress: number) {
  const { section, index, fraction } = at(plan, progress);
  const key = side === 'a' ? 'aMm' : 'bMm';
  return (
    plan.sections.slice(0, index).reduce((sum, s) => sum + s[key], 0) + fraction * section[key]
  );
}
export type WalkState = ReturnType<typeof useTableWalk> & {
  step: (p: number) => void;
  accent: number;
};
export function WalkOverlay({
  plan,
  progress,
  side,
  id,
  unit,
  color,
}: {
  plan: SeamWalkPlan;
  progress: number;
  side: number;
  id: string;
  unit: number;
  color: string;
}) {
  const { section, fraction } = at(plan, progress);
  const key = sides[side]!;
  const here = seamWalkContact(section[key], fraction);
  const last = plan.sections.length;
  const stops = plan.stops.map((stop, i) => {
    const right = i < last;
    const contact = seamWalkContact(plan.sections[right ? i : i - 1]![key], right ? 0 : 1);
    return contact?.run.pieceId === id ? contact.at : undefined;
  });
  // Lay out labels in screen pixels. Leave space for neighbouring stops and
  // keep both sides of the selected notch legible even at fit-to-piece scale.
  const boxes: { x: number; y: number; half: number }[] = [];
  const labels = stops.map((p, i) => {
    if (!p) return;
    const half = 5 + stopName(i, last).length * 4;
    const sign = side === 0 ? -1 : 1;
    const offset = i === 0 ? 10 : -10;
    for (const [dx, dy] of [
      [sign * (half + 13), offset],
      [sign * (half + 13), -offset],
      [-sign * (half + 13), offset],
      [-sign * (half + 13), -offset],
      [0, 21],
      [0, -21],
    ]) {
      const x = p.x / unit + dx,
        y = -p.y / unit + dy;
      if (boxes.some((b) => Math.abs(x - b.x) < half + b.half + 2 && Math.abs(y - b.y) < 22))
        continue;
      if (
        stops.some(
          (q) => q && Math.abs(q.x / unit - x) < half + 9 && Math.abs(-q.y / unit - y) < 19,
        )
      )
        continue;
      boxes.push({ x, y, half });
      return 'translate(' + dx + ' ' + dy + ')';
    }
  });
  return (
    <g pointerEvents='none'>
      {section[key].map(
        (run, i) =>
          run.pieceId === id && (
            <polyline
              key={i}
              points={run.stations.map(({ pointMm: p }) => p.x + ',' + -p.y).join(' ')}
              stroke={color}
              fill='none'
              strokeOpacity={0.1}
              strokeWidth={7}
              vectorEffect='non-scaling-stroke'
            />
          ),
      )}
      {stops.map((p, i) => {
        if (!p) return null;
        const label = stopName(i, last);
        return (
          <g
            key={i}
            transform={'translate(' + p.x + ' ' + -p.y + ') scale(' + unit + ')'}
            data-pair-mark={i > 0 && i < last ? '' : undefined}
          >
            <circle
              r={3}
              fill={i > 0 && i < last ? color : 'var(--color-bgColor)'}
              stroke={color}
              strokeWidth={1.15}
            />
            {labels[i] && (
              <g transform={labels[i]}>
                <rect
                  x={-5 - label.length * 4}
                  width={10 + label.length * 8}
                  y={-10}
                  height={20}
                  fill='var(--color-bgColor)'
                  stroke='none'
                />
                <text y={4} fontSize={12} textAnchor='middle' fill={color}>
                  {label}
                </text>
              </g>
            )}
          </g>
        );
      })}
      {here?.run.pieceId === id && (
        <g
          data-walk-contact={side}
          transform={'translate(' + here.at.x + ' ' + -here.at.y + ') scale(' + unit + ')'}
        >
          <circle r={6} stroke={color} fill='var(--color-bgColor)' strokeWidth={1.35} />
          <circle r={2.25} fill={color} />
        </g>
      )}
    </g>
  );
}

type Comparison = { change: Change; tolerance: Tolerance; names: string[] };
function Balance({ change, tolerance, names }: Comparison) {
  const { row, check } = change;
  const gap = row?.differenceMm ?? 0;
  const ease = row ? row.expectedB - row.a : 0;
  const issue = check.kind === 'pair' || !!row?.notches?.message;
  const ok = seamWithinTolerance({ row, check }, tolerance);
  const named = names[gap > 0 ? 1 : 0];
  function summary() {
    if (issue) return 'Check seam pairing';
    if (check.kind === 'notch')
      return 'Notch ' + (check.index! + 1) + ' moved ' + exactMm(check.delta);
    if (check.kind === 'section') {
      const parts = row && !row.passes && (row.notches?.sections ?? row.referenceSections);
      const part = parts && parts[check.index!];
      if (part && parts)
        return (
          stopName(check.index!, parts.length) +
          ' → ' +
          stopName(check.index! + 1, parts.length) +
          ' · ' +
          names[part.differenceMm > 0 ? 1 : 0] +
          ' ' +
          exactMm(part.differenceMm) +
          ' over target'
        );
      return 'Section ' + (check.index! + 1) + ' changed by ' + exactMm(check.delta);
    }
    if (Math.abs(gap) < 0.005)
      return Math.abs(ease) > 0.005 ? 'Planned ease met' : 'Stitch lengths match';
    if (Math.abs(ease) > 0.005)
      return names[1] + ' ' + exactMm(gap) + (gap > 0 ? ' over target' : ' short of target');
    return named + ' longer by ' + exactMm(gap);
  }
  return (
    <div className='pair-balance' role='status'>
      <div>{summary()}</div>
      {!issue && (
        <div>
          <span className={ok ? 'text-success' : 'text-error'}>
            {ok ? 'Within tolerance' : 'Outside tolerance'}
          </span>{' '}
          · ±{tolerance.limit} {tolerance.unit}
        </div>
      )}
      {row && (
        <div className='text-labelColor'>
          Planned ease · {Math.abs(ease) > 0.005 ? names[ease > 0 ? 1 : 0] + ' ' : ''}
          {exactMm(ease)}
        </div>
      )}
    </div>
  );
}
export function WalkBar({
  plan,
  progress,
  blocked,
  step,
  accent,
  onPair,
  ...comparison
}: WalkState & Comparison & { onPair?: () => void }) {
  const { tolerance, names } = comparison;
  if (!plan)
    return (
      <div className='pair-blocked'>
        <Balance {...comparison} />
        <span role='status'>{blocked}</span>
      </div>
    );
  const last = plan.sections.length;
  const pos = seamWalkSliderPosition(plan, progress);
  const closest = Math.max(1, Math.min(last - 1, Math.round(pos)));
  const a = distance(plan, 'a', progress),
    b = distance(plan, 'b', progress);
  const value = exactMm(a) + (Math.abs(a - b) > 0.005 ? ' / ' + exactMm(b) : '');
  // Use one physical thumb for both sides. A stop always resolves to a matched pair.
  const split = last > 1;
  const narrow =
    last > 2 ||
    plan.stops.some((stop, i) => i > 0 && stop.progress - plan.stops[i - 1]!.progress < 0.29);
  const stops = narrow && split ? [0, closest, last] : plan.stops.map((_, i) => i);
  const sections = split
    ? plan.sections.map((s, i) => {
        const start = plan.stops[i]!.progress,
          end = plan.stops[i + 1]!.progress;
        const out = sewingDifferenceOutsideTolerance(
          {
            differenceMm: s.residualMm,
            differencePercent: (100 * s.residualMm) / (s.bMm - s.residualMm),
          },
          tolerance.unit,
          tolerance.limit,
        );
        const range = stopName(i, last) + ' → ' + stopName(i + 1, last);
        const amount =
          Math.abs(s.residualMm) < 0.005
            ? 'Match'
            : (s.residualMm > 0 ? names[1] : names[0]) + ' +' + exactMm(s.residualMm);
        return (
          <Button
            key={i}
            variant='surface'
            aria-label={range + ' · ' + amount}
            aria-pressed={at(plan, progress).index === i}
            title={range}
            style={{ '--start': start * 100 + '%', '--span': (end - start) * 100 + '%' }}
            onClick={() => step((start + end) / 2)}
          >
            <span className='pair-interval'>{range}</span>
            <span className={out ? 'text-error' : ''}>{amount}</span>
          </Button>
        );
      })
    : null;
  return (
    <div data-pair-walk='' className='pair-walk'>
      <Balance {...comparison} />
      <div className='pair-track'>
        <div className='pair-ruler'>
          <svg
            aria-hidden='true'
            className='pointer-events-none absolute inset-0 h-full w-full'
            viewBox='0 0 1000 32'
            preserveAspectRatio='none'
          >
            {[0, 1].map((i) => {
              const side = i ? 'b' : 'a';
              const total = distance(plan, side, 1);
              const longest = Math.max(0.001, distance(plan, 'a', 1), distance(plan, 'b', 1));
              const toX = (p: number) => (1000 * distance(plan, side, p)) / longest;
              const y = i ? 21 : 11;
              return (
                <g
                  key={i}
                  stroke={i === accent ? 'var(--color-highlightColor)' : 'var(--color-textColor)'}
                >
                  <line
                    x1={0}
                    x2={(1000 * total) / longest}
                    y1={y}
                    y2={y}
                    strokeOpacity={0.28}
                    vectorEffect='non-scaling-stroke'
                  />
                  <line
                    x1={0}
                    x2={toX(progress)}
                    y1={y}
                    y2={y}
                    strokeWidth={2}
                    vectorEffect='non-scaling-stroke'
                  />
                  {plan.stops.map((stop, j) => (
                    <line
                      key={j}
                      x1={toX(stop.progress)}
                      x2={toX(stop.progress)}
                      y1={y - 4}
                      y2={y + 4}
                      vectorEffect='non-scaling-stroke'
                    />
                  ))}
                </g>
              );
            })}
          </svg>
          <Input
            type='range'
            min={0}
            max={1}
            step='any'
            value={progress}
            aria-label='Walk seam'
            aria-valuetext={value}
            onChange={(e) => step(e.currentTarget.valueAsNumber)}
          />
        </div>
        <div className='pair-waypoints'>
          {stops.map((i) => {
            const label = stopName(i, last);
            const title = i === 0 ? 'start' : i === last ? 'end' : 'notch';
            const at = plan.stops[i]!.progress;
            return (
              <Button
                key={i}
                variant='surface'
                className='text-control'
                aria-label={label}
                title={title}
                aria-pressed={Math.abs(pos - i) < 0.001}
                style={{
                  left:
                    i === 0
                      ? '0%'
                      : i === last
                        ? '100%'
                        : 'clamp(48px,' + at * 100 + '%,100% - 48px)',
                }}
                onClick={() => step(at)}
              >
                {label}
              </Button>
            );
          })}
          {sections && (
            <div className={'pair-intervals' + (narrow ? ' pair-narrow' : '')}>{sections}</div>
          )}
        </div>
      </div>
      <div className='pair-travel'>
        {onPair ? (
          <Button
            type='button'
            variant='surface'
            size='xs'
            className='text-highlightColor underline'
            aria-label='Notch both here'
            onClick={onPair}
          >
            notch both
          </Button>
        ) : (
          <div className='text-labelColor'>From start</div>
        )}
        <output aria-label='Distance from start'>
          {Math.abs(a - b) > 0.005 ? (
            <>
              {[a, b].map((n, i) => (
                <span className={accent === i ? 'text-highlightColor' : ''} key={i}>
                  <span className='pair-travel-name'>{names[i]} </span>
                  {exactMm(n)}
                </span>
              ))}
            </>
          ) : (
            exactMm(a)
          )}
        </output>
      </div>
    </div>
  );
}
