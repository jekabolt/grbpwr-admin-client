// The pieces step's flat view before the first click (owner's plan, 15 Dec, B3): every piece of the
// size on screen as a calm flat shape with its name, its marks where the run already knows them, and
// the gap of an open one left visible. Display only: nothing here takes the pointer.
//
// The marks are drawn the way the check step draws them (nesting/piece-sheet.tsx): the grainline
// with the same arrow (GrainArrow over grainDisplaySegment), notches, drills and internal lines thin
// and grey. They come from the meaning stage (PieceSpec.sizes): the real run, or the quiet run the
// session makes over the pieces on screen (useImportSession flatSemantics); until that lands, from
// the features a DXF source carries on the candidate. A piece the meaning stage blocks (a size
// still open) has no marks there: its outline and its gap are what the step shows.
import type {
  DrillFeature,
  Feature,
  GrainFeature,
  InternalFeature,
  NameDecision,
  NotchFeature,
  PieceCandidate,
  PtMm,
  Seed,
  SemanticsOutput,
} from 'lib/pattern-import/types';
import { grainDisplaySegment } from 'lib/nesting/geom/grain-display';
import { GrainArrow } from '../../grain-arrow';
import { SHEET_INK, ptsAttr, vy } from '../sheet-viewport';

/** The check step's ink for a piece's inner drawing (piece-sheet.tsx). */
const MARK_INK = SHEET_INK.mut;
/** A printed label longer than this is a label block, not a name: the number is shown instead. */
const NAME_MAX = 28;

export type FlatMarks = {
  grain: GrainFeature | null;
  notches: NotchFeature[];
  drills: DrillFeature[];
  internal: InternalFeature[];
};

const NO_MARKS: FlatMarks = { grain: null, notches: [], drills: [], internal: [] };

/**
 * A piece's name on the sheet, the same one the side panel shows: the name the operator bound on
 * the names step, else the label read off the sheet (the panel's title), else the meaning stage's
 * guess, else «Piece N» by its number on the sheet. The meaning stage's name comes after the read
 * label because it is a guess from nearby text (Opal: «BACK ARMHOLE» over the printed «C - BACK
 * BODICE»), and the canvas must not name a piece differently from the panel beside it.
 */
export function flatName(
  seed: number,
  mark: number | undefined,
  ctx: {
    semantics: SemanticsOutput | null;
    names: readonly NameDecision[];
    seeds: readonly Seed[];
  },
): string {
  const bound = ctx.names.find((n) => n.seed === seed)?.suggestion?.displayName;
  if (bound) return bound;
  const read = ctx.seeds.find((s) => s.id === seed)?.text?.text.trim();
  if (read && read.length <= NAME_MAX) return read;
  const guess = ctx.semantics?.pieces.find((p) => p.seed === seed)?.displayName;
  if (guess) return guess;
  return `Piece ${mark ?? seed}`;
}

/** The marks of one piece in one size, from the meaning stage or the candidate's own features. */
export function flatMarks(
  seed: number,
  c: PieceCandidate,
  semantics: SemanticsOutput | null,
): FlatMarks {
  const spec = semantics?.pieces.find((p) => p.seed === seed)?.sizes.find((z) => z.rank === c.rank);
  if (spec)
    return {
      grain: spec.grain,
      notches: spec.notches,
      drills: spec.drills,
      internal: spec.internal,
    };
  const fs: readonly Feature[] = c.features ?? [];
  if (!fs.length) return NO_MARKS;
  const grains = fs.filter((f): f is GrainFeature => f.kind === 'grain');
  return {
    // one grainline or none: two candidates mean the grain is not known (piece-sheet.tsx)
    grain: grains.length === 1 ? grains[0] : null,
    notches: fs.filter((f): f is NotchFeature => f.kind === 'notch'),
    drills: fs.filter((f): f is DrillFeature => f.kind === 'drill'),
    internal: fs.filter((f): f is InternalFeature => f.kind === 'internal'),
  };
}

/** The piece's marks over its flat shape; `unit` = sheet mm per screen pixel. */
export function FlatMarksLayer({
  marks,
  outer,
  unit,
}: {
  marks: FlatMarks;
  outer: readonly PtMm[];
  unit: number;
}) {
  const grain = marks.grain
    ? grainDisplaySegment([outer], { a: marks.grain.a, b: marks.grain.b })
    : null;
  return (
    <g pointerEvents='none' data-testid='flat-marks'>
      <g fill='none' stroke={MARK_INK} strokeWidth={unit * 0.75}>
        {marks.internal.map((f, i) =>
          f.closed ? (
            <polygon key={`i${i}`} points={ptsAttr(f.pts)} />
          ) : (
            <polyline key={`i${i}`} points={ptsAttr(f.pts)} />
          ),
        )}
        {marks.notches.map((f, i) => (
          <line
            key={`n${i}`}
            x1={f.seg[0].x}
            y1={vy(f.seg[0].y)}
            x2={f.seg[1].x}
            y2={vy(f.seg[1].y)}
            strokeWidth={unit * 1.2}
          />
        ))}
        {marks.drills.map((f, i) => (
          <circle key={`d${i}`} cx={f.at.x} cy={vy(f.at.y)} r={unit * 2.5} />
        ))}
      </g>
      {grain && (
        <GrainArrow
          segment={{ a: { x: grain.a.x, y: vy(grain.a.y) }, b: { x: grain.b.x, y: vy(grain.b.y) } }}
          pxPerUnit={1 / unit}
        />
      )}
    </g>
  );
}

/** Where an open piece lets the outside in: a red ring, the step's mark for a gap. */
export function FlatGap({ at, unit }: { at: PtMm; unit: number }) {
  return (
    <circle
      cx={at.x}
      cy={vy(at.y)}
      r={unit * 7}
      fill='none'
      stroke={SHEET_INK.red}
      strokeWidth={unit * 1.6}
      pointerEvents='none'
      data-testid='flat-gap'
    >
      <title>this size waits for you here</title>
    </circle>
  );
}
