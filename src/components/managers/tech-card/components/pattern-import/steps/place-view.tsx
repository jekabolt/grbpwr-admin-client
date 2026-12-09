import { writtenTarget, type PieceTarget } from '../piece-focus';
// 5a (b9, owner OK 6 Dec 2026): ONE place-edit window for the check and the pieces steps. It is the
// outline editor (corner-review) opened at a place — a gate place on Check, a doubtful spot on
// Pieces — and it returns where the operator came from. Right column, top to bottom: the question,
// where on the piece, why it is shown (the measurement only), what happens if you do nothing, the
// tools, «keep it», prev / next, back. Under the picture the legend: black = goes into the file,
// green = what the PDF prints for this size (the raw `printedInk`), grey = the other sizes.
// Also here: the 12 mm picture of one place (the check step's grid) and where a gate place (the
// written frame) lies on the sheet.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Text } from 'ui';
import type {
  DraftScope,
  GateCheckId,
  GatePlace,
  PieceCandidate,
  PieceEdit,
  PtMm,
} from 'lib/pattern-import/types';
import { apply, invert } from 'lib/pattern-import/adapters/raster/affine';
import { placeOutline } from 'lib/pattern-import/pieces/ink-contour/corner';
import { shownBase } from 'lib/pattern-import/pieces/accept-outline';
import { segNearest } from 'lib/pattern-import/pieces/geom';
import type { ImportSessionApi } from '../use-import-session';
import { Panel } from '../ui-bits';
import { SHEET_INK } from '../sheet-viewport';
import { outlineSizeLayers } from './outline-canvas';
import { CornerReview, placeWidthMm } from './corner-review';
import { placeSentence } from './outline-reasons';
import { answersOnPiece } from './grade-reask';
import { SAVE_WORDS, useSaving } from './use-saving';

type Session = ImportSessionApi['session'];

/** One place the window shows: on the sheet, with the words the operator reads. */
export type PlaceView = {
  key: string;
  seed: number;
  rank: number;
  /** Sheet frame, mm. */
  at: PtMm;
  piece: string;
  size: string;
  /** «why it is shown»: the headline and the measurement — no claim from the check. */
  why: [string, string];
  /** b9 remark (a): a size that carries an operator's decision says so; nothing is silenced. */
  decided?: string;
  /** A place off the printed half (a piece written unfolded) or off the outline. */
  note?: string;
  /**
   * The pieces step: a guard remark of a held outline, not a written place — the editor opens on
   * that remark (its own Accept / Leave open), and «keep it» accepts the outline as it is.
   */
  issue?: { index: number; related: number[] };
  /**
   * b9, 7 Dec (A3): the place lies in a stretch with no print under the cut — the gate's own
   * «no print under the cut» run there, its length in mm. The window says it first.
   */
  gapMm?: number;
};

/** The operator's decision a size carries, in the check step's words (b9, 6 Dec). */
export function decidedWords(c: PieceCandidate | undefined): string | undefined {
  if (!c) return undefined;
  if (c.operatorAccepted && !c.operatorPatches?.length)
    return 'outline accepted by you on the pieces step';
  if (
    c.operatorCorner ||
    c.operatorPatches?.length ||
    c.derived?.some((d) => d.kind === 'operator-bridge')
  )
    return 'a stretch of this outline was drawn by you';
  return undefined;
}

/**
 * Where a gate place lies on its piece, in words: the place's position in the block's cut box
 * (`GatePlace.rel`, 0..1 from the left / from the bottom) → «top left», «middle», «bottom right».
 */
export function whereWords(rel: readonly [number, number]): string {
  const col = rel[0] < 1 / 3 ? 'left' : rel[0] > 2 / 3 ? 'right' : '';
  const row = rel[1] < 1 / 3 ? 'bottom' : rel[1] > 2 / 3 ? 'top' : '';
  return [row, col].filter(Boolean).join(' ') || 'middle';
}

/** What a check says of its place, as the operator reads it (measurement only). */
export function placeWords(checks: readonly GateCheckId[], mm: number | null): [string, string] {
  const d = mm == null ? null : `${mm} mm`;
  if (checks.includes('G3-coverage'))
    return [
      'Print without a cut on it',
      d ? `${d} of this size's print has no cut within reach` : "this size's print has no cut",
    ];
  if (checks.includes('G22-identity'))
    return [
      'Measured on a neighbour size',
      d
        ? `${d} to the nearest print of this size; another size's line is closer`
        : "another size's line is closer than this size's print",
    ];
  if (checks.includes('G4-shared'))
    return [
      'On a line you declared shared by sizes',
      d ? `${d} to this size's own print` : 'no own print of this size under it',
    ];
  return [
    'Measured beside the print',
    d ? `${d} to the nearest print of this size` : 'no print of this size within 20 mm',
  ];
}

/**
 * Where a gate place (the written frame) lies on the sheet: the block's map inverted, the point
 * then taken to the nearest point of the size's written outline. `offMm` = how far that was (a
 * piece written unfolded: the mirrored half has no outline on the sheet).
 */
export function placeOnSheet(
  session: Session,
  scope: DraftScope,
  place: GatePlace,
): { seed: number; rank: number; at: PtMm; offMm: number; candidate: PieceCandidate } | null {
  const block = scope.manifest.blocks.find((b) => b.block === place.block);
  const m = scope.toWritten?.[place.block];
  if (!block || !m) return null;
  const target = writtenTarget(scope, session.semantics?.pieces ?? [], block.block, place.what);
  if (!target || target.rank == null) return null;
  const { seed, rank } = target;
  const candidate = session.pieces?.families
    .find((f) => f.seed === seed)
    ?.candidates.find((c) => c.rank === rank);
  if (!candidate) return null;
  let raw: PtMm;
  try {
    raw = apply(invert(m), place.at[0], place.at[1]);
  } catch {
    return null;
  }
  const ring = placeOutline(candidate);
  if (!ring?.length) return { seed, rank, at: raw, offMm: 0, candidate };
  let best = { q: ring[0], d: Infinity };
  for (let i = 0; i < ring.length; i++) {
    const n = segNearest(raw, ring[i], ring[(i + 1) % ring.length]);
    if (n.d < best.d) best = { q: n.q, d: n.d };
  }
  return { seed, rank, at: best.q, offMm: best.d, candidate };
}

export function checkTarget(
  session: Session,
  scope: DraftScope,
  block: string,
  why: string,
  place?: GatePlace,
): PieceTarget | null {
  const on = place && placeOnSheet(session, scope, place);
  return on && place
    ? { seed: on.seed, rank: on.rank, at: on.at, why: place.what }
    : writtenTarget(scope, session.semantics?.pieces ?? [], block, why);
}

/** The printed ink of every size, once per page (`<use>` in each picture). */
export function InkDefs({ session }: { session: Session }) {
  const ink = session.chains?.printedInk ?? {};
  return (
    <svg width={0} height={0} className='absolute' aria-hidden>
      <defs>
        {Object.entries(ink).map(([id, d]) => (
          // `vector-effect` is not inherited through `<use>`: it sits on the path itself
          <path key={id} id={`place-ink-${id}`} d={d} vectorEffect='non-scaling-stroke' />
        ))}
      </defs>
    </svg>
  );
}

/** The class ids of a size and its two neighbours of the piece (the window's layers). */
function sizeClasses(session: Session, seed: number, rank: number) {
  const sizes = session.sizes?.run.sizes ?? [];
  const family = session.pieces?.families.find((f) => f.seed === seed);
  const declared = new Set(family?.candidates.map((c) => c.rank));
  const order = sizes.filter((s) => declared.has(s.rank)).sort((a, b) => a.rank - b.rank);
  const i = order.findIndex((s) => s.rank === rank);
  const id = (k: number) => order[k]?.classId ?? null;
  return { own: id(i), others: [id(i - 1), id(i + 1)].filter((x): x is number => x != null) };
}

/** The outline's stretch inside a window, as one path (y up → SVG y down). */
function clipPath(ring: readonly PtMm[], at: PtMm, half: number): string {
  const inside = (p: PtMm) => Math.abs(p.x - at.x) <= half && Math.abs(p.y - at.y) <= half;
  let d = '';
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    if (!inside(a) && !inside(b) && segNearest(at, a, b).d > half * 1.5) continue;
    d += `M${a.x} ${-a.y}L${b.x} ${-b.y}`;
  }
  return d;
}

/**
 * One place, `sizeMm` across: the written outline black, the size's print green, the neighbour
 * sizes' print grey, the measured point a blue ring.
 */
export function PlacePicture({
  session,
  seed,
  rank,
  at,
  sizeMm = 12,
}: {
  session: Session;
  seed: number;
  rank: number;
  at: PtMm;
  sizeMm?: number;
}) {
  const c = session.pieces?.families
    .find((f) => f.seed === seed)
    ?.candidates.find((x) => x.rank === rank);
  const ring = c ? placeOutline(c) : undefined;
  const half = sizeMm / 2;
  const cut = useMemo(() => (ring ? clipPath(ring, at, half) : ''), [ring, at, half]);
  const ink = session.chains?.printedInk ?? {};
  const { own, others } = sizeClasses(session, seed, rank);
  return (
    <svg
      viewBox={`${at.x - half} ${-at.y - half} ${sizeMm} ${sizeMm}`}
      className='aspect-square w-full'
      data-place-picture=''
    >
      {others
        .filter((id) => ink[id])
        .map((id) => (
          <use
            key={id}
            href={`#place-ink-${id}`}
            fill='none'
            stroke={SHEET_INK.source}
            strokeWidth={1}
            vectorEffect='non-scaling-stroke'
          />
        ))}
      {own != null && ink[own] && (
        <use
          href={`#place-ink-${own}`}
          fill='none'
          stroke={SHEET_INK.green}
          strokeOpacity={0.6}
          strokeWidth={4}
          strokeLinecap='round'
          vectorEffect='non-scaling-stroke'
        />
      )}
      <path
        d={cut}
        fill='none'
        stroke={SHEET_INK.ink}
        strokeWidth={1.6}
        vectorEffect='non-scaling-stroke'
      />
      <circle
        cx={at.x}
        cy={-at.y}
        r={sizeMm / 14}
        fill='none'
        stroke={SHEET_INK.blue}
        strokeWidth={2}
        vectorEffect='non-scaling-stroke'
      />
    </svg>
  );
}

/** The piece's written outline, small, with a dot where the place is. */
function Silhouette({ ring, at }: { ring: readonly PtMm[]; at: PtMm }) {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const p of ring) {
    x0 = Math.min(x0, p.x);
    x1 = Math.max(x1, p.x);
    y0 = Math.min(y0, p.y);
    y1 = Math.max(y1, p.y);
  }
  const w = x1 - x0,
    h = y1 - y0,
    pad = Math.max(w, h) * 0.04;
  const points = ring.map((p) => `${p.x},${-p.y}`).join(' ');
  return (
    <svg
      viewBox={`${x0 - pad} ${-y1 - pad} ${w + 2 * pad} ${h + 2 * pad}`}
      className='h-18 w-18 self-start border border-hairline'
      data-place-silhouette=''
    >
      <polygon
        points={points}
        fill={SHEET_INK.fill}
        stroke={SHEET_INK.ink}
        strokeWidth={1}
        vectorEffect='non-scaling-stroke'
      />
      <circle cx={at.x} cy={-at.y} r={Math.max(w, h) * 0.035} fill={SHEET_INK.blue} />
    </svg>
  );
}

/** The legend under the window's picture (and over the check step's grid). */
export function PlaceLegend({
  extra,
  mode,
  proposal = true,
  pdfDrawing,
}: {
  extra?: string;
  mode?: 'place' | 'issue';
  /** b9, 7 Dec (д): the blue line is named only while one is drawn. */
  proposal?: boolean;
  pdfDrawing?: boolean;
}) {
  const swatch = (color: string, width: number, opacity = 1, dash?: string) => (
    <svg width={18} height={6} aria-hidden>
      <line
        x1={0}
        y1={3}
        x2={18}
        y2={3}
        stroke={color}
        strokeWidth={width}
        strokeOpacity={opacity}
        strokeDasharray={dash}
      />
    </svg>
  );
  // place-window-simple-mockup (owner OK, 8 Dec): the cut is red dashed in both kinds of place,
  // the print green, the other sizes grey — what the picture shows by default
  if (mode)
    return (
      <div className='flex flex-wrap items-center gap-x-4 gap-y-1' data-place-legend=''>
        {(
          [
            [swatch(SHEET_INK.red, 1.6, 1, '5 4'), 'the cut'],
            ...(proposal ? [[swatch(SHEET_INK.blue, 1.6), "the program's line"]] : []),
            ...(pdfDrawing === undefined
              ? [
                  [swatch(SHEET_INK.green, 4, 0.6), "this size's print"],
                  [swatch(SHEET_INK.mut, 1), 'other sizes'],
                ]
              : [
                  [swatch(SHEET_INK.mut, 1), 'original PDF'],
                  ...(pdfDrawing ? [[swatch(SHEET_INK.blue, 1.6), 'your line']] : []),
                ]),
          ] as [React.ReactNode, string][]
        ).map(([mark, word]) => (
          <span key={word} className='flex items-center gap-1.5'>
            {mark}
            <Text size='micro' variant='uppercase' tracking='label' component='span'>
              {word}
            </Text>
          </span>
        ))}
      </div>
    );
  // b9 (B): the window has ONE legend — the editor's own lines (the outline now, the proposal)
  // are named here in the same words, not in a second paragraph under the picture
  const items: [React.ReactNode, string][] = [
    mode === 'issue'
      ? [swatch(SHEET_INK.red, 1.6, 1, '5 4'), 'the outline now — not confirmed']
      : [swatch(SHEET_INK.ink, 1.6), 'goes into the file'],
    ...(mode && proposal
      ? ([[swatch(SHEET_INK.blue, 1.6), 'proposed change — not saved']] as [
          React.ReactNode,
          string,
        ][])
      : []),
    [swatch(SHEET_INK.green, 4, 0.6), 'printed in the PDF for this size'],
    [swatch(SHEET_INK.source, 1), 'printed for other sizes'],
    [
      <svg key='o' width={10} height={10} aria-hidden>
        <circle cx={5} cy={5} r={3.5} fill='none' stroke={SHEET_INK.blue} strokeWidth={1.5} />
      </svg>,
      'measured here',
    ],
  ];
  return (
    <div className='flex flex-wrap items-center gap-x-4 gap-y-1' data-place-legend=''>
      {items.map(([mark, word]) => (
        <span key={word} className='flex items-center gap-1.5'>
          {mark}
          <Text size='micro' variant='uppercase' tracking='label' component='span'>
            {word}
          </Text>
        </span>
      ))}
      {extra && (
        <Text size='micro' variant='uppercase' tracking='label' component='span'>
          {extra}
        </Text>
      )}
    </div>
  );
}

/**
 * The place-edit window. `places` is the list prev / next walks (the piece's places, worst first);
 * `onKeep` = «the cut is right — keep it» (the caller marks it and moves on); `onBack` returns.
 * Edits go through `commit` (Check: `api.editPlace`, the files written again; Pieces: the edits).
 */
export function PlaceWindow({
  api,
  places,
  index,
  onIndex,
  onKeep,
  onBack,
  commit,
  left,
  backLabel = 'back to all spots',
  startDrawing = false,
}: {
  api: ImportSessionApi;
  places: readonly PlaceView[];
  index: number;
  onIndex: (i: number) => void;
  onKeep: (p: PlaceView) => void;
  onBack: () => void;
  commit: (edits: PieceEdit[]) => void;
  /** The caller's own column on the left (the check step's pieces). */
  left?: React.ReactNode;
  backLabel?: string;
  /** Opens on «Neither — draw it myself» (a size Check holds with no measured place). */
  startDrawing?: boolean;
  /** No longer shown (place-panel mockup: the step's footer already says it); kept for callers. */
  ifNothing?: string;
}) {
  const p = places[Math.min(Math.max(index, 0), places.length - 1)];
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  // A2: the editor's «use the suggested line» sits beside «keep» (this slot), outside the tools
  const [primary, setPrimary] = useState<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<HTMLDivElement | null>(null);
  const [proposal, setProposal] = useState({ shown: false, ok: false });
  const onProposal = useCallback(
    (shown: boolean, ok: boolean) =>
      setProposal((o) => (o.shown === shown && o.ok === ok ? o : { shown, ok })),
    [],
  );
  // owner, 8 Dec (simple window): one tool — «Neither — draw it myself», a route through points
  const [drawing, setDrawing] = useState(startDrawing);
  useEffect(() => {
    setDrawing(startDrawing);
    setProposal({ shown: false, ok: false });
  }, [p?.key, startDrawing]);
  const c = p
    ? api.session.pieces?.families
        .find((f) => f.seed === p.seed)
        ?.candidates.find((x) => x.rank === p.rank)
    : undefined;
  const unclassified = useMemo(
    () => !!c && !p?.issue && !outlineSizeLayers(api.session, c.seed, c.rank, true),
    [api.session, c, p?.issue],
  );
  // a held size on the pieces step may have no closed fill, only the assembly from print: the
  // editor works on that (its corner review), so the window opens on it too
  const ring = c
    ? placeOutline(c) ?? (p?.issue ? (c.operatorSection ?? c.cornerBase)?.points : undefined)
    : undefined;
  // 6f, 8 Dec: saving waits for the rewrite of the last save (the window says so)
  const rewriting = !!api.writeStorage?.rewriting;
  const busy = !!api.session.busy || rewriting;
  // «keep it» answers the click at once, like the editor's save (b9, Leah 7 Dec); a new place
  // (the caller moves on) clears it
  const keep = useSaving(busy, api.inputs.edits);
  const keepClear = keep.clear;
  useEffect(() => keepClear(), [p?.key, keepClear]);
  const reasks = p
    ? answersOnPiece(api.session.semantics?.gradeAsks, api.inputs.gradeAnswers, p.seed)
    : 0;
  // the remarks of the outline the window shows: on Pieces a held size opens on its assembly
  // (or the operator's section), so its places and its remarks come from that one outline
  const remarks =
    (p?.issue && c ? shownBase(c, undefined)?.guard.issues : undefined) ??
    c?.operatorAccepted?.guard.issues ??
    c?.guard?.issues ??
    [];
  const n = places.length;
  const issueMode = !!p?.issue;
  const gap = p?.gapMm;
  const blue = issueMode && proposal.shown && proposal.ok;
  const what =
    (p?.issue ? placeSentence(remarks[p.issue.index]) : null) ??
    (gap ? `The print has a gap of ${gap} mm here; the cut runs straight across it.` : p?.why[0]);
  const columns = left
    ? 'minmax(0,min(300px,24%)) minmax(0,1fr) minmax(0,min(340px,30%))'
    : 'minmax(0,1fr) minmax(0,min(340px,34%))';
  return (
    <div
      className='grid h-full min-h-0 gap-2 [&>*]:min-h-0 [&>*]:min-w-0'
      style={{ gridTemplateColumns: columns }}
      data-testid='place-window'
    >
      {left}
      <Panel
        title='the place on the sheet'
        bodyClassName='flex min-h-0 flex-col gap-2 overflow-y-auto p-2'
      >
        {p && c && ring ? (
          <CornerReview
            key={p.key}
            displaySize={p.size}
            api={api}
            candidate={c}
            {...(p.issue
              ? { initialIssue: p.issue.index, relatedIssues: p.issue.related }
              : { place: p.at, placeWidthMm: placeWidthMm(p.gapMm) })}
            commit={commit}
            actionsSlot={slot}
            windowed
            drawing={drawing}
            onDrawing={setDrawing}
            legend={
              <PlaceLegend
                mode={p.issue ? 'issue' : 'place'}
                proposal={blue && !drawing}
                pdfDrawing={unclassified ? drawing : undefined}
              />
            }
            primarySlot={primary}
            statusSlot={status}
            onProposal={onProposal}
          />
        ) : (
          <Text size='micro' component='p'>
            This size has no written outline to mend here.
          </Text>
        )}
      </Panel>
      <Panel
        title={p ? `${p.piece} · size ${p.size} · place ${index + 1} of ${n}` : 'spot'}
        bodyClassName='flex min-h-0 flex-col gap-3 overflow-y-auto p-2'
      >
        {/* place-window-simple-mockup (owner OK, 8 Dec): one sentence says what is wrong, one
            question; two answers in the colour of their line; one link to draw it yourself */}
        <span className='grid grid-cols-[1fr_auto] items-start gap-3' data-testid='place-question'>
          <span className='flex flex-col gap-1'>
            {what && (
              <Text size='micro' component='p' className='font-bold' data-testid='place-why'>
                {what}
              </Text>
            )}
            <Text size='micro' component='p'>
              {drawing
                ? unclassified
                  ? `Hover over the print to highlight a stroke. Click where it meets the red cut to select it and start your line. Click the turn, then rejoin the cut.`
                  : `Click the printed marks of size ${p?.size ?? ''} on either side of the place. ⌘Z undoes a point; Esc leaves.`
                : blue
                  ? 'Which line would you cut?'
                  : issueMode
                    ? 'Is the red line where you would cut?'
                    : 'Is the cut where you would cut?'}
            </Text>
            {p?.decided && (
              <Text size='micro' variant='label' component='p' data-testid='place-decided'>
                {p.decided}
              </Text>
            )}
          </span>
          {ring && p && <Silhouette ring={ring} at={p.at} />}
        </span>
        {/* saved, not saved, cut as another size: said above the answers (49's states) */}
        <div ref={setStatus} className='flex flex-col gap-1 empty:hidden' data-place-status='' />
        {rewriting && (
          <Text
            size='micro'
            variant='label'
            component='p'
            role='status'
            data-testid='place-writing'
          >
            writing the files again with your last save — the check runs after it
          </Text>
        )}
        <span className='flex flex-col gap-2' data-testid='place-decide'>
          <div ref={setPrimary} className='contents' />
          {!drawing && (
            <Button
              variant={blue ? 'secondary' : 'main'}
              size='lg'
              className='w-full !text-left'
              disabled={!p || busy || keep.saving}
              data-testid='place-keep'
              onClick={() => {
                if (!p) return;
                keep.start();
                onKeep(p);
              }}
            >
              <span className='flex items-center gap-2 uppercase'>
                <span
                  aria-hidden
                  className='inline-block w-4 border-t-2 border-dashed border-error'
                />
                {keep.saving ? 'Saving…' : 'Keep the red line'}
              </span>
              <span className='block normal-case opacity-70'>The cut as it is now.</span>
            </Button>
          )}
          {keep.state && keep.state !== 'saving' && (
            <Text size='micro' component='p' role='status' data-testid='keep-state'>
              {SAVE_WORDS[keep.state]}
            </Text>
          )}
          <Button
            variant='underline'
            size='xs'
            className='self-start'
            disabled={busy}
            data-testid='place-draw'
            onClick={() => setDrawing(!drawing)}
          >
            {drawing ? 'Leave without saving' : 'Neither — draw it myself'}
          </Button>
        </span>
        {/* the editor's refusals and its saved line are portalled here */}
        <span className='flex flex-col gap-2'>
          <div ref={setSlot} data-place-tools='' className='contents' />
          {/* b9 (answer 1): a save changes the piece's outline, and its grade questions are
              keyed by that outline — say before the save that they will be asked again */}
          {reasks > 0 && drawing && (
            <Text size='micro' component='p' role='note' data-testid='place-reasks'>
              {`Saving re-asks ${reasks} ${reasks === 1 ? 'answer' : 'answers'} about this piece`}
            </Text>
          )}
        </span>
        <span
          className='mt-auto grid grid-cols-[1fr_auto_1fr] items-center gap-2 border-t border-hairline pt-2'
          data-testid='place-nav'
        >
          <Button
            variant='secondary'
            size='xs'
            className='justify-self-start whitespace-nowrap'
            disabled={n < 2}
            onClick={() => onIndex((index - 1 + n) % n)}
          >
            ‹ previous
          </Button>
          <span className='flex flex-col items-center'>
            <Text size='micro' variant='label' component='span'>
              {`${index + 1} of ${n}`}
            </Text>
            <Button variant='underline' size='xs' data-testid='place-back' onClick={onBack}>
              {backLabel}
            </Button>
          </span>
          <Button
            variant='secondary'
            size='xs'
            className='justify-self-end whitespace-nowrap'
            disabled={n < 2}
            onClick={() => onIndex((index + 1) % n)}
          >
            next ›
          </Button>
        </span>
      </Panel>
    </div>
  );
}
