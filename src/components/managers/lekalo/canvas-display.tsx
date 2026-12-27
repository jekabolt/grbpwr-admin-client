import { wsLocal } from 'lib/workspace/storage';
import { useEffect, useState } from 'react';
import { ToggleSwitch } from 'ui';
import { WorkbenchRulerUnits } from 'components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/workbench-layout-menu';
import {
  patternImportDxfPhaseEMillimetresPerUnitV1 as millimetresPerUnit,
  type PatternImportDxfPhaseEMeasurementUnitV1 as CanvasUnits,
} from 'components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/measurement-units-v1';
import { foldDartOutline } from './dart-fold';
import { signedArea } from 'lib/pattern-import/write/geom';
import { ptsAttr } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { seamEdgeStops, seamMix } from './seam-span';
import { shirtSeamDisplaySides } from './sewing';

const initialCanvasDisplay = {
  lengths: true, seams: true, text: true, allowance: true, closedDarts: false, form: true,
  measurements: true, callouts: true, measurements3D: false, callouts3D: false,
};

export type CanvasDisplay = typeof initialCanvasDisplay;
const initialFinishView = { stitches: true, allowances: true, seamPairs: true, seamNumbers: true };
export type FinishView = typeof initialFinishView;
export type { CanvasUnits };

type CanvasViewOptions = {
  display: CanvasDisplay;
  finishView: FinishView;
  unit: CanvasUnits;
};
const viewOptionsKey = 'lekalo-shirt-canvas-view-v1';
const initialViewOptions: CanvasViewOptions = {
  display: initialCanvasDisplay,
  finishView: initialFinishView,
  unit: 'cm',
};

function restoreToggles<Key extends string>(
  defaults: Record<Key, boolean>,
  saved: Partial<Record<Key, boolean>> | undefined,
): Record<Key, boolean> {
  const values = { ...defaults };
  for (const key in defaults) {
    const checked = saved?.[key];
    if (typeof checked === 'boolean') values[key] = checked;
  }
  return values;
}

function readCanvasViewOptions(): CanvasViewOptions {
  try {
    const saved = JSON.parse(wsLocal.getItem(viewOptionsKey) ?? 'null') as Partial<CanvasViewOptions> | null;
    return {
      display: restoreToggles(initialCanvasDisplay, saved?.display),
      finishView: restoreToggles(initialFinishView, saved?.finishView),
      unit: saved?.unit === 'in' || saved?.unit === 'mm' ? saved.unit : 'cm',
    };
  } catch {
    return initialViewOptions;
  }
}

export function useCanvasViewOptions() {
  const [options, setOptions] = useState(readCanvasViewOptions);
  useEffect(() => {
    try {
      wsLocal.setItem(viewOptionsKey, JSON.stringify(options));
    } catch {
      // The canvas settings still work when browser storage is unavailable.
    }
  }, [options]);

  return {
    ...options,
    setDisplay: (display: CanvasDisplay) => setOptions((current) => ({ ...current, display })),
    setFinishView: (finishView: FinishView) => setOptions((current) => ({ ...current, finishView })),
    setUnit: (unit: CanvasUnits) => setOptions((current) => ({ ...current, unit })),
  };
}

export const canvasLength = (mm: number, unit: CanvasUnits, digits = 1) =>
  (mm / millimetresPerUnit(unit)).toFixed(digits) + ' ' + unit;
const labels: readonly [keyof CanvasDisplay, string][] = [
  ['lengths', 'Show lengths'], ['seams', 'Seam differences'], ['text', 'Show text'],
  ['allowance', 'Show seam allowance'], ['closedDarts', 'Close darts'], ['form', 'Show the form'],
];
export function CanvasDisplayIcon() {
  return <svg viewBox='0 0 20 20' width={18} height={18} fill='none'
    stroke='currentColor' strokeWidth='1.5' strokeLinecap='round' aria-hidden>
    <path d='M2 4h5m5 0h6M2 10h10m5 0h1M2 16h2m5 0h9' />
    <circle cx={9.5} cy={4} r={2.2} /><circle cx={14.5} cy={10} r={2.2} /><circle cx={6.5} cy={16} r={2.2} />
  </svg>;
}
type SeamPairsOption = { visible: boolean; onChange: (visible: boolean) => void };

export function CanvasAnnotationSwitches({ value, onChange, only3D }: {
  value: CanvasDisplay;
  onChange: (value: CanvasDisplay) => void;
  only3D?: boolean;
}) {
  return (
    <div role='group' aria-label='Tech Pack marks' className='grid gap-3 max-md:gap-1 border-t border-hairline pt-2'>
      {!only3D && <>
        <ToggleSwitch label='Measurements in 2D' checked={value.measurements}
          onCheckedChange={(measurements) => onChange({ ...value, measurements })} />
        <ToggleSwitch label='Callouts in 2D' checked={value.callouts}
          onCheckedChange={(callouts) => onChange({ ...value, callouts })} />
      </>}
      <ToggleSwitch label='Measurements in 3D' checked={value.measurements3D}
        onCheckedChange={(measurements3D) => onChange({ ...value, measurements3D })} />
      <ToggleSwitch label='Callouts in 3D' checked={value.callouts3D}
        onCheckedChange={(callouts3D) => onChange({ ...value, callouts3D })} />
    </div>
  );
}

export function CanvasDisplayMenu({ value, onChange, seamPairs, hideCutContour, checkingLengths, zoomForDetails }: {
  value: CanvasDisplay;
  onChange: (value: CanvasDisplay) => void;
  seamPairs?: SeamPairsOption;
  hideCutContour?: boolean;
  checkingLengths?: boolean;
  zoomForDetails?: boolean;
}) {
  return <div role='group' aria-label='Show on canvas' className='grid gap-3 max-md:gap-1 p-1'>
    {labels.filter(([key]) => !hideCutContour || key !== 'allowance').map(([key, label]) => {
      const cutHidden = checkingLengths && key === 'allowance';
      return <ToggleSwitch key={key} label={cutHidden ? 'Seam allowance hidden during check' : label}
        checked={!cutHidden && value[key]} disabled={cutHidden}
        onCheckedChange={(checked) => onChange({ ...value, [key]: checked })} />;
    })}
    {zoomForDetails && (value.lengths || value.seams) && (
      <p className='text-micro text-labelColor'>Dimensions and seam differences appear when zoomed in.</p>
    )}
    {seamPairs && <ToggleSwitch label='Show seam pairs' checked={seamPairs.visible} onCheckedChange={seamPairs.onChange} />}
  </div>;
}

export function FinishViewMenu({ display, view, unit, onDisplay, onView, onUnit, fittingSeamPairs, checkingLengths }: {
  display: CanvasDisplay; view: FinishView; unit: CanvasUnits;
  onDisplay: (value: CanvasDisplay) => void; onView: (value: FinishView) => void;
  onUnit: (unit: CanvasUnits) => void;
  fittingSeamPairs?: SeamPairsOption;
  checkingLengths?: boolean;
}) {
  return <div className='grid gap-3 max-md:gap-1 p-1'>
    <div><WorkbenchRulerUnits unit={unit} setUnit={onUnit} /></div>
    <CanvasAnnotationSwitches value={display} onChange={onDisplay} />
    <p className='border-t border-hairline pt-2 text-micro font-bold'>Pattern</p>
    <CanvasDisplayMenu value={display} onChange={onDisplay} hideCutContour zoomForDetails />
    <div role='group' aria-label='Finishing layers' className='grid gap-3 max-md:gap-1 border-t border-hairline pt-3'>
      <p className='text-micro font-bold'>Finishing</p>
      <ToggleSwitch label={checkingLengths ? 'Cut contours hidden during check' : 'Show cut contours'}
        checked={!checkingLengths && display.allowance && view.allowances} disabled={checkingLengths}
        onCheckedChange={(checked) => {
          if (checked && !display.allowance) onDisplay({ ...display, allowance: true });
          onView({ ...view, allowances: checked });
        }} />
      {([['stitches', 'Show stitches'], ['seamPairs', 'Show seam pairs'], ['seamNumbers', 'Show seam numbers']] as const)
        .map(([key, label]) => <ToggleSwitch key={key} label={label} checked={view[key]}
          onCheckedChange={(checked) => onView({ ...view, [key]: checked })} />)}
      {fittingSeamPairs && <ToggleSwitch label='Show seam pairs in 3D'
        checked={fittingSeamPairs.visible} onCheckedChange={fittingSeamPairs.onChange} />}
    </div>
  </div>;
}

const length = (a: ShirtPoint, b: ShirtPoint) => Math.hypot(a.x - b.x, a.y - b.y);
function pathLength(points: readonly ShirtPoint[]) {
  return points.slice(1).reduce((sum, point, i) => sum + length(point, points[i]!), 0);
}
function edgeMidpoint(points: readonly ShirtPoint[], distance: number) {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!, span = length(a, b);
    if (span > 0 && distance <= span) {
      return {
        point: seamMix(a, b, distance / span),
        tangent: { x: (b.x - a.x) / span, y: (b.y - a.y) / span },
      };
    }
    distance -= span;
  }
  return { point: points.at(-1)!, tangent: { x: 1, y: 0 } };
}

export function PatternEdgeLengths({ piece, unit, units = 'cm' }: {
  piece: ShirtFixture['pieces'][number]; unit: number; units?: CanvasUnits;
}) {
  const ring = piece.contours[0].vertices.map(({ pointMm }) => pointMm);
  const corners = seamEdgeStops(piece);
  if (corners.length > 10 && corners.length === ring.length) {
    const center = ring.reduce((sum, { x, y }) => ({
      x: sum.x + x / ring.length, y: sum.y + y / ring.length,
    }), { x: 0, y: 0 });
    return <CanvasLabel at={{ ...center, y: center.y - 20 * unit }} unit={unit} tag='edge'>
      {canvasLength(pathLength([...ring, ring[0]!]), units)}
    </CanvasLabel>;
  }
  const winding = Math.sign(signedArea(ring));
  return corners.map((start, i) => {
    const end = corners[i + 1] ?? corners[0]! + ring.length;
    const points = Array.from({ length: end - start + 1 }, (_, step) => ring[(start + step) % ring.length]!);
    const total = pathLength(points);
    if (total < unit * 34) return null;
    const { point, tangent } = edgeMidpoint(points, total / 2);
    const normal = { x: winding * tangent.y, y: -winding * tangent.x };
    const label = canvasLength(total, units);
    const halfWidth = label.length * 3.5;
    const halfHeight = 5.5;
    const clearance = unit * (4 + Math.abs(normal.x) * halfWidth + Math.abs(normal.y) * halfHeight);
    const at = { x: point.x + normal.x * clearance, y: point.y + normal.y * clearance };
    return <CanvasLabel key={start} at={at} unit={unit} tag='edge'>{label}</CanvasLabel>;
  });
}

export function seamDifferences(fixture: ShirtFixture, show: boolean, units: CanvasUnits = 'cm') {
  const entries = new Map<string, { id: string; at: ShirtPoint; message: string; detail: string; warning: boolean }[]>();
  if (!show) return entries;
  for (const seam of fixture.seams) {
    if (seam.id.startsWith('layer:')) continue;
    const sides = shirtSeamDisplaySides(fixture, seam);
    const a = sides[0]!.reduce((sum, part) => sum + part.lengthMm, 0);
    const b = sides[1]!.reduce((sum, part) => sum + part.lengthMm, 0);
    if (a <= 0 || b <= 0 || Math.abs(a - b) < 1) continue;
    const expected = seam.plannedRatio;
    const warning = expected === undefined || Math.abs(a * expected - b) >= 1;
    for (const [i, parts] of sides.entries()) {
      const part = parts.reduce((longest, candidate) => longest.lengthMm > candidate.lengthMm ? longest : candidate);
      const delta = i === 0 ? a - b : b - a;
      const message = warning ? (delta > 0 ? '+' : '−') + canvasLength(Math.abs(delta), units)
        : 'Ratio ' + (b / a).toFixed(2);
      const detail = `${seam.name} · ${canvasLength(a, units, 2)} / ${canvasLength(b, units, 2)}` +
        (expected === undefined ? '' : ` · Planned ratio ${expected.toFixed(2)}`);
      const labels = entries.get(part.pieceId) ?? [];
      labels.push({ id: seam.id + ':' + i, at: edgeMidpoint(part.samples, pathLength(part.samples) / 2).point, message, detail, warning });
      entries.set(part.pieceId, labels);
    }
  }
  return entries;
}

export function CanvasLabel({ at, unit, tag, children, detail, warning }: {
  at: ShirtPoint; unit: number; tag: 'edge' | 'seam' | 'finish';
  children: string; detail?: string; warning?: boolean;
}) {
  const font = 11 * unit;
  return <text data-finish-code={tag === 'finish' ? '' : undefined} data-canvas-length={tag === 'edge' ? '' : undefined}
    data-canvas-seam-difference={tag === 'seam' ? (warning ? 'warning' : 'planned') : undefined}
    x={at.x} y={-at.y} textAnchor='middle' dominantBaseline={tag === 'edge' ? 'central' : undefined}
    fontSize={font} strokeWidth={4 * unit}
    fill={warning ? '#483109' : 'var(--color-textColor)'}
    stroke={warning ? '#f5d477' : 'var(--color-bgColor)'}
    paintOrder='stroke' strokeLinejoin='round' pointerEvents={detail ? 'visiblePainted' : 'none'}>
    {detail && <title>{detail}</title>}{children}
  </text>;
}

export function closedDartPreview(
  fixture: ShirtFixture,
  pieceId: string,
  cut: readonly ShirtPoint[],
  onlyId?: string,
) {
  const darts = fixture.authoredDarts?.filter(({ dart }) => dart.pieceId === pieceId && (!onlyId || dart.id === onlyId));
  if (!darts?.length) return;
  let outline = cut;
  const transforms: Array<(point: ShirtPoint) => ShirtPoint> = [];
  const transform = (point: ShirtPoint) => transforms.reduce((result, fold) => fold(result), point);
  const closed = new Set<string>();
  for (const [index, { dart, left, right, guide }] of darts.entries()) {
    if (dart.kind === 'fish-eye') {
      closed.add(dart.id);
      continue;
    }
    const pendingMouths = darts.slice(index + 1).flatMap(({ dart, left, right, guide }) => dart.kind === 'edge'
      ? [{ tip: transform(guide[0]!), feet: [transform(left[0]!), transform(right[0]!)] as const }]
      : []);
    const result = foldDartOutline(outline, transform(guide[0]!), [transform(left[0]!), transform(right[0]!)],
      dart.foldToward ?? 'start', { pendingMouths, onFoldedRim: transforms.length > 0 });
    if (!result) continue;
    outline = result.outline;
    transforms.push(result.fold);
    closed.add(dart.id);
  }
  return {
    outline: outline === cut ? undefined : outline,
    closed,
    lines: darts.filter(({ dart }) => closed.has(dart.id)).map(({ dart, left, right }) => ({
      id: dart.id,
      points: left.map((point, index) => transform(seamMix(point, right[index] ?? point, 0.5))),
    })),
  };
}

export function ClosedDartLines({ lines, selectedId }: {
  lines: NonNullable<ReturnType<typeof closedDartPreview>>['lines'];
  selectedId?: string;
}) {
  return lines.map(({ id, points }) =>
    <polyline key={id} data-closed-dart={id} points={ptsAttr(points)} fill='none'
      stroke={id === selectedId ? 'var(--color-highlightColor)' : 'var(--color-textColor)'}
      strokeDasharray='4 3' vectorEffect='non-scaling-stroke' pointerEvents='none' />);
}
