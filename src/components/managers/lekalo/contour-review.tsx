import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  inspectSeam,
  locateShift,
  validateShift,
  type Repair,
  type Tolerance,
} from './contour-seams';
import { fittingAssembly } from './fitting-operations';
import { comparePrecisionEdit } from './precision-pattern-preview';
import { seamLengthDiagnostics, type SeamLengthDiagnostic } from './seam-length-check';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { shirtConstructionFeatures } from './sewing';
import { stitchStations } from './contour-stitch';
import type { ContourMove } from './contour-geometry';

export type LengthTarget = { start: string; end: string; lengthMm: number };
export type Proposal = {
  move: ContourMove;
  target?: LengthTarget;
  repair?: Repair;
  preserveDrawing?: boolean;
  positions?: import('./grading/edge-position').EdgePosition[];
};

export type PairStep = { pieceId: string } & (
  | { move: ContourMove; target: LengthTarget }
  | { repair: Repair }
);
export type ConstructionRequest = { pieceId: string } & (
  | { kind: 'facing' | 'spread' | 'pivot' }
  | { kind: 'transfer'; dartId: string }
  | { kind: 'cut'; markId?: string }
);
export type ContourPlan = {
  ease?: (v: import('./desk-ease').EaseChange) => ContourPlan;
  easeEdits?: import('./desk-ease').EaseChange[];
  construction?: (request: ConstructionRequest) => void;
  internal?: import('./internal-desk').InternalState & {
    update: (patch: import('./internal-desk').InternalPatch) => ContourPlan;
  };
  candidate: ShirtFixture;
  edits?: import('./piece-edits').ShirtPieceEdits;
  base?: ShirtFixture;
  geometry?: import('./workspace-pieces').WorkspacePatternGeometry;
  effects?: import('./contour-dependencies').Consequence[];
  version?: string;
  operate?: (id: string, op: import('./contour-session').ContourOperation) => ContourPlan;
  propose?: (pieceId: string, proposal: Proposal) => ContourPlan;
  rules?: import('./desk-rule-schema').Rule[];
  poms?: readonly import('./points-of-measure').ShirtPom[];
  apply: (options?: DeskCommit) => void;
  adjust: (step: PairStep) => ContourPlan;
};
export type DeskCommit = {
  fitLandmarks?: readonly import('./desk-landmarks').Landmark[];
  draft?: string | null;
  rules?: import('./desk-rule-schema').Rule[];
  geometry?: import('./workspace-pieces').WorkspacePatternGeometry;
  range?: import('./contour-storage').RangeChange[];
};
export type PrepareContour = (proposal: Proposal) => ContourPlan;

export const mm = (n: number) => Number(n.toFixed(2)) + ' mm';
export const signed = (n: number) => (n >= 0.005 ? '+' : '') + mm(n);
export const coords = (points: readonly ShirtPoint[]) =>
  points.map(({ x, y }) => x + ',' + -y).join(' ');

const defaultTolerance: Tolerance = { unit: 'mm', limit: 3 };
export function measured(fixture: ShirtFixture, skipped: ReadonlySet<string>) {
  const assembly = fittingAssembly(fixture, skipped);
  return {
    ids: new Set(assembly.seams.map((s) => s.id)),
    rows: new Map(seamLengthDiagnostics(assembly).measured.map((row) => [row.seam.id, row])),
  };
}
export function reviewContour(
  before: ShirtFixture,
  after: ShirtFixture,
  id: string,
  skipped: ReadonlySet<string>,
  tolerance = defaultTolerance,
  baseline?: ReturnType<typeof measured>,
  repair?: Repair,
  watch?: ReadonlySet<string>,
) {
  // Compare material IDs, not the list of commands. Symmetry and seam locks can
  // move vertices on another piece, even below the visual path tolerance.
  const changedIds = new Set<string>();
  const marked = new Set<string>();
  const previousSeams = new Map(before.seams.map((s) => [s.id, s]));
  for (const seam of after.seams) {
    const old = previousSeams.get(seam.id);
    if (old === seam) continue;
    if (
      old &&
      (old.plannedRatio !== seam.plannedRatio ||
        (old.sectionEase !== seam.sectionEase &&
          JSON.stringify(old.sectionEase) !== JSON.stringify(seam.sectionEase)))
    ) {
      for (const side of [
        seam.sideA,
        seam.sideB,
        ...(seam.sideATail ?? []),
        ...(seam.sideBTail ?? []),
      ])
        changedIds.add(side.pieceId);
    }
  }
  const oldDarts = new Map(before.authoredDarts?.map(({ dart }) => [dart.id, dart]));
  for (const { dart } of after.authoredDarts ?? []) {
    if (JSON.stringify(oldDarts.get(dart.id)) !== JSON.stringify(dart)) marked.add(dart.pieceId);
    oldDarts.delete(dart.id);
  }
  for (const dart of oldDarts.values()) marked.add(dart.pieceId);
  const oldMarks = new Map(before.authoredPatternMarks?.map((m) => [m.id, m]));
  for (const mark of after.authoredPatternMarks ?? []) {
    const old = oldMarks.get(mark.id);
    if (old !== mark && JSON.stringify(old) !== JSON.stringify(mark)) {
      marked.add(mark.pieceId);
      if (old) marked.add(old.pieceId);
    }
    oldMarks.delete(mark.id);
  }
  for (const mark of oldMarks.values()) marked.add(mark.pieceId);
  const oldPieces = new Map(before.pieces.map((p) => [p.pieceId, p]));
  for (const piece of after.pieces) {
    const source = oldPieces.get(piece.pieceId);
    if (source) {
      const a = shirtConstructionFeatures(before, piece.pieceId)?.notches;
      const b = shirtConstructionFeatures(after, piece.pieceId)?.notches;
      if (a !== b && (a?.length !== b?.length || a?.some((n, i) => n.origin !== b?.[i]?.origin)))
        marked.add(piece.pieceId);
    }
    const old = source?.contours[0].vertices;
    const a = source && stitchStations(before, source);
    const b = stitchStations(after, piece);
    const ring = piece.contours[0].vertices;
    if (
      !!before.confirmedZero?.has(piece.pieceId) !== !!after.confirmedZero?.has(piece.pieceId) ||
      before.authoredAllowances?.get(piece.pieceId) !==
        after.authoredAllowances?.get(piece.pieceId) ||
      before.stitchInsets?.get(piece.pieceId) !== after.stitchInsets?.get(piece.pieceId) ||
      JSON.stringify(before.allowanceProfiles?.get(piece.pieceId)) !==
        JSON.stringify(after.allowanceProfiles?.get(piece.pieceId)) ||
      !old ||
      old.length !== ring.length ||
      a?.length !== b?.length ||
      (a &&
        b &&
        b.some(({ vertexId, pointMm: p }, i) => {
          const v = a[i]!;
          return vertexId !== v.vertexId || Math.hypot(p.x - v.pointMm.x, p.y - v.pointMm.y) > 1e-6;
        })) ||
      ring.some(({ vertexId, pointMm: p }, i) => {
        const v = old[i]!;
        return vertexId !== v.vertexId || Math.hypot(p.x - v.pointMm.x, p.y - v.pointMm.y) > 1e-6;
      })
    )
      changedIds.add(piece.pieceId);
  }
  for (const key of marked) changedIds.add(key);
  const comparison = comparePrecisionEdit(before, after, id, {
    includeStationarySeams: true,
    affectedPieceIds: changedIds,
    watch: repair ? new Set([...(watch ?? []), repair.seamId]) : watch,
  });
  for (const key of comparison.pieces.keys()) changedIds.add(key);
  const previousIds = new Set(before.seams.map((s) => s.id));
  const nextIds = new Set(after.seams.map((s) => s.id));
  const notices: {
    id: string;
    name: string;
    status: 'Removed' | 'Excluded' | 'Not measured' | 'Added' | 'Shape changed';
    pieceIds: string[];
  }[] = [];
  const previous = baseline ?? measured(before, skipped);
  const current = measured(after, skipped);
  if (repair) validateShift(current.rows.get(repair.seamId), repair);
  const seams = comparison.seams
    .flatMap((change) => {
      const note = (status: (typeof notices)[number]['status']) =>
        notices.push({
          id: change.id,
          name: change.name,
          status,
          pieceIds: [...new Set(change.sides.flat().map((part) => part.pieceId))],
        });
      if (!nextIds.has(change.id)) {
        note('Removed');
        return [];
      }
      if (!previousIds.has(change.id)) note('Added');
      if (skipped.has(change.id)) {
        note('Excluded');
        return [];
      }
      if (!current.ids.has(change.id)) {
        note('Not measured');
        return [];
      }
      const row = current.rows.get(change.id);
      const prior = previous.rows.get(change.id);
      const { updated, level } = inspectSeam(prior, row, tolerance);
      if (!row) note('Not measured');
      if (!updated && change.shapeChanged) note('Shape changed');
      const restored = repair?.seamId === change.id;
      if (!updated && !restored && !watch?.has(change.id)) return [];
      const check = prior && row ? locateShift(after, id, prior, row, level) : level;
      return [{ ...change, row, prior, check, restored }];
    })
    .sort(
      (a, b) =>
        b.check.priority - a.check.priority || Math.abs(b.check.delta) - Math.abs(a.check.delta),
    );
  const size = before.projection.sizeToken;
  const otherSizes = new Set<string>(
    changedIds.size ? before.sizeOptions.filter((s) => s !== size) : [],
  );
  for (const key of changedIds) {
    for (const token of before.gradeContours.get(key)?.keys() ?? [])
      if (token !== size) otherSizes.add(token);
  }
  return {
    seams,
    pieces: comparison.pieces,
    tolerance,
    changedIds,
    marked,
    notices,
    size,
    otherSizes,
  };
}

export function ReviewNotes({ review, hideSizes }: { review: Review; hideSizes?: boolean }) {
  return (
    <>
      {!hideSizes && !!review.otherSizes.size && (
        <div data-contour-size={review.size} className='py-stack text-labelColor'>
          {review.size} only · {Array.from(review.otherSizes).join(', ')} not checked
        </div>
      )}
      {review.notices.map((n) => (
        <div
          key={n.id + n.status}
          data-contour-notice={n.status}
          className='flex justify-between gap-2 py-stack'
        >
          <span>{n.name}</span>
          <span>{n.status}</span>
        </div>
      ))}
    </>
  );
}

type Review = ReturnType<typeof reviewContour>;
type Result = {
  source: ShirtFixture;
  proposal: Proposal;
  review?: Review;
  plan?: ContourPlan;
  prepare?: PrepareContour;
  error?: string;
  points?: ShirtPoint[];
};

// Never rebuild a whole fitting assembly for every pointer sample. The outline
// follows the pointer immediately. Coalesce diagnostics to the latest sample.
export function useContourReview(
  source: ShirtFixture,
  id: string,
  proposal: Proposal | undefined,
  prepare: PrepareContour,
  skipped: ReadonlySet<string>,
  tolerance = defaultTolerance,
) {
  const initial = useRef<
    | { source: ShirtFixture; skipped: ReadonlySet<string>; values: ReturnType<typeof measured> }
    | undefined
  >(undefined);
  const [result, setResult] = useState<Result>();
  const lastRun = useRef(0);
  const current = useRef(prepare);
  current.current = prepare;
  useEffect(() => {
    if (!proposal) {
      setResult(undefined);
      return;
    }
    const timer = window.setTimeout(
      () => {
        lastRun.current = performance.now();
        try {
          const preparePlan = current.current;
          const plan = preparePlan(proposal);
          const { candidate } = plan;
          if (initial.current?.source !== source || initial.current.skipped !== skipped)
            initial.current = { source, skipped, values: measured(source, skipped) };
          const review = reviewContour(
            source,
            candidate,
            id,
            skipped,
            tolerance,
            initial.current.values,
            proposal.repair,
          );
          const points = candidate.pieces
            .find((p) => p.pieceId === id)
            ?.contours[0].vertices.map((v) => v.pointMm);
          setResult({ source, proposal, review, points, plan, prepare: preparePlan });
        } catch (e) {
          setResult({ source, proposal, error: e instanceof Error ? e.message : String(e) });
        }
      },
      Math.max(0, lastRun.current + 100 - performance.now()),
    );
    return () => window.clearTimeout(timer);
  }, [proposal, id, source, skipped, tolerance.unit, tolerance.limit]);
  if (!proposal || result?.source !== source) return;
  return result;
}

function Sections({ row }: { row: SeamLengthDiagnostic }) {
  const sections = row.notches?.sections ?? row.referenceSections;
  if (!sections || sections.length < 2) return null;
  const scale = 300 / Math.max(row.a, row.b);
  let a = 10,
    b = 10;
  return (
    <svg viewBox='0 0 320 54' className='my-1 w-full' aria-label='Notches in sewing order A and B'>
      {[12, 42].map((y, i) => (
        <path
          key={y}
          d={'M10 ' + y + 'h' + (i ? row.b : row.a) * scale}
          fill='none'
          stroke={i ? 'var(--color-highlightColor)' : 'currentColor'}
          strokeWidth={2}
        />
      ))}
      {sections.slice(0, -1).map((part, i) => {
        a += part.a * scale;
        b += part.b * scale;
        return (
          <g key={i}>
            <path d={'M' + a + ' 12L' + b + ' 42'} stroke='currentColor' strokeDasharray='2 2' />
            <circle cx={a} cy={12} r={3} fill='currentColor' />
            <circle cx={b} cy={42} r={3} fill='var(--color-highlightColor)' />
          </g>
        );
      })}
    </svg>
  );
}
function Ease({ row, names }: { row: SeamLengthDiagnostic; names: readonly string[] }) {
  const difference = (value: number) =>
    Math.abs(value) < 0.005
      ? 'Equal lengths'
      : (names[value > 0 ? 1 : 0] ?? 'One side') + ' longer by ' + mm(Math.abs(value));
  const planned =
    row.seam.plannedRatio !== undefined ||
    row.notches?.sections?.some((s) => s.easeMm !== undefined);
  const sections = row.notches?.sections ?? row.referenceSections;
  return (
    <>
      <div>
        {difference(row.b - row.a)}
        {planned && (
          <>
            {' '}
            · Planned ease on {names[1]} {signed(row.expectedB - row.a)} · Off by{' '}
            {signed(row.differenceMm)}
          </>
        )}
      </div>
      {row.notches?.message && <div>{row.notches.message}</div>}
      {sections && sections.length > 1 && (
        <div data-contour-sections=''>
          <Sections row={row} />
          {sections.map((s, i) => (
            <div key={i}>
              {i === 0 ? 'Start' : 'Notch ' + i} →{' '}
              {i === sections.length - 1 ? 'End' : 'notch ' + (i + 1)} · {difference(s.b - s.a)}
              {planned && <> · Off by {signed(s.differenceMm)}</>}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

export function ContourReport({
  review,
  canvas,
  id,
}: {
  review: Review;
  canvas: HTMLDivElement;
  id: string;
}) {
  const peers = Array.from(canvas.querySelectorAll<SVGGElement>('[data-cad-zero-connect-piece]'));
  return (
    <>
      {[...review.pieces].map(([pieceId, paths]) => {
        if (pieceId === id) return null;
        const group = peers.find((el) => el.dataset.cadZeroConnectPiece === pieceId);
        return (
          group &&
          createPortal(
            <g
              pointerEvents='none'
              fill='none'
              stroke='var(--color-highlightColor)'
              data-contour-peer={pieceId}
            >
              {paths.map(({ after }, i) => (
                <polygon
                  key={i}
                  points={coords(after)}
                  strokeWidth={2}
                  strokeDasharray='6 3'
                  vectorEffect='non-scaling-stroke'
                />
              ))}
            </g>,
            group,
            pieceId,
          )
        );
      })}
      {review.seams.length > 0 && (
        <details data-contour-seams='' className='px-2 text-small tabular-nums'>
          <summary className='cursor-pointer py-3 text-labelColor'>Stitch lengths</summary>
          <div className='pt-1 text-labelColor'>
            Tolerance {review.tolerance.limit} {review.tolerance.unit} · measured along the seam
          </div>
          {review.seams.map(
            ({ id, name, row, before, after, sideNames, check, prior, restored }) => (
              <div key={id} className='border-b border-borderColor py-2 last:border-b-0'>
                <span>{name}</span>
                {prior && row && (
                  <div className='py-1'>
                    {restored
                      ? 'Notch restored'
                      : check.kind === 'pair'
                        ? 'Check pairing and direction in Walk'
                        : check.kind === 'notch'
                          ? 'Notch ' + (check.index! + 1) + ' moved ' + signed(check.delta)
                          : check.kind === 'section'
                            ? 'Section ' + (check.index! + 1) + ' · change ' + signed(check.delta)
                            : check.kind === 'length'
                              ? 'Mismatch increased'
                              : check.kind === 'prior'
                                ? 'Existing difference'
                                : 'Within tolerance'}
                    <div>
                      Deviation from target · {sideNames[1]}
                      <br /> Before {signed(prior.differenceMm)} · Now {signed(row.differenceMm)}
                    </div>
                    {check.kind === 'notch' && !check.repair && (
                      <div>Review the reference mark in Walk before adjusting.</div>
                    )}
                  </div>
                )}
                {row && before && after ? (
                  <>
                    <table className='w-full text-right tabular-nums'>
                      <thead>
                        <tr>
                          {['Piece', 'Now', 'Change'].map((col, i) => (
                            <th className={i ? 'font-normal' : 'text-left font-normal'} key={col}>
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {sideNames.map((label, i) => (
                          <tr key={i}>
                            <td className='text-left'>{label}</td>
                            <td className='whitespace-nowrap'>{mm(after[i]!)}</td>
                            <td className='whitespace-nowrap'>{signed(after[i]! - before[i]!)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {(row.passes ?? [row]).map((part, i) => (
                      <div key={i}>
                        {row.passes && part.seam.name}
                        <Ease row={part} names={sideNames} />
                      </div>
                    ))}
                  </>
                ) : (
                  ' · Cut only, stitch line unverified'
                )}
              </div>
            ),
          )}
        </details>
      )}
    </>
  );
}
