// The Meaning step's marks question, on screen (mockup meaning-marks-mockup.html, owner «ок»): the
// card beside the picture, and the picture's overlay — the print grey, holes red, inner lines blue,
// the operator's box. The numbers come from details-marks.ts.
import { useState } from 'react';
import type { BoxMm, ChainId, PieceFamily, PieceSpec } from 'lib/pattern-import/types';
import { Button, Text } from 'ui';
import { SHEET_INK, ptsAttr, vy } from '../sheet-viewport';
import { useQuizSlot } from '../ui-bits';
import {
  holesWord,
  linesWord,
  markCount,
  markSize,
  marksWords,
  type ChainLine,
  type MarkCount,
} from './details-marks';

export type MarksMode =
  | { mode: 'ask' }
  /** `whole`: the picture shows the whole piece, not the frame around its marks. */
  | { mode: 'box'; box: BoxMm | null; whole?: boolean }
  | { mode: 'kept'; count: MarkCount }
  /** `before`: the piece's marks when «Remove» was pressed; removed = before − now (after the re-run). */
  | { mode: 'removed'; before: MarkCount; edits: number; editsBefore: number };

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
function Answer({
  main,
  label,
  note,
  disabled,
  onClick,
  testid,
}: {
  main?: boolean;
  label: string;
  note: string;
  disabled?: boolean;
  onClick: () => void;
  testid: string;
}) {
  return (
    <Button
      variant={main ? 'main' : 'secondary'}
      size='lg'
      disabled={disabled}
      onClick={onClick}
      data-testid={testid}
      className='w-full !text-left'
    >
      <span className='block uppercase'>{label}</span>
      <span className='block normal-case opacity-70'>{note}</span>
    </Button>
  );
}

export function MarksAnswers({
  spec,
  code,
  next,
  mode,
  inBox,
  busy,
  canUndoRemoval,
  onMode,
  onKeep,
  onUnkeep,
  onRemove,
  onUndoRemoval,
  onNext,
}: {
  spec: PieceSpec;
  code: string;
  /** The next piece with marks, in words; null = this is the last one. */
  next: string | null;
  mode: MarksMode;
  /** The marks of the chains wholly inside the box (what «Remove» takes). */
  inBox: MarkCount;
  busy: boolean;
  canUndoRemoval: boolean;
  onMode: (m: MarksMode) => void;
  onKeep: () => void;
  onUnkeep: () => void;
  onRemove: () => void;
  onUndoRemoval: () => void;
  onNext: () => void;
}) {
  const now = markCount(spec);
  const nextBtn = (
    <Button variant='main' size='lg' className='w-full !text-left' disabled={busy} onClick={onNext}>
      {next ? `next piece — ${next}` : 'next'}
    </Button>
  );
  if (mode.mode === 'kept')
    return (
      <div className='flex flex-col gap-2' data-testid='marks-kept'>
        <Text size='micro' component='p'>
          <span className='text-success'>Kept ✓</span> {marksWords(mode.count)} stay on {code},
          marked as looked at by you.{' '}
          <Button variant='underline' size='xs' className='inline' onClick={onUnkeep}>
            undo
          </Button>
        </Text>
        {nextBtn}
      </div>
    );
  if (mode.mode === 'removed') {
    const gone = {
      holes: Math.max(0, mode.before.holes - now.holes),
      lines: Math.max(0, mode.before.lines - now.lines),
    };
    return (
      <div className='flex flex-col gap-2' data-testid='marks-removed'>
        <Text size='micro' component='p'>
          <span className='text-success'>Removed ✓</span>{' '}
          {busy ? '…' : `${marksWords(gone)} left the piece in all its sizes and the file.`}{' '}
          {canUndoRemoval && (
            <Button
              variant='underline'
              size='xs'
              className='inline'
              disabled={busy}
              onClick={onUndoRemoval}
            >
              undo
            </Button>
          )}
        </Text>
        <Text size='micro' variant='label' component='p' data-testid='marks-left'>
          Left on this piece: {busy ? '…' : marksWords(now)}.
        </Text>
        {nextBtn}
        <Button
          variant='secondary'
          size='lg'
          className='w-full !text-left'
          disabled={busy}
          onClick={() => onMode({ mode: 'box', box: null })}
        >
          box more on this piece
        </Button>
      </div>
    );
  }
  if (mode.mode === 'box') {
    const n = inBox.holes + inBox.lines;
    return (
      <div className='flex flex-col gap-2' data-testid='marks-box'>
        <Text size='micro' component='p'>
          Drag a box over what is not part of the piece. Everything inside the box leaves the file.
          You can drag again.
        </Text>
        <Text size='micro' variant='label' component='p' data-testid='marks-in-box'>
          {!mode.box || !n
            ? 'Nothing in the box yet.'
            : `In your box: ${[inBox.holes ? holesWord(inBox.holes) : '', inBox.lines ? linesWord(inBox.lines) : ''].filter(Boolean).join(' and ')}.`}
        </Text>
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
          <Button variant='underline' size='xs' onClick={() => onMode({ mode: 'ask' })}>
            back
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className='flex flex-col gap-2' data-testid='marks-ask'>
      <Text size='micro' component='p'>
        This piece goes to the file with {marksWords(now)}. Are they on the pattern?
      </Text>
      <Answer
        main
        label='Yes, cut them'
        note={`${holesWord(now.holes)} are punched and ${linesWord(now.lines)} are drawn on every size.`}
        disabled={busy}
        onClick={onKeep}
        testid='marks-yes'
      />
      <Answer
        label='No — some are a label or a note'
        note='Drag a box over what is not part of the piece.'
        disabled={busy}
        onClick={() => onMode({ mode: 'box', box: null })}
        testid='marks-no'
      />
    </div>
  );
}
