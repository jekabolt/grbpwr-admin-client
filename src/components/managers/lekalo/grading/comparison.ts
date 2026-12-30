import { seamChains } from '../seam-chain';
import type { ShirtFixture, ShirtSeam } from '../fixture';
import type { WorkspacePatternGeometry } from '../workspace-pieces';
import { localFittingCuts } from './fitting';
import { sameGradeOutline } from './document';
import type { GradeScene } from './view';
import { gradeRun, gridLabel } from './height-grid';
import type { MeasureCheck } from './measurement';
import { matchRuleRing, matchAssemblyRing } from './rul';

export type FitEntry = {
  size: string;
  fixture: ShirtFixture;
  issue?: string;
  document?: import('./seam-offset').SizeDocument;
  independent?: boolean;
};
export type LoadGradeSize = (size: string) => Promise<FitEntry>;
export type FitAssignment = { bySize: boolean; assigned: Map<string, number> };
export type FitVisit = {
  allowance?: boolean;
  alignment?: { key: string; by: import('./paper-registration').Registration };
  paper?: { key: string; view: import('./fit-paper').PaperView };
  pieceWidth?: boolean;
  mannequins: FitAssignment;
  display?: 'garment' | 'pattern' | 'strain';
  sequential?: boolean;
  versions?: boolean;
  pair: [string, string];
  piece: string;
  view: Orbit;
  solo?: number;
  seam?: string;
  review?: string;
  pom: string;
};
export type FitFocus = {
  range?: { options: ReturnType<typeof fittingChoices>; load: LoadGradeSize };
  visit?: FitVisit;
  remember?: (visit: FitVisit) => void;
  piece: string;
  review?: {
    resolve: (
      size: string,
      seam: ShirtSeam,
      piece: string,
    ) => { open: () => void } | { issue: string };
  };
  pom?: string;
  cut?: { label: string; sizes: ReadonlyMap<string, MeasureCheck['cut']> };
};

// The assembled cut may have extra vertices. Resolve by operation and ordered
// sides, never by display name, closest vertex or the initially selected piece.
export function fittingRoute(
  fixture: Pick<ShirtFixture, 'seams'>,
  seam: ShirtSeam,
  preferred: string,
) {
  const shape = (item: ShirtSeam) => seamChains(item).map((chain) => chain.map((s) => s.pieceId));
  const chains = shape(seam);
  const hits = fixture.seams.filter(
    (s) =>
      s.id === seam.id &&
      !s.id.startsWith('layer:') &&
      s.direction === seam.direction &&
      JSON.stringify(shape(s)) === JSON.stringify(chains),
  );
  if (hits.length !== 1) return [];
  const pieces = [...new Set(chains.flat())];
  return pieces.includes(preferred)
    ? [preferred, ...pieces.filter((id) => id !== preferred)]
    : pieces;
}

export function fittingSpan(entry: FitEntry, focus: FitFocus) {
  const span = focus.cut?.sizes.get(entry.size);
  if (!span || entry.issue || entry.fixture.projection.sizeToken !== entry.size) return;
  const piece = entry.fixture.pieces.find((p) => p.pieceId === focus.piece);
  if (!piece) return;
  const ring = piece.contours[0].vertices.map((v) => v.pointMm);
  const indices =
    matchRuleRing(span.outline, ring) ??
    (piece.nativeIndices && matchAssemblyRing(span.outline, ring, piece.nativeIndices));
  if (!indices) return;
  // The assembly may have extra seam vertices, a different origin, or
  // reversed winding. Only project a length from a verified whole cut.
  const offset = ring[indices[0]],
    origin = span.outline[0];
  return {
    mm: span.mm,
    points: span.points.map((p) => ({
      x: p.x - origin.x + offset.x,
      y: p.y - origin.y + offset.y,
    })),
  };
}
export type CompareGrading = (
  from: string,
  to: string,
  focus: FitFocus,
  signal: AbortSignal,
) => Promise<void>;

// Keep the worksheet label distinct from the original assembly size.
// In particular, a new height never reuses the body of the primary row.
export function fittingChoices(scene: GradeScene, active: string, sourceSizes: readonly string[]) {
  const { sheet } = scene;
  return gradeRun(scene.series, active).keys.flatMap((key) => {
    if (!key || !scene.rows.has(key) || sheet.heightGrid?.cells.some((c) => c.key === key))
      return [];
    const source = sheet.rows.find((row) => row.size === key)?.sourceSize ?? key;
    if (!sourceSizes.includes(source) || sheet.omitted?.includes(source)) return [];
    return [{ key, source, label: gridLabel(sheet, key) }];
  });
}

// Seam stations can introduce extra vertices in an assembled pattern.
// Compare the recorded input to the live grade, not array positions on the
// remeshed garment. A stale size stays selectable for diagnosis only.
export function fittingIssue(
  owner: ShirtFixture,
  state: WorkspacePatternGeometry,
  size: string,
  assembled: ShirtFixture,
  local: WorkspacePatternGeometry,
) {
  if (assembled.projection.sizeToken !== size) return 'This assembly belongs to a different size.';
  if (size === owner.projection.sizeToken)
    return assembled === owner ? undefined : 'The working pattern changed.';
  const exceptions = localFittingCuts(assembled, local);
  if (exceptions.length) return 'Review independent cuts on ' + exceptions.join(', ') + '.';
  const recorded = assembled.gradingOrigin;
  if (recorded && recorded.base !== owner.projection.sizeToken) return 'The grading base changed.';
  const matches = (geometry?: WorkspacePatternGeometry) =>
    geometry?.grading?.seamMatches?.filter((m) => m.size === size) ?? [];
  if (JSON.stringify(matches(state)) !== JSON.stringify(matches(recorded?.geometry)))
    return 'Seam matches changed. Reload the size range.';
  const inputs = recorded?.geometry.grading?.sheets ?? [];
  const sheets = state.grading?.sheets ?? [];
  for (const id of new Set([...inputs, ...sheets].map((s) => s.pieceId))) {
    const active = sheets.find((s) => s.pieceId === id);
    const old = inputs.find((s) => s.pieceId === id);
    const row = active?.rows.find((r) => (r.sourceSize ?? r.size) === size);
    const prior = old?.rows.find((r) => (r.sourceSize ?? r.size) === size);
    const name = owner.pieceDisplayNames.get(id) ?? id;
    if (
      state.removed.includes(id) ||
      active?.omitted?.includes(size) ||
      active?.constant?.missing.includes(size)
    )
      return 'Missing ' + name + ' for this size.';
    if (
      !sameGradeOutline(row?.override, prior?.override) ||
      (row?.override && !sameGradeOutline(row.original, prior?.original))
    )
      return 'The cut changed on ' + name + '. Reload the size range.';
    if (row?.override && !assembled.pieces.some((p) => p.pieceId === id))
      return 'Missing graded piece ' + name + '.';
    if (row?.facing || row?.allowance || row?.fusing)
      return 'Review the graded construction of ' + name + ' before fitting.';
    if (active?.constant || state.pieces.some((p) => p.id === id))
      return 'No verified assembly for ' + name + ' in this size.';
  }
}

export function pairedSizes(sizes: readonly FitEntry[], first?: string, second?: string) {
  const a = sizes.find((s) => s.size === first) ?? sizes[0];
  const b =
    sizes.find((s) => s.size === second && s !== a) ?? [...sizes].reverse().find((s) => s !== a);
  return a && b ? [a, b] : [];
}

// Use the taller mesh for both cameras. Height is relative to each body's
// own floor, independent of how its mesh was translated on import.
export function fittingHeight(bodies: readonly Float32Array[]) {
  let height = 0;
  for (const vertices of new Set(bodies)) {
    let bottom = Infinity,
      top = -Infinity;
    for (let i = 1; i < vertices.length; i += 3) {
      bottom = Math.min(bottom, vertices[i]);
      top = Math.max(top, vertices[i]);
    }
    if (!Number.isFinite(top - bottom) || top <= bottom) return;
    height = Math.max(height, top - bottom);
  }
  return height || undefined;
}

export type Orbit = { yaw: number; pitch: number; zoom: number };
export function moveOrbit(view: Orbit, dx: number, dy: number, ratio = 1): Orbit {
  return {
    yaw: view.yaw - dx * 0.01,
    pitch: Math.max(-1.25, Math.min(1.25, view.pitch + dy * 0.01)),
    zoom: Math.max(0.7, Math.min(4, view.zoom * ratio)),
  };
}
