import { tapOrInspect } from './line-hints';
import { notchGlyphs } from './notch-glyphs';
import { useId, type PointerEvent, type ReactNode } from 'react';
import type { GraphicView } from './graphics';
import { grainlineArrow } from '../vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-feature-marks-v1';
import { SHEET_INK } from '../vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import type { ShirtPoint } from '../fixture';
import type { GradeDisplay } from './drawing';
import type { GradeLayer } from './layers';
import type { HardwareGlyph } from './hardware';

export function HardwareDrawing({
  glyph: g,
  color,
  unit,
}: {
  glyph: HardwareGlyph;
  color: string;
  unit: number;
}) {
  return (
    <g
      stroke={color}
      fill='none'
      pointerEvents='none'
      data-grade-hardware={g.id}
      data-grade-side={g.side}
      data-grade-hardware-size={g.station.size}
    >
      {g.side === 'a' ? (
        <>
          {g.radius > g.diameter / 2 && (
            <circle
              cx={g.at.x}
              cy={-g.at.y}
              r={g.radius}
              strokeDasharray='3 2'
              vectorEffect='non-scaling-stroke'
            />
          )}
          <circle
            cx={g.at.x}
            cy={-g.at.y}
            r={g.diameter / 2}
            strokeWidth={1.6}
            vectorEffect='non-scaling-stroke'
          />
        </>
      ) : (
        <polyline points={line(g.pts)} strokeWidth={1.6} vectorEffect='non-scaling-stroke' />
      )}
      <circle cx={g.at.x} cy={-g.at.y} r={1.5 * unit} stroke='none' fill={color} />
    </g>
  );
}

export const line = (points: readonly ShirtPoint[]) =>
  points.map((p) => p.x + ',' + -p.y).join(' ');
export const sewingDash = '5 3';
export function AllowanceBand({
  cut,
  sewing,
}: {
  cut: readonly ShirtPoint[];
  sewing: readonly ShirtPoint[];
}) {
  if (cut.length < 3 || sewing.length < 3) return null;
  return (
    <path
      data-cad-zero-connect-seam-allowance=''
      pointerEvents='none'
      fill={SHEET_INK.mut}
      fillOpacity={0.26}
      fillRule='evenodd'
      stroke='none'
      d={'M ' + line(cut) + ' Z M ' + line(sewing) + ' Z'}
    />
  );
}
export const faded = (v: GradeDisplay, k: GradeLayer) => (v.layers[k] === 'background' ? 0.38 : 1);

export function gradeHit(
  view: GradeDisplay,
  key: GradeLayer,
  select: (event: PointerEvent<SVGGraphicsElement>) => void,
) {
  if (view.layers[key] !== 'pick' || view.frozen || view.bind || view.aligning) return;
  return (e: PointerEvent<SVGGraphicsElement>) => {
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.stopPropagation();
    if (key === 'cut') select(e);
    else tapOrInspect(e, () => select(e));
  };
}

function PrintDrawing({ view, g }: { view: GradeDisplay; g: GraphicView }) {
  const id = useId(),
    tile = id + '-tile';
  const { size, at, p, url } = g;
  const pick = gradeHit(view, 'graphics', () => view.onGraphic?.(size));
  const transform =
    'translate(' +
    at.x +
    ' ' +
    -at.y +
    ') rotate(' +
    -p.rotationDeg +
    ') scale(' +
    (p.flipX ? -1 : 1) +
    ' ' +
    (p.flipY ? -1 : 1) +
    ') translate(' +
    -p.widthMm / 2 +
    ' ' +
    -p.heightMm / 2 +
    ')';
  const d = [g.outline, ...g.holes].map((r) => 'M' + line(r) + 'Z').join(' ');
  const image = (
    <image
      href={url}
      x={0}
      y={0}
      width={p.widthMm}
      height={p.heightMm}
      preserveAspectRatio='none'
    />
  );
  return (
    <g
      data-grade-layer='graphics'
      data-grade-print={size}
      opacity={faded(view, 'graphics')}
      pointerEvents='none'
    >
      <defs>
        <clipPath id={id}>
          <path d={d} clipRule='evenodd' />
        </clipPath>
        {p.repeat && (
          <pattern
            id={tile}
            patternUnits='userSpaceOnUse'
            patternTransform={transform}
            width={p.widthMm}
            height={p.heightMm}
          >
            {image}
          </pattern>
        )}
      </defs>
      <g clipPath={'url(#' + id + ')'} opacity={view.active === size ? 0.86 : 0.42}>
        {p.repeat ? (
          <path d={d} fill={'url(#' + tile + ')'} fillRule='evenodd' />
        ) : (
          <g transform={transform}>{image}</g>
        )}
      </g>
      {(pick || (view.editingGraphic && size === view.active)) && (
        <polygon
          points={line(g.corners)}
          fill='none'
          stroke={view.color(size)}
          strokeDasharray='4 3'
          strokeWidth={1}
          vectorEffect='non-scaling-stroke'
        />
      )}
      {pick && (
        <polygon
          points={line(g.corners)}
          fill='none'
          stroke='transparent'
          strokeWidth={14}
          vectorEffect='non-scaling-stroke'
          pointerEvents='stroke'
          onPointerDown={pick}
          className='cursor-pointer'
        />
      )}
    </g>
  );
}
function FusingDrawing({ view, size }: { view: GradeDisplay; size: string }) {
  const sample = view.fusing?.rows.get(size);
  if (!sample || view.layers.fusing === 'off') return null;
  const path = sample.regions
    .flatMap((r) => [r.outer, ...r.holes])
    .map((points) => 'M ' + line(points) + ' Z')
    .join(' ');
  const pick = gradeHit(view, 'fusing', () =>
    view.onMark(size, 'FUSING · ' + (sample.areaMm2 / 100).toFixed(2) + ' cm²'),
  );
  return (
    <g
      data-grade-layer='fusing'
      data-grade-art-size={size}
      opacity={faded(view, 'fusing')}
      pointerEvents='none'
    >
      <path
        d={path}
        fill={view.color(size)}
        fillOpacity={size === view.active ? 0.12 : 0}
        fillRule='evenodd'
        stroke={view.color(size)}
        strokeDasharray='3 3'
        vectorEffect='non-scaling-stroke'
      />
      {pick && (
        <path
          d={path}
          fill='none'
          stroke='transparent'
          strokeWidth={12}
          pointerEvents='stroke'
          vectorEffect='non-scaling-stroke'
          className='cursor-pointer'
          onPointerDown={pick}
        />
      )}
    </g>
  );
}
export function Artwork({
  view,
  size,
  unit,
  grain,
}: {
  view: GradeDisplay;
  size: string;
  unit: number;
  grain?: { a: ShirtPoint; b: ShirtPoint };
}) {
  const art = view.artwork.get(size);
  const g = view.layers.graphics !== 'off' && view.graphics?.get(size);
  const print = g && <PrintDrawing view={view} g={g} />;
  const fusing = view.fusing && <FusingDrawing view={view} size={size} />;
  if (!art)
    return (
      <>
        {fusing}
        {print}
      </>
    );
  const f = art.features;
  const { sheet } = view.scene;
  function replaced(mark: object) {
    return (
      size === (sheet.projectSize ?? sheet.base) &&
      'authoredMarkId' in mark &&
      view.drawingChanges?.some((change) => change.id === mark.authoredMarkId)
    );
  }
  const glyphs = notchGlyphs(f?.notches ?? [], size === view.active ? unit : 0);
  const color = view.color(size);
  const stroke = 'var(--color-textColor)';
  function render(
    key: GradeLayer,
    id: number,
    mark: ReactNode,
    target: ReactNode,
    label = key.toUpperCase(),
  ) {
    if (view.layers[key] === 'off') return null;
    const pick = gradeHit(view, key, () =>
      view.onMark(
        size,
        label + ' ' + (id + 1),
        key === 'notches' || key === 'drills' || (key === 'internal' && label === 'INTERNAL')
          ? { kind: key, index: id }
          : undefined,
      ),
    );
    return (
      <g
        key={label + id}
        data-grade-layer={key}
        data-grade-art-size={size}
        opacity={faded(view, key) * (size === view.active ? 1 : 0.32)}
        fill='none'
        stroke={
          key === 'grain' || key === 'sewing'
            ? 'var(--color-labelColor)'
            : key === 'notches' && size === view.active
              ? 'var(--color-error)'
              : color
        }
        pointerEvents='none'
      >
        {mark}
        {pick && (
          <g
            onPointerDown={pick}
            pointerEvents='painted'
            className='cursor-pointer'
            stroke='transparent'
            strokeWidth={12}
          >
            {target}
          </g>
        )}
      </g>
    );
  }
  function path(
    key: GradeLayer,
    id: number,
    pts: readonly ShirtPoint[],
    dash?: string,
    closed = false,
    label?: string,
  ) {
    const points = line(closed && pts.length ? [...pts, pts[0]] : pts);
    const proposed = key === 'sewing' && view.allowanceLine === 'sewing' && size === view.active;
    const transform = key === 'notches' ? glyphs[id]?.transform : undefined;
    const prior =
      key === 'notches' &&
      size === view.active &&
      view.movingNotch &&
      f?.notches[id]?.markId === view.movingNotch;
    return render(
      key,
      id,
      <polyline
        data-grade-notch-id={key === 'notches' ? f?.notches[id]?.markId : undefined}
        opacity={prior ? 0.25 : undefined}
        transform={transform}
        points={points}
        stroke={
          key === 'notches'
            ? SHEET_INK.red
            : proposed
              ? 'var(--color-highlightColor)'
              : key === 'sewing'
                ? 'var(--color-textColor)'
                : color
        }
        strokeDasharray={proposed ? undefined : dash}
        strokeWidth={proposed || key === 'notches' ? 2 : 1.3}
        vectorEffect='non-scaling-stroke'
      />,
      <polyline transform={transform} points={points} vectorEffect='non-scaling-stroke' />,
      label,
    );
  }
  function dot(key: GradeLayer, id: number, p: ShirtPoint, text?: string) {
    const previewDrill = key === 'drills' && size === view.active && !!view.allowanceLine;
    return render(
      key,
      id,
      text ? (
        <text x={p.x} y={-p.y} fontSize={unit * 11} stroke='none' fill={stroke}>
          {text}
        </text>
      ) : (
        <circle
          cx={p.x}
          cy={-p.y}
          data-grade-internal-point={key === 'internal' ? size : undefined}
          r={
            (previewDrill
              ? 4
              : key === 'drills'
                ? 3
                : key === 'internal' && size === view.active
                  ? 3
                  : 1.5) * unit
          }
          strokeWidth={previewDrill ? 2 : undefined}
          fill={previewDrill ? 'var(--color-bgColor)' : key === 'drills' ? 'none' : stroke}
          vectorEffect='non-scaling-stroke'
        />
      ),
      text ? (
        <text x={p.x} y={-p.y} fontSize={unit * 11} fill='transparent' stroke='none'>
          {text}
        </text>
      ) : (
        <circle cx={p.x} cy={-p.y} r={10 * unit} stroke='none' fill='transparent' />
      ),
      text ?? (key === 'internal' ? 'MARK' : undefined),
    );
  }
  // Scale the visible mark about its original anchor. Keep the underlying DXF segment unchanged.
  return (
    <>
      {fusing}
      {print}
      {art.sewing &&
        (size === view.active || view.layers.sewing === 'pick') &&
        path('sewing', 0, art.sewing, sewingDash, true)}
      {f?.internal.map(
        (m, i) =>
          !replaced(m) && !art.fastenerMarks?.has(m) && path('internal', i, m.pts, '2 3', m.closed),
      )}
      {f?.fold && path('internal', 0, [f.fold.a, f.fold.b], '7 3 2 3', false, 'FOLD')}
      {f?.savedFoldAxes?.map((m, i) =>
        path('internal', i + 1, [m.a, m.b], '7 3 2 3', false, 'FOLD'),
      )}
      {f?.pointMarks?.map((m, i) => !replaced(m) && dot('internal', i, m.at))}
      {f?.drills.map(
        (m, i) =>
          !replaced(m) &&
          !art.fastenerMarks?.has(m) &&
          !art.hardware?.some((g) => g.station.match?.index === i) &&
          dot('drills', i, m.at),
      )}
      {view.layers.fasteners !== 'off' &&
        art.hardware?.map((g) => {
          const pick = gradeHit(view, 'fasteners', () => view.onFastener?.(size, g.id, g.side));
          return (
            <g
              key={g.id + g.side}
              data-grade-layer='fasteners'
              data-grade-art-size={size}
              opacity={faded(view, 'fasteners')}
            >
              <HardwareDrawing glyph={g} color={color} unit={unit} />
              {pick && (
                <circle
                  cx={g.at.x}
                  cy={-g.at.y}
                  r={Math.max(14 * unit, g.radius)}
                  fill='transparent'
                  pointerEvents='all'
                  className='cursor-pointer'
                  onPointerDown={pick}
                />
              )}
            </g>
          );
        })}
      {f?.notches.map((m, i) => path('notches', i, m.seg))}
      {f?.textMarks?.map(
        (m, i) =>
          !('generatedLandmarkLabel' in m) &&
          !replaced(m) &&
          dot(
            'text',
            i,
            'authoredMarkId' in m ? { x: m.at.x + 7 * unit, y: m.at.y + 6 * unit } : m.at,
            m.text,
          ),
      )}
      {grain &&
        render(
          'grain',
          0,
          <>
            <polyline points={line([grain.a, grain.b])} vectorEffect='non-scaling-stroke' />
            <polyline
              points={grainlineArrow(grain.a, grain.b, unit)}
              vectorEffect='non-scaling-stroke'
            />
            {!f?.grainDirected && (
              <polyline
                points={grainlineArrow(grain.b, grain.a, unit)}
                vectorEffect='non-scaling-stroke'
              />
            )}
          </>,
          <polyline points={line([grain.a, grain.b])} vectorEffect='non-scaling-stroke' />,
        )}
    </>
  );
}
