import { grainSymbol, grainHint } from './grain-symbol';
import { LineHints, type HintLine, type HintComparison } from './line-hints';
import { useLayoutEffect, useRef, useState } from 'react';
import {
  cadTableNotchGroupAnchors,
  cadTableNotchSegments,
  scaleCadTableNotch,
} from '../vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-notch-display-v1';
import { CadTablePieceFeatureMarks } from '../vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-feature-marks-v1';
import type { CadTablePieceFeatureLayer } from '../vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-features-v1';
import type { ShirtFixture, ShirtPoint, GradeArtwork } from '../fixture';
import { shirtConstructionFeatures, shirtStitchingContour } from '../sewing';
import { HardwareDrawing, line, AllowanceBand, sewingDash } from './artwork';
import { sourceHardware } from './hardware';
import { notchLabel } from './notch-glyphs';

// Work in the same millimetres and Y-up coordinates as the main pattern table.
// A caller can rotate this group together with the cut; marks stay on their piece.
export function previewCut(fixture: ShirtFixture, id: string) {
  const piece = fixture.tableProjection.pieces.find((p) => p.pieceId === id);
  if (!piece) return;
  const f = shirtConstructionFeatures(fixture, id);
  const cut =
    fixture.authoredDartCuts?.get(id) ??
    fixture.finishingCuts?.get(id) ??
    fixture.authoredHemShells?.get(id) ??
    f?.seamAllowance?.cut ??
    piece.contours.find((c) => c.role === 'cut-boundary')?.vertices.map((v) => v.pointMm);
  if (!cut || cut.length < 3) return;
  return { piece, cut, f };
}

export function piecePreview(fixture: ShirtFixture, id: string) {
  const outline = previewCut(fixture, id);
  if (!outline) return;
  const { piece, cut, f } = outline;
  const sewing = shirtStitchingContour(fixture, id);
  const holes = piece.contours
    .filter((c) => c.role === 'hole')
    .map((c) => c.vertices.map((v) => v.pointMm));
  return {
    ...preparePreview(
      id,
      cut,
      { features: f, sewing, ...sourceHardware(fixture, id, fixture.projection.sizeToken) },
      holes,
    ),
    owner:
      (fixture.pieceDisplayNames.get(id) ?? fixture.panelLayout?.labels?.[id] ?? id) +
      ' · ' +
      fixture.projection.sizeToken,
  };
}

export function preparePreview(
  id: string,
  cut: readonly ShirtPoint[],
  art?: GradeArtwork,
  holes: readonly (readonly ShirtPoint[])[] = [],
) {
  const { hardware = [], fastenerMarks, features: f, sewing } = art ?? {};
  // A graded DXF can supply the verified sewing ring separately from the native features.
  const allowance =
    f?.seamAllowance ??
    (f?.notches.some((n) => n.reviewedStation || n.authoredGroup)
      ? { cutPathId: 1, sewingPathId: 14 }
      : undefined);
  const features = f && {
    ...f,
    seamAllowance:
      allowance && sewing ? { ...allowance, cut: [...cut], sewing: [...sewing] } : undefined,
    drills: f.drills.filter(
      (d, i) => !fastenerMarks?.has(d) && !hardware.some((g) => g.station.match?.index === i),
    ),
    internal: f.internal.filter((m) => !fastenerMarks?.has(m)),
  };
  return { id, cut, sewing, holes, features, hardware };
}
type Drawing = ReturnType<typeof preparePreview> & { owner?: string };
// A view only. Keep the actual cut for export and 3D, and move each visible
// notch with the same station rules as the CAD table (including V groups).
export function stitchingPreview(drawing: Drawing): Drawing | undefined {
  const { cut, sewing, features } = drawing;
  if (
    !sewing ||
    sewing.length < 3 ||
    sewing.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))
  )
    return;
  const groups = cadTableNotchGroupAnchors(features?.notches ?? []);
  const allowance = { cutPathId: 1, sewingPathId: 14, cut: [...cut], sewing: [...sewing] };
  const notches = features?.notches.map((mark) => {
    const group = mark.authoredGroup && groups.get(mark.authoredGroup.groupId);
    const [visible] = cadTableNotchSegments(mark.seg, allowance, false, group?.anchor, mark);
    const seg: typeof mark.seg = [...visible.segment];
    return { ...mark, seg, at: seg[0] };
  });
  return {
    ...drawing,
    cut: sewing,
    sewing: undefined,
    features: features && { ...features, seamAllowance: undefined, notches: notches ?? [] },
  };
}
const hidden = new Set<CadTablePieceFeatureLayer>(['pieceLabel', 'materialLabel', 'seamAllowance']);
const referenceHidden = new Set<CadTablePieceFeatureLayer>([...hidden, 'grain']);
// Use CAD notch sizes and both edges of an allowance but leave hit testing to the piece.
const notchDisplay = { showAllowance: true, resolveId: () => '', onSelect: () => {} };

// Match CadTablePieceFeatureMarks' 10 px ticks on both sides of the
// allowance. Only scale the hit target, never the measured path.
function previewTargets(boundaries: HintLine[], features: Drawing['features'], unit: number) {
  const lines = boundaries.filter((line) => !line.target);
  if (!features?.notches.length) return lines;
  const groups = cadTableNotchGroupAnchors(features.notches);
  const readings = new Map(boundaries.map((line) => [line.target, line]));
  for (const mark of features.notches) {
    const [a, b] = mark.seg;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (!length) continue;
    const group = mark.authoredGroup && groups.get(mark.authoredGroup.groupId);
    const anchor = group?.anchor ?? a;
    const scale = (10 * unit) / (group?.strokeLength ?? length);
    const reading = readings.get(mark.seg);
    const paths = cadTableNotchSegments(mark.seg, features.seamAllowance, true, anchor, mark);
    for (const { segment } of paths) {
      const points = scaleCadTableNotch(segment, scale, {
        x: anchor.x + segment[0].x - a.x,
        y: anchor.y + segment[0].y - a.y,
      });
      lines.push(
        reading
          ? { ...reading, target: points }
          : {
              label: mark.authoredGroup
                ? notchLabel(mark.authoredGroup.shape) + ' stroke'
                : 'Notch',
              points,
              lengthMm: length,
              priority: 1,
            },
      );
    }
  }
  return lines;
}

export function PiecePreview({
  drawing,
  active = false,
  owner,
  boundaries,
  comparison,
  layer,
  stitchOnly = false,
}: {
  drawing: Drawing;
  layer?: 'reference' | 'active';
  stitchOnly?: boolean;
  active?: boolean;
  owner?: string;
  boundaries?: HintLine[];
  comparison?: HintComparison;
}) {
  const ref = useRef<SVGGElement>(null);
  const [unit, setUnit] = useState(1);
  useLayoutEffect(() => {
    const group = ref.current;
    const svg = group?.ownerSVGElement;
    if (!group || !svg) return;
    function update() {
      const m = group?.getScreenCTM();
      const scale = m && Math.hypot(m.a, m.b);
      if (scale) setUnit(1 / scale);
    }
    update();
    const resize = new ResizeObserver(update);
    resize.observe(svg);
    const box = new MutationObserver(update);
    box.observe(svg, { attributes: true, attributeFilter: ['viewBox'] });
    return () => {
      resize.disconnect();
      box.disconnect();
    };
  }, [drawing]);
  const { cut, sewing, holes, features, hardware } = drawing;
  const grain = layer === 'reference' ? undefined : grainSymbol(features?.grain, cut);
  return (
    <g ref={ref} data-pattern-preview={drawing.id}>
      <LineHints
        owner={owner ?? drawing.owner ?? drawing.id}
        comparison={comparison}
        lines={[
          ...previewTargets(
            boundaries?.length
              ? boundaries
              : [
                  { label: 'Cut', points: cut, ring: true },
                  ...(sewing ? [{ label: 'Stitching', points: sewing, ring: true }] : []),
                ],
            features,
            unit,
          ),
          ...holes.map((points) => ({ label: 'Cutout', points, ring: true })),
          ...(features?.internal ?? []).map((m) => ({
            label: 'Internal line',
            points: m.pts,
            ring: m.closed,
          })),
          ...(features?.fold
            ? [{ label: 'Fold', points: [features.fold.a, features.fold.b] }]
            : []),
          ...(grain ? [grainHint(grain, features?.grain)] : []),
        ]}
      />
      <polygon
        data-cut-line={stitchOnly ? undefined : ''}
        data-sewing-line={stitchOnly ? '' : undefined}
        data-outline=''
        strokeDasharray={layer === 'reference' ? '6 4' : undefined}
        points={line(cut)}
        fill='currentColor'
        fillOpacity={layer ? 0 : active ? 0.035 : 0.018}
        className={layer === 'active' || active ? 'text-highlightColor' : 'text-textColor'}
        stroke='currentColor'
        strokeWidth={layer ? 1.65 : active ? 1.5 : 1.2}
        vectorEffect='non-scaling-stroke'
      />
      {sewing && !layer && <AllowanceBand cut={cut} sewing={sewing} />}
      {holes.map((h, i) => (
        <path
          key={i}
          d={'M ' + line(h) + ' Z'}
          className='fill-bgColor'
          stroke='currentColor'
          vectorEffect='non-scaling-stroke'
        />
      ))}
      {sewing && (
        <path
          data-sewing-line=''
          d={'M ' + line(sewing) + ' Z'}
          fill='none'
          stroke='currentColor'
          opacity={0.75}
          strokeDasharray={sewingDash}
          vectorEffect='non-scaling-stroke'
        />
      )}
      {features && (
        <CadTablePieceFeatureMarks
          features={
            grain && grain !== features.grain && features.grain
              ? { ...features, grain: { ...features.grain, ...grain } }
              : features
          }
          materialRings={[cut]}
          hiddenLayers={layer === 'reference' ? referenceHidden : hidden}
          notchDisplay={notchDisplay}
          unit={unit}
        />
      )}
      {hardware.map((g) => (
        <HardwareDrawing key={g.id + g.side} glyph={g} color='currentColor' unit={unit} />
      ))}
    </g>
  );
}
