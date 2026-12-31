import { useEffect, useRef, useState } from 'react';
import { checkShirtSize } from './size-range';
import type { ShirtFixture } from './fixture';
import { Command } from './contour-controls';
import { mm, signed, type reviewContour } from './contour-review';
import type { Tolerance } from './contour-seams';
import { shirtStitchingContour } from './sewing';
import { pathOf } from 'lib/grade-map/geom';

type Review = ReturnType<typeof reviewContour>;
export type GradeReader = (size: string) => Promise<{
  fixture: ShirtFixture;
  independent: boolean;
  document?: ReturnType<typeof import('./size-range').readShirtSizeState>;
  before?: string | null;
  geometryBefore?: string | null;
  seamsBefore?: string | null;
  dartsBefore?: string | null;
  marksBefore?: string | null;
  check?: (columns?: number[]) => void;
}>;
function perimeter(f: ShirtFixture, id: string) {
  const p = f.pieces.find((v) => v.pieceId === id);
  if (!p) return;
  const stitch = shirtStitchingContour(f, id);
  const path = pathOf(stitch ?? p.contours[0].vertices.map((v) => v.pointMm), true);
  return path && { role: stitch ? 'stitch' : 'cut', mm: path.total };
}
export function checkHandGrade(
  base: ShirtFixture,
  now: ShirtFixture,
  grade: ShirtFixture,
  ids: ReadonlySet<string>,
  tolerance: Tolerance,
  checked = checkShirtSize(grade, tolerance.unit, tolerance.limit),
) {
  const warnings: string[] = [],
    measurements: string[] = [];
  for (const id of ids) {
    const prior = perimeter(base, id),
      edited = perimeter(now, id),
      other = perimeter(grade, id);
    const name = base.pieceDisplayNames.get(id) ?? id;
    if (!prior || !edited || !other || prior.role !== edited.role || other.role !== edited.role) {
      warnings.push(name + ' · no comparable outline');
      continue;
    }
    const before = prior.mm - other.mm,
      after = edited.mm - other.mm;
    if (before * after < 0 && Math.abs(before) > 0.1 && Math.abs(after) > 0.1)
      warnings.push(name + ' · size order changed');
    measurements.push(
      name +
        ' · ' +
        other.role +
        ' perimeter ' +
        mm(other.mm) +
        (grade === now ? ' (' + signed(edited.mm - prior.mm) + ')' : ''),
    );
  }
  const checks = checked.filter(({ seam: s }) =>
    [s.sideA, s.sideB, ...(s.sideATail ?? []), ...(s.sideBTail ?? [])].some((side) =>
      ids.has(side.pieceId),
    ),
  );
  for (const c of checks) {
    const name = c.seam.name;
    if (c.notchIssue) warnings.push(name + ' · ' + c.notchIssue);
    if (c.lengthIssue)
      warnings.push(
        name +
          ' · ' +
          (c.lengthDeltaMm == null
            ? 'check stitch line'
            : 'length difference ' + mm(Math.abs(c.lengthDeltaMm))),
      );
  }
  const involved = (f: ShirtFixture) =>
    f.seams.filter((s) =>
      [s.sideA, s.sideB, ...(s.sideATail ?? []), ...(s.sideBTail ?? [])].some((side) =>
        ids.has(side.pieceId),
      ),
    );
  if (grade !== now) {
    const key = (s: ShirtFixture['seams'][number]) =>
      JSON.stringify([s.name, s.sideA.pieceId, s.sideB.pieceId]);
    const found = new Set(checks.map((c) => key(c.seam)));
    for (const s of involved(now))
      if (!found.has(key(s))) warnings.push(s.name + ' · seam not matched');
  }
  return { measurements, warnings, count: checks.length, checks };
}
export function GradeChecks({
  base,
  now,
  review,
  load,
}: {
  base: ShirtFixture;
  now: ShirtFixture;
  review: Review;
  load?: GradeReader;
}) {
  const ref = useRef(0);
  type Row = {
    size: string;
    independent?: boolean;
    measurements: string[];
    warnings: string[];
    count: number;
  };
  const [rows, set] = useState<Row[]>(),
    [busy, start] = useState(false);
  useEffect(() => {
    set(undefined);
    start(false);
    return () => {
      ref.current++;
    };
  }, [now]);
  if (!review.otherSizes.size) return null;
  async function check() {
    const epoch = ++ref.current;
    start(true);
    set([]);
    for (const size of [review.size, ...review.otherSizes]) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (epoch !== ref.current) return;
      try {
        const grade =
          size === review.size ? { fixture: now, independent: false } : await load?.(size);
        if (epoch !== ref.current) return;
        if (!grade || grade.fixture.projection.sizeToken !== size)
          throw new Error('No verified construction for this size.');
        const row = checkHandGrade(base, now, grade.fixture, review.changedIds, review.tolerance);
        set((old) => [...old!, { size, independent: grade.independent, ...row }]);
      } catch (e) {
        if (epoch !== ref.current) return;
        const measurements: string[] = [],
          warnings: string[] = [];
        for (const id of review.changedIds) {
          const pts = now.gradeContours.get(id)?.get(size) ?? base.gradeContours.get(id)?.get(size);
          const name = base.pieceDisplayNames.get(id) ?? id;
          const path = pts && pathOf(pts, true);
          if (!path) {
            warnings.push(name + ' · no outline');
            continue;
          }
          measurements.push(name + ' · cut perimeter ' + mm(path.total));
          const prior = base.pieces.find((piece) => piece.pieceId === id);
          const edited = now.pieces.find((piece) => piece.pieceId === id);
          const cutLength = (p: NonNullable<typeof prior>) =>
            pathOf(
              p.contours[0].vertices.map((v) => v.pointMm),
              true,
            )?.total;
          const a = prior && cutLength(prior),
            b = edited && cutLength(edited);
          if (
            a &&
            b &&
            Math.abs(a - path.total) > 0.1 &&
            Math.abs(b - path.total) > 0.1 &&
            (a - path.total) * (b - path.total) < 0
          )
            warnings.push(name + ' · size order changed');
        }
        warnings.push(
          measurements.length
            ? 'Outline only · seams and notches not verified'
            : e instanceof Error
              ? e.message
              : 'Unavailable',
        );
        set((old) => [...old!, { size, count: 0, measurements, warnings }]);
      }
    }
    start(false);
  }
  return (
    <div data-contour-size={review.size} className='border-b border-borderColor py-1'>
      <div className='flex items-center justify-between gap-1'>
        <span>Compare {review.size} with saved sizes</span>
        <Command disabled={busy} onClick={() => (rows ? set(undefined) : void check())}>
          {busy ? 'checking…' : rows ? 'hide sizes' : 'check sizes'}
        </Command>
      </div>
      {!rows ? (
        <div className='text-labelColor'>{[...review.otherSizes].join(', ')} · before transfer</div>
      ) : (
        <>
          <div className='py-1 text-labelColor'>Saved sizes before transfer</div>
          {rows.map((r) => (
            <details key={r.size} data-grade-row={r.size} className='border-t border-borderColor'>
              <summary className='cursor-pointer py-3'>
                {r.size}
                {r.independent ? ' · independent' : ''} · {r.count} seams ·{' '}
                {r.warnings.length
                  ? r.warnings.length + ' to review'
                  : r.count
                    ? 'within tolerance'
                    : 'outline only'}
              </summary>
              {r.warnings.map((w, i) => (
                <div key={i} className='pb-2 text-highlightColor'>
                  {w}
                </div>
              ))}
              {r.measurements.map((m, i) => (
                <div key={i} className='pb-2'>
                  {m}
                </div>
              ))}
            </details>
          ))}
        </>
      )}
    </div>
  );
}
