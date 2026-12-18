// The marks box (6f, 8 Dec: inner lines are written as marking, not asked; «remove» on a piece row
// opens this box): the card beside the picture, and the picture's overlay — the print grey, holes red, inner lines blue,
// the operator's box. The numbers come from details-marks.ts.
import { useState } from 'react';
import type { BoxMm, ChainId, PieceFamily, PieceSpec } from 'lib/pattern-import/types';
import { Button, Text } from 'ui';
import { SHEET_INK, ptsAttr, vy } from '../sheet-viewport';
import { useQuizSlot } from '../ui-bits';
import { holesWord, linesWord, markSize, type ChainLine, type MarkCount } from './details-marks';

export type MarksMode =
  | { mode: 'ask' }
  /** `whole`: the picture shows the whole piece, not the frame around its marks. */
  | { mode: 'box'; box: BoxMm | null; whole?: boolean };

/** Per piece, what the card shows — kept by the wizard: the step remounts on every re-run. */
export function useMarksModes() {
  const slot = useQuizSlot('details-marks', () => new Map<number, MarksMode>());
  // the piece whose card stays on screen through a removal's re-run (null = the quiz's own order)
  const focus = useQuizSlot('details-marks-focus', () => ({ seed: null as number | null }));
  const [, tick] = useState(0);
  return {
    focus: () => focus.seed,
    setFocus: (seed: number | null) => {
      focus.seed = seed;
      tick((n) => n + 1);
    },
    of: (seed: number): MarksMode => slot.get(seed) ?? { mode: 'ask' },
    set: (seed: number, m: MarksMode | null) => {
      if (m) slot.set(seed, m);
      else slot.delete(seed);
      tick((n) => n + 1);
    },
  };
}

export function MarksCanvas({
  spec,
  fam,
  lines,
  box,
  unit,
}: {
  spec: PieceSpec | undefined;
  fam: PieceFamily | undefined;
  lines: readonly ChainLine[];
  box: BoxMm | null;
  unit: number;
}) {
  const z = markSize(spec);
  const cand = fam?.candidates.find((c) => c.rank === z?.rank) ?? fam?.candidates[0];
  return (
    <g pointerEvents='none' data-testid='marks-canvas'>
      {/* what is printed inside the piece, grey */}
      {cand?.inside.map((id: ChainId) => {
        const l = lines[id];
        return l && l.length > 1 ? (
          <polyline
            key={`p${id}`}
            points={ptsAttr(l)}
            fill='none'
            stroke={SHEET_INK.source}
            strokeWidth={unit}
          />
        ) : null;
      })}
      {z && z.cut.length > 2 && (
        <polygon
          points={ptsAttr(z.cut)}
          fill='none'
          stroke={SHEET_INK.ink}
          strokeWidth={unit * 1.6}
        />
      )}
      {z?.internal.map((f, i) =>
        f.pts.length > 1 ? (
          <polyline
            key={`l${i}`}
            points={ptsAttr(f.closed ? [...f.pts, f.pts[0]] : f.pts)}
            fill='none'
            stroke={SHEET_INK.blue}
            strokeWidth={unit * 1.8}
          />
        ) : null,
      )}
      {z?.drills.map((d, i) => (
        <circle key={`h${i}`} cx={d.at.x} cy={vy(d.at.y)} r={unit * 3} fill={SHEET_INK.red} />
      ))}
      {box && (
        <rect
          x={box.minX}
          y={vy(box.maxY)}
          width={box.maxX - box.minX}
          height={box.maxY - box.minY}
          fill={SHEET_INK.ink}
          fillOpacity={0.06}
          stroke={SHEET_INK.ink}
          strokeWidth={unit}
          strokeDasharray={`${unit * 5} ${unit * 3}`}
        />
      )}
    </g>
  );
}

/** One answer: the label, and under it what the answer does. */
export function MarksAnswers({
  mode,
  inBox,
  busy,
  onMode,
  onRemove,
  onBack,
}: {
  mode: MarksMode;
  /** The marks of the chains wholly inside the box (what «remove» takes). */
  inBox: MarkCount;
  busy: boolean;
  onMode: (m: MarksMode) => void;
  onRemove: () => void;
  onBack: () => void;
}) {
  if (mode.mode !== 'box') return null;
  const n = inBox.holes + inBox.lines;
  return (
    <div className='flex flex-col gap-2' data-testid='marks-box'>
      <Text size='micro' component='p'>
        Drag a box over what is not part of the piece.
      </Text>
      {n > 0 && (
        <Text size='micro' variant='label' component='p' data-testid='marks-in-box'>
          {`In your box: ${[inBox.lines ? linesWord(inBox.lines) : '', inBox.holes ? holesWord(inBox.holes) : ''].filter(Boolean).join(' and ')}.`}
        </Text>
      )}
      <Button
        variant='main'
        size='lg'
        className='w-full !text-left'
        disabled={busy || !n}
        onClick={onRemove}
        data-testid='marks-remove'
      >
        {n ? `remove these ${n} from the piece` : 'remove from the piece'}
      </Button>
      <div className='flex gap-3'>
        <Button
          variant='underline'
          size='xs'
          onClick={() => onMode({ ...mode, whole: !mode.whole })}
          data-testid='marks-whole'
        >
          {mode.whole ? 'zoom to the marks' : 'whole piece'}
        </Button>
        <Button variant='underline' size='xs' onClick={onBack}>
          back
        </Button>
      </div>
    </div>
  );
}
