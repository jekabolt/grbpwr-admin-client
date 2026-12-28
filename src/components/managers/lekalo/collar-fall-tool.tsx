import { useCallback, useMemo, useState, type PointerEvent } from 'react';
import { distanceToPolyline } from 'lib/grade-map/geom';
import {
  COLLAR_FALL_ZONE_MM,
  collarFallGeometry,
  collarFallMark,
  collarFallMarkOffset,
  collarFallOffset,
  collarFallPath,
  collarFallRange,
  collarRollStitchMm,
  collarRollStitchPath,
  isCollarFall,
} from './collar-fall';
import type { ClothFold } from './cloth-fold';
import { FoldFields } from './cloth-fold-tool';
import type { ShirtFixture } from './fixture';
import type { PatternMark } from './pattern-marks';

/** A pattern line this close all along to the roll stitch or to the tool's line is that line drawn again
 * (the pattern draws the stitch twice; a mark saved before keeps its own points). */
const STITCH_COPY_MM = 1;

export function CollarFallIcon() {
  return (
    <svg
      viewBox='0 0 18 18'
      width={18}
      height={18}
      fill='none'
      stroke='currentColor'
      strokeWidth={1.35}
      aria-hidden
    >
      <path d='M2 14c4-3 10-3 14 0M2 9c4-3 10-3 14 0' />
      <path d='M9 6.8v4m-2-1.6 2 2 2-2' />
    </svg>
  );
}

/** One press lays the collar down along a fall line pressed before sewing; drag the line to move it. */
export function useCollarFall(
  fixture: ShirtFixture,
  marks: readonly PatternMark[],
  onChange: (marks: readonly PatternMark[]) => void,
  showTool = true,
) {
  const geometry = useMemo(() => collarFallGeometry(fixture), [fixture]);
  const range = useMemo(
    () => (showTool && geometry ? collarFallRange(geometry) : undefined),
    [geometry, showTool],
  );
  const mark = marks.find(isCollarFall);
  // the pattern's stitch (carried to the collar's edges) and the line the mark sits on now
  const lines = useMemo(() => {
    const stitchMm =
      geometry && collarRollStitchPath(geometry) ? collarRollStitchMm(geometry) : undefined;
    if (!geometry || !mark) return [];
    const at = collarFallMarkOffset(geometry, mark) ?? collarFallOffset(geometry);
    return [
      ...(stitchMm !== undefined ? [collarFallPath(geometry, stitchMm)] : []),
      ...(at !== undefined ? [collarFallPath(geometry, at)] : []),
    ].filter((path) => path.length > 1);
  }, [geometry, mark]);
  const onStitch = useCallback(
    (line: { pts: readonly { x: number; y: number }[] }) =>
      line.pts.length > 1 &&
      lines.some((path) =>
        line.pts.every((p) => distanceToPolyline(p, path, false) < STITCH_COPY_MM),
      ),
    [lines],
  );
  const [dragOffset, setDragOffset] = useState<number>();
  const clamp = (offset: number) => {
    const snapped = geometry ? collarFallOffset(geometry, Math.round(offset)) : offset;
    return range ? Math.min(range.max, Math.max(range.min, snapped)) : snapped;
  };
  const defaultOffset = geometry ? collarFallOffset(geometry) : undefined;

  function write(offset: number) {
    if (!geometry) return;
    const next = collarFallMark(
      fixture,
      geometry,
      clamp(offset),
      mark?.id ?? crypto.randomUUID(),
      mark?.clothFold,
    );
    if (!next) return;
    onChange(mark ? marks.map((item) => (item.id === mark.id ? next : item)) : [...marks, next]);
  }

  function setFold(fold: ClothFold) {
    if (!mark) return;
    onChange(marks.map((item) => (item.id === mark.id ? { ...item, clothFold: fold } : item)));
  }

  const controls = mark?.clothFold ? (
    <section
      aria-label='Collar fall'
      className='pointer-events-auto grid max-w-full gap-2 border border-borderColor bg-bgColor p-2 text-micro'
    >
      <span className='font-bold'>collar fall</span>
      <FoldFields fold={mark.clothFold} onChange={setFold} />
    </section>
  ) : undefined;

  function toggle() {
    if (mark) onChange(marks.filter((item) => item.id !== mark.id));
    else if (defaultOffset !== undefined) write(defaultOffset);
  }

  function pick(event: PointerEvent<HTMLDivElement>) {
    if (!geometry || !mark || event.button !== 0 || !(event.target instanceof SVGGraphicsElement))
      return false;
    const handle = event.target.closest<SVGGraphicsElement>('[data-collar-fall-handle]');
    const matrix = handle?.getScreenCTM();
    if (!handle || !matrix) return false;
    event.preventDefault();
    event.stopPropagation();
    const offsetAt = (x: number, y: number) => {
      const p = new DOMPoint(x, y).matrixTransform(matrix.inverse());
      // the sheet draws pieces with y pointing down
      return clamp(
        distanceToPolyline({ x: p.x, y: -p.y }, geometry.neck, false) - geometry.neckAllowanceMm,
      );
    };
    const saved = collarFallMarkOffset(geometry, mark);
    const from = saved ?? defaultOffset;
    if (from === undefined) return false;
    let last = from;
    const move = (next: globalThis.PointerEvent) => {
      last = offsetAt(next.clientX, next.clientY);
      setDragOffset(last);
    };
    const end = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      setDragOffset(undefined);
      if (last !== saved) write(last);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return true;
  }

  function overlay(pieceId: string, unit: number) {
    if (!geometry || !mark || pieceId !== geometry.pieceId) return null;
    const offset = dragOffset ?? collarFallMarkOffset(geometry, mark) ?? defaultOffset;
    if (offset === undefined) return null;
    const path = collarFallPath(geometry, offset);
    const points = path.map(({ x, y }) => x + ',' + -y).join(' ');
    return (
      <g data-collar-fall-line=''>
        <polyline
          points={points}
          fill='none'
          stroke='currentColor'
          strokeOpacity={0.12}
          strokeWidth={COLLAR_FALL_ZONE_MM}
          pointerEvents='none'
        />
        <polyline
          points={points}
          fill='none'
          stroke='currentColor'
          strokeWidth={1.5 * unit}
          strokeDasharray={`${6 * unit} ${3 * unit}`}
          pointerEvents='none'
        />
        <polyline
          data-collar-fall-handle=''
          points={points}
          fill='none'
          stroke='transparent'
          strokeWidth={Math.max(COLLAR_FALL_ZONE_MM, 14 * unit)}
          style={{ cursor: 'ns-resize' }}
          pointerEvents='stroke'
        />
      </g>
    );
  }

  return {
    available: Boolean(geometry && range),
    present: Boolean(mark),
    // the pattern's own roll stitch, its copies and the mark's saved points give way to the line the tool
    // draws and moves
    stitchKey: mark && geometry ? geometry.featureKey : undefined,
    onStitch,
    toggle,
    pick,
    overlay,
    /** The plies the fall line folds: its controls show while one of them is selected. */
    pieceIds: geometry ? [...geometry.plies] : [],
    controls,
  };
}
