import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { fittingAssembly } from './fitting-operations';
import { comparePrecisionEdit } from './precision-pattern-preview';
import { seamLengthDiagnostics, type SeamLengthDiagnostic } from './seam-length-check';
import type { ShirtFixture, ShirtPoint } from './fixture';
import type { ContourMove } from './contour-geometry';

export type LengthTarget = { start: string; end: string; lengthMm: number };
export type Proposal = { move: ContourMove; target?: LengthTarget };
export type ContourPlan = { candidate: ShirtFixture; apply: () => void };
export type PrepareContour = (proposal: Proposal) => ContourPlan;

export const mm = (n: number) => Number(n.toFixed(2)) + ' mm';
export const signed = (n: number) => (n >= 0.005 ? '+' : '') + mm(n);
export const coords = (points: readonly ShirtPoint[]) =>
  points.map(({ x, y }) => x + ',' + -y).join(' ');

export function reviewContour(
  before: ShirtFixture,
  after: ShirtFixture,
  id: string,
  skipped: ReadonlySet<string>,
) {
  const comparison = comparePrecisionEdit(before, after, id);
  const assembly = fittingAssembly(after, skipped);
  const related = new Set(assembly.seams.map((s) => s.id));
  const rows = comparison.seams.length ? seamLengthDiagnostics(assembly).measured : [];
  const seams = comparison.seams
    .filter((s) => related.has(s.id))
    .map((change) => ({
      ...change,
      row: rows.find((r) => r.seam.id === change.id),
    }));
  return { seams, pieces: comparison.pieces };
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
) {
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
          const review = reviewContour(source, candidate, id, skipped);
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
  }, [proposal, id, source, skipped]);
  if (!proposal || result?.source !== source) return;
  return result;
}

function Ease({ row }: { row: SeamLengthDiagnostic }) {
  const planned =
    row.seam.plannedRatio !== undefined ||
    row.notches?.sections?.some((s) => s.easeMm !== undefined);
  const sections = row.notches?.sections ?? row.referenceSections;
  return (
    <>
      <div>
        B − A {signed(row.b - row.a)}
        {planned && (
          <>
            {' '}
            · Target {signed(row.expectedB - row.a)} · Off by {signed(row.differenceMm)}
          </>
        )}
      </div>
      {row.notches?.message && <div>{row.notches.message}</div>}
      {sections && sections.length > 1 && (
        <div data-contour-sections=''>
          {sections.map((s, i) => (
            <div key={i}>
              {i === 0 ? 'Start' : 'N' + i} → {i === sections.length - 1 ? 'End' : 'N' + (i + 1)} ·{' '}
              {signed(s.b - s.a)}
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
        <div
          data-contour-seams=''
          className='max-h-72 overflow-y-auto overscroll-contain px-2 text-small tabular-nums'
        >
          {review.seams.map(({ id, name, row, before, after, sideNames }) => (
            <div key={id} className='border-b border-borderColor py-2 last:border-b-0'>
              <strong>{name}</strong>
              {row && before && after ? (
                <>
                  <div>
                    A · {sideNames[0]} {mm(after[0])} ({signed(after[0] - before[0])})
                  </div>
                  <div>
                    B · {sideNames[1]} {mm(after[1])} ({signed(after[1] - before[1])})
                  </div>
                  {(row.passes ?? [row]).map((part, i) => (
                    <div key={i}>
                      {row.passes && part.seam.name}
                      <Ease row={part} />
                    </div>
                  ))}
                </>
              ) : (
                ' · Cut only, stitch line unverified'
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
