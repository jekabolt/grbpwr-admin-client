// Check by size (b9, 7 Dec — check-built-outlines-mockup.html): the whole piece in the middle — every
// line of the sheet grey, the selected size's cut coloured by where each stretch came from — and the
// right panel's list of those stretches. Display only.
import { useMemo } from 'react';
import type { PtMm } from 'lib/pattern-import/types';
import { Button, Text } from 'ui';
import { cn } from 'lib/utility';
import { SHEET_INK } from '../sheet-viewport';
import { fmt, type Stretch, type StretchKind } from './check-piece-model';

/** The stroke of each kind (DESIGN.md has no colour for the operator's hand: dotted ink). */
export const KIND_STROKE: Record<StretchKind, { color: string; dash?: string }> = {
  print: { color: SHEET_INK.ink },
  size: { color: SHEET_INK.blue },
  hand: { color: SHEET_INK.ink, dash: '1 3' },
  drawn: { color: SHEET_INK.red, dash: '6 4' },
};
export const KIND_WORD: Record<StretchKind, string> = {
  print: 'on the print of this size',
  size: 'shape of a neighbour size',
  hand: 'drawn by you',
  drawn: 'as drawn — not checked',
};

type Box = { x0: number; y0: number; x1: number; y1: number };
const boxOf = (pts: readonly PtMm[]): Box => {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const p of pts) {
    b.x0 = Math.min(b.x0, p.x);
    b.x1 = Math.max(b.x1, p.x);
    b.y0 = Math.min(b.y0, p.y);
    b.y1 = Math.max(b.y1, p.y);
  }
  return b;
};
const pad = (b: Box, k: number, min: number): Box => {
  const m = Math.max((b.x1 - b.x0) * k, (b.y1 - b.y0) * k, min);
  return { x0: b.x0 - m, y0: b.y0 - m, x1: b.x1 + m, y1: b.y1 + m };
};
const d = (pts: readonly PtMm[]) =>
  pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(2)} ${(-p.y).toFixed(2)}`).join('');

/** Per chain preview its box, once per array. */
const boxes = new WeakMap<Float32Array[], Box[]>();
function chainBoxes(pv: Float32Array[]): Box[] {
  let got = boxes.get(pv);
  if (!got) {
    got = pv.map((a) => {
      const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      for (let i = 0; i + 1 < a.length; i += 2) {
        b.x0 = Math.min(b.x0, a[i]);
        b.x1 = Math.max(b.x1, a[i]);
        b.y0 = Math.min(b.y0, a[i + 1]);
        b.y1 = Math.max(b.y1, a[i + 1]);
      }
      return b;
    });
    boxes.set(pv, got);
  }
  return got;
}

/**
 * The whole piece: grey sheet lines round every size of it, the selected size's stretches on top.
 * `pick` frames one stretch (the others dimmed).
 */
export function WholePiece({
  previews,
  rings,
  stretches,
  pick,
}: {
  previews: Float32Array[] | undefined;
  /** Every size's written ring of the piece: the frame. */
  rings: readonly (readonly PtMm[])[];
  stretches: readonly Stretch[];
  pick: number;
}) {
  const frame = useMemo(() => pad(boxOf(rings.flat()), 0.04, 5), [rings]);
  const grey = useMemo(() => {
    if (!previews) return '';
    const bx = chainBoxes(previews);
    let out = '';
    previews.forEach((a, i) => {
      const b = bx[i];
      if (b.x1 < frame.x0 || b.x0 > frame.x1 || b.y1 < frame.y0 || b.y0 > frame.y1) return;
      for (let k = 0; k + 1 < a.length; k += 2)
        out += `${k ? 'L' : 'M'}${a[k].toFixed(1)} ${(-a[k + 1]).toFixed(1)}`;
    });
    return out;
  }, [previews, frame]);
  const view = pick >= 0 && stretches[pick] ? pad(boxOf(stretches[pick].pts), 0.25, 25) : frame;
  return (
    <svg
      viewBox={`${view.x0} ${-view.y1} ${view.x1 - view.x0} ${view.y1 - view.y0}`}
      className='h-full max-h-[70vh] min-h-64 w-full bg-bgColor'
      data-testid='check-whole-piece'
    >
      <path
        d={grey}
        fill='none'
        stroke={SHEET_INK.source}
        strokeWidth={1}
        vectorEffect='non-scaling-stroke'
      />
      {stretches.map((s, i) => {
        const k = KIND_STROKE[s.kind];
        return (
          <path
            key={i}
            d={d(s.pts)}
            fill='none'
            stroke={k.color}
            strokeDasharray={k.dash}
            strokeOpacity={pick >= 0 && pick !== i ? 0.25 : 1}
            strokeWidth={pick === i ? 4 : 2.2}
            strokeLinejoin='round'
            vectorEffect='non-scaling-stroke'
            data-stretch={s.kind}
          />
        );
      })}
    </svg>
  );
}

/** The legend under the picture. */
export function KindLegend() {
  return (
    <span className='flex flex-wrap gap-x-4 gap-y-1'>
      {(Object.keys(KIND_STROKE) as StretchKind[]).map((k) => (
        <Text key={k} size='micro' variant='label' component='span' className='flex items-center'>
          <Swatch kind={k} />
          {KIND_WORD[k]}
        </Text>
      ))}
      <Text size='micro' variant='label' component='span' className='flex items-center'>
        <svg width={22} height={6} aria-hidden className='mr-1.5'>
          <line x1={0} y1={3} x2={22} y2={3} stroke={SHEET_INK.source} strokeWidth={1} />
        </svg>
        every line printed on the sheet
      </Text>
    </span>
  );
}

function Swatch({ kind }: { kind: StretchKind }) {
  const k = KIND_STROKE[kind];
  return (
    <svg width={22} height={6} aria-hidden className='mr-1.5 shrink-0'>
      <line
        x1={0}
        y1={3}
        x2={22}
        y2={3}
        stroke={k.color}
        strokeWidth={3}
        strokeDasharray={k.dash}
      />
    </svg>
  );
}

/** The right panel's list: one row per stretch, a click frames it. */
export function StretchList({
  stretches,
  size,
  pick,
  onPick,
}: {
  stretches: readonly Stretch[];
  size: string;
  pick: number;
  onPick: (i: number) => void;
}) {
  return (
    <span className='flex flex-col' data-testid='check-stretches'>
      {stretches.map((s, i) => (
        <Button
          key={i}
          variant='simpleReverse'
          className={cn(
            'flex h-auto w-full items-center gap-2 whitespace-normal border-b border-hairline px-0 py-2 text-left',
            pick === i && 'bg-pageBg',
          )}
          onClick={() => onPick(pick === i ? -1 : i)}
          data-testid='check-stretch'
        >
          <Swatch kind={s.kind} />
          <span className='flex flex-1 flex-col'>
            <Text size='micro' component='span'>
              {s.kind === 'print' ? `on the print of size ${size}` : KIND_WORD[s.kind]}
            </Text>
            {s.note && (
              <Text size='micro' variant='label' component='span'>
                {s.note}
              </Text>
            )}
          </span>
          <Text size='micro' component='span'>
            {fmt(s.mm)}
          </Text>
        </Button>
      ))}
    </span>
  );
}
