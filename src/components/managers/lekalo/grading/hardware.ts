import { dist, distanceToPolyline, pointInRing } from 'lib/grade-map/geom';
import { segIntersect } from 'lib/pattern-import/pieces/geom';
import type { ShirtFixture, ShirtPoint, GradeArtwork } from '../fixture';
import {
  buttonholeLengthMm,
  buttonholeOutline,
  canonicalPlacketMarks,
  effectiveShirtFasteners,
  fastenerPoint,
  type ShirtFastener,
} from '../fasteners';
import { placketButtonRow } from '../button-row-layout';
import {
  gradeFastenerSchema,
  gradingSchema,
  saveGradeSheet,
  sameGradeOutline,
  type GradeFastener,
} from './document';
import { readPieceGrading, type PieceGrading } from './operations';
import type { WorkspacePatternGeometry } from '../workspace-pieces';
import { gradeNumber } from './rules';

export const sides = ['a', 'b'] as const;
export type Side = (typeof sides)[number];
type Station = GradeFastener[Side];
type Ring = readonly ShirtPoint[];
type Shape = GradeFastener['shape'];
export const sideTitle = (s: Side) => (s === 'a' ? 'BUTTON' : 'HOLE');
export const center = (s: Station) => ({ x: s.origin.x + s.offset.x, y: s.origin.y + s.offset.y });
export const belongs = (s: Station, id: string, size: string) =>
  s.pieceId === id && s.size === size;
export function physicalShape(pair: ShirtFastener): GradeFastener['original'] {
  return {
    diameter: pair.diameterMm,
    angle: pair.holeAngle,
    length: buttonholeLengthMm(pair),
    under: pair.finish?.underbutton?.diameterMm ?? 0,
    hole: pair.finish?.hole ?? 'straight',
  };
}
export function geometry(rule: GradeFastener, side: Side) {
  const at = center(rule[side]);
  const { angle, length, hole, diameter } = rule.shape;
  const radius = side === 'a' ? Math.max(diameter, rule.original.under) / 2 : 0;
  const pts = side === 'b' ? buttonholeOutline(hole, length, angle, at) : [at];
  return { at, pts, radius, side, station: rule[side], id: rule.id, diameter };
}
export type HardwareGlyph = ReturnType<typeof geometry>;
function crossed(a: Ring, b: Ring) {
  return a.some(
    (q, i) => i > 0 && b.some((p, j) => j > 0 && segIntersect(a[i - 1], q, b[j - 1], p)),
  );
}
export function clearance(g: HardwareGlyph, cut: Ring) {
  const { pts, radius, at, side } = g;
  const rim = [...cut, cut[0]];
  const gap =
    Math.min(
      ...pts.map((q) => distanceToPolyline(q, cut, true)),
      ...cut.map((q) => distanceToPolyline(q, pts, false)),
    ) - radius;
  if (
    !pointInRing(at, cut) ||
    !pts.every((q) => pointInRing(q, cut)) ||
    gap < 1e-6 ||
    crossed(pts, rim)
  )
    throw new Error(
      sideTitle(side) + ' crosses the cut on ' + g.station.pieceId + ' / ' + g.station.size + '.',
    );
  return gap;
}
function collision(x: HardwareGlyph, y: HardwareGlyph) {
  if (!belongs(x.station, y.station.pieceId, y.station.size)) return false;
  const a = x.pts,
    b = y.pts;
  return (
    crossed(a, b) ||
    a.some((p) => distanceToPolyline(p, b, false) <= x.radius + y.radius + 1e-6) ||
    b.some((q) => distanceToPolyline(q, a, false) <= x.radius + y.radius + 1e-6) ||
    (a.length > 2 && pointInRing(y.at, a)) ||
    (b.length > 2 && pointInRing(x.at, b))
  );
}
export function checkHardwareCut(
  state: WorkspacePatternGeometry,
  id: string,
  size: string,
  cut: Ring,
) {
  for (const f of state.grading?.fasteners ?? [])
    for (const side of sides) if (belongs(f[side], id, size)) clearance(geometry(f, side), cut);
}
// Also protect a partner changed by mirroring and edits outside the grading panel.
export function checkChangedHardwareCuts(
  previous: ShirtFixture,
  updated: ShirtFixture,
  state: WorkspacePatternGeometry,
) {
  for (const f of state.grading?.fasteners ?? []) {
    for (const side of sides) {
      const { pieceId, size } = f[side];
      const before = previous.gradeContours.get(pieceId)?.get(size);
      const after = updated.gradeContours.get(pieceId)?.get(size);
      if (sameGradeOutline(before, after)) continue;
      if (!after)
        throw new Error('Remove the fastener rule before removing ' + pieceId + ' / ' + size + '.');
      clearance(geometry(f, side), after);
    }
  }
}
function drillWitness(art: GradeArtwork | undefined, index: number): NonNullable<Station['match']> {
  const drill = art?.features?.drills[index];
  if (!drill) throw new Error('Review the matching drill.');
  return { index, at: drill.at, diameter: drill.sizeMm, form: drill.form };
}
function verifyOrigin(fixture: ShirtFixture, pair: ShirtFastener | undefined, rule: GradeFastener) {
  const shape = pair && physicalShape(pair);
  if (
    !pair ||
    !shape ||
    sides.some(
      (side) =>
        pair[side].pieceId !== rule[side].pieceId ||
        dist(fastenerPoint(fixture, pair[side]), rule[side].origin) > 1e-6,
    ) ||
    (Object.keys(shape) as (keyof typeof shape)[]).some((k) => shape[k] !== rule.original[k])
  )
    throw new Error('Source fastener changed. Remove its old rule before matching again.');
}
function checkStation(model: PieceGrading, s: Station, writing: boolean) {
  const { pieceId: id, size, match } = s;
  const piece = model.fixture.pieces.find((p) => p.pieceId === id);
  const other =
    id === model.sheet.pieceId ? model : readPieceGrading(model.fixture, model.workspace, id);
  if (!piece || other.sheet.constant || !other.rings.has(size) || other.stale.has(size))
    throw new Error('Review ' + id + ' / ' + size + '.');
  if (
    writing &&
    (other.sheet.base === size ||
      other.sheet.locked.includes(size) ||
      other.sheet.projectSize === size)
  )
    throw new Error('Protected fastener on ' + id + ' / ' + size + '.');
  if (
    piece.contours.length > 1 ||
    model.fixture.tableProjection.pieces
      .find((p) => p.pieceId === id)
      ?.contours.some((c) => c.role === 'hole')
  )
    throw new Error('Review the graded cut-outs on ' + id + '.');
  if (match) {
    const d = drillWitness(model.fixture.gradeArtwork?.get(id)?.get(size), match.index);
    if (dist(d.at, match.at) > 1e-6 || d.form !== match.form || d.diameter !== match.diameter)
      throw new Error('Target drill changed. Review the match.');
  }
  return other;
}
function project(
  model: PieceGrading,
  rule: GradeFastener,
  others: GradeFastener[],
  write: boolean,
) {
  const station = (side: Side) => {
    const s = rule[side];
    const other = checkStation(model, s, write);
    const cut = other.rings.get(s.size)!.outline;
    const glyph = geometry(rule, side);
    const gap = clearance(glyph, cut);
    for (const f of others)
      for (const peer of sides) {
        if (collision(glyph, geometry(f, peer)))
          throw new Error(sideTitle(side) + ' overlaps another fastener.');
      }
    return { other, cut, glyph, gap };
  };
  const a = station('a'),
    b = station('b');
  if (collision(a.glyph, b.glyph)) throw new Error('The button overlaps its hole.');
  return { a, b };
}
export function gradeHardware(
  model: PieceGrading,
  fixture: ShirtFixture,
  pairs: readonly ShirtFastener[],
) {
  const glyphs: HardwareGlyph[] = [],
    errors: string[] = [];
  const all = model.workspace.grading?.fasteners ?? [];
  for (const f of all) {
    if (!sides.some((s) => f[s].pieceId === model.sheet.pieceId)) continue;
    try {
      verifyOrigin(
        fixture,
        pairs.find((p) => p.id === f.id),
        f,
      );
      const result = project(
        model,
        f,
        all.filter((x) => x !== f),
        false,
      );
      for (const side of sides)
        if (f[side].pieceId === model.sheet.pieceId) glyphs.push(result[side].glyph);
    } catch (e) {
      errors.push(f.id + ' · ' + (e instanceof Error ? e.message : String(e)));
    }
  }
  return { glyphs, errors };
}
export function pieceFasteners(fixture: ShirtFixture, id: string) {
  return effectiveShirtFasteners(fixture).filter((p) =>
    sides.some((side) => p[side].pieceId === id),
  );
}
export function sourceHardware(fixture: ShirtFixture, id: string, size: string) {
  const pairs = pieceFasteners(fixture, id);
  const fastenerMarks = new Set<object>(fixture.projectedFastenerMarks);
  if (pairs.length) for (const m of canonicalPlacketMarks(fixture, id)) fastenerMarks.add(m);
  const hardware = pairs.flatMap((p) => {
    const shape = physicalShape(p);
    const station = (side: Side) => ({
      pieceId: p[side].pieceId,
      size,
      origin: fastenerPoint(fixture, p[side]),
      offset: { x: 0, y: 0 },
    });
    const rule = { id: p.id, original: shape, shape, a: station('a'), b: station('b') };
    return sides.filter((s) => p[s].pieceId === id).map((s) => geometry(rule, s));
  });
  return { fastenerMarks, hardware };
}
export function withHardware(
  artwork: ReadonlyMap<string, GradeArtwork>,
  saved: HardwareGlyph[],
  preview?: ReturnType<typeof hardwareDraft>,
  id?: string,
) {
  const next = new Map(artwork);
  const pending = preview
    ? preview.items
        .flatMap((item) => sides.map((s) => item[s].glyph))
        .filter((g) => g.station.pieceId === id)
    : [];
  for (const glyph of [
    ...saved.filter(
      (g) => !pending.some((p) => p.id === g.id && p.station.size === g.station.size),
    ),
    ...pending,
  ]) {
    const row = next.get(glyph.station.size);
    next.set(glyph.station.size, { ...row, hardware: [...(row?.hardware ?? []), glyph] });
  }
  return next;
}
export function pairedRule(model: PieceGrading, size: string, id: string) {
  return model.workspace.grading?.fasteners?.find(
    (f) => f.id === id && sides.some((side) => belongs(f[side], model.sheet.pieceId, size)),
  );
}
type Fields = { x: string; y: string; match: string };
export type HardwareEntry = {
  model: PieceGrading;
  size: string;
  id: string;
  side: Side;
  coupled: boolean;
  rail?: boolean;
  step?: string;
  diameter: string;
  angle: string;
  length: string;
  hole: Shape['hole'];
  a: Fields;
  b: Fields;
};
export function openHardware(
  model: PieceGrading,
  size: string,
  pair: ShirtFastener | undefined,
  id: string,
): HardwareEntry {
  const prior = pairedRule(model, size, id);
  const shape = prior?.shape ?? (pair && physicalShape(pair));
  if (!shape) throw new Error('Select a fastener.');
  const fields = (side: Side) => {
    const s = prior?.[side];
    return {
      x: String(s?.offset.x ?? 0),
      y: String(s?.offset.y ?? 0),
      match: s ? (s.match ? String(s.match.index) : 'add') : '',
    };
  };
  const a = fields('a'),
    b = fields('b');
  return {
    model,
    size,
    id,
    side: (prior ?? pair)!.a.pieceId === model.sheet.pieceId ? 'a' : 'b',
    coupled: a.x === b.x && a.y === b.y,
    a,
    b,
    diameter: String(shape.diameter),
    angle: Math.abs(shape.angle) < 1e-6 ? '0' : String(shape.angle),
    length: String(shape.length),
    hole: shape.hole,
  };
}
export function hardwareTarget(entry: HardwareEntry, pair: ShirtFastener, side: Side) {
  const { model, size, id } = entry;
  const prior = pairedRule(model, size, id);
  const pieceId = pair[side].pieceId;
  const targetSize = prior?.[side].size ?? size;
  const art = model.fixture.gradeArtwork?.get(pieceId)?.get(targetSize);
  return { pieceId, size: targetSize, art, drills: art?.features?.drills ?? [] };
}
function number(s: string) {
  const n = gradeNumber(s);
  if (n === undefined) throw new Error('Enter a number in mm.');
  return n;
}

function rowMetrics(fixture: ShirtFixture, rule: GradeFastener, others: GradeFastener[]) {
  const row = placketButtonRow(fixture);
  const index = row.findIndex((p) => p.id === rule.id);
  if (index < 0 || row.length < 2) return;
  const members = row.map((p) =>
    [rule, ...others].find(
      (f) => p.id === f.id && sides.every((s) => belongs(f[s], rule[s].pieceId, rule[s].size)),
    ),
  );
  const pitch = (side: Side) => {
    const first = fastenerPoint(fixture, row[0][side]),
      last = fastenerPoint(fixture, row.at(-1)![side]);
    const extent = dist(first, last);
    if (extent < 1e-6) throw new Error('Review the placket ends.');
    const along = (at: ShirtPoint) =>
      ((at.x - first.x) * (last.x - first.x) + (at.y - first.y) * (last.y - first.y)) / extent;
    const mm = along(center(rule[side]));
    const before = members.slice(0, index).reverse().find(Boolean);
    const after = members.slice(index + 1).find(Boolean);
    const prev = before && mm - along(center(before[side])),
      next = after && along(center(after[side])) - mm;
    if ((prev !== undefined && prev <= 0) || (next !== undefined && next <= 0))
      throw new Error('Check the placket order.');
    return { mm, prev, next };
  };
  const a = pitch('a'),
    b = pitch('b');
  return { a, b, alignment: b.mm - a.mm, count: members.filter(Boolean).length, total: row.length };
}

export function removeHardware(entry: HardwareEntry) {
  const { model, size, id } = entry;
  const prior = pairedRule(model, size, id);
  if (!prior) throw new Error('No fastener rule to remove.');
  for (const side of sides) {
    const station = prior[side];
    const sheet = model.workspace.grading?.sheets.find((s) => s.pieceId === station.pieceId);
    if (sheet?.locked.includes(station.size) || sheet?.base === station.size)
      throw new Error('Protected fastener on ' + station.pieceId + ' / ' + station.size + '.');
  }
  const state = model.workspace;
  const fasteners = state.grading!.fasteners!.filter((f) => f !== prior);
  return {
    ...state,
    grading: { ...state.grading!, fasteners: fasteners.length ? fasteners : undefined },
  };
}

function onePair(entry: HardwareEntry, fixture: ShirtFixture, pairs: readonly ShirtFastener[]) {
  const { model, size, id } = entry;
  const pair = pairs.find((p) => p.id === id);
  const prior = pairedRule(model, size, id);
  if (prior) {
    verifyOrigin(fixture, pair, prior);
    for (const side of sides) checkStation(model, prior[side], true);
  }
  if (
    !pair ||
    !sides.some((s) => pair[s].pieceId === model.sheet.pieceId) ||
    pairs.filter((p) => p.id === id).length !== 1
  )
    throw new Error('Review the source fastener.');
  const station = (side: Side): Station => {
    const { pieceId, size: targetSize, drills, art } = hardwareTarget(entry, pair, side);
    const { x, y, match } = entry[side];
    if (drills.length && !match) throw new Error('Match a drill or select Add on ' + pieceId + '.');
    return {
      pieceId,
      size: targetSize,
      origin: fastenerPoint(fixture, pair[side]),
      offset: { x: number(x), y: number(y) },
      match: match && match !== 'add' ? drillWitness(art, Number(match)) : undefined,
    };
  };
  const shape = {
    diameter: number(entry.diameter),
    angle: number(entry.angle),
    hole: entry.hole,
    length: number(entry.length),
  };
  if (shape.length < shape.diameter)
    throw new Error('The hole is shorter than the button diameter.');
  const parsed = gradeFastenerSchema.safeParse({
    id,
    shape,
    original: physicalShape(pair),
    a: station('a'),
    b: station('b'),
  });
  if (!parsed.success)
    throw new Error('Check diameter (3–60 mm), length (≤100 mm) and angle (±360°).');
  const rule = parsed.data;
  const others = model.workspace.grading?.fasteners?.filter((f) => f !== prior) ?? [];
  const result = project(model, rule, others, true);
  const row = rowMetrics(fixture, rule, others);
  let state = model.workspace;
  for (const s of sides) state = saveGradeSheet(state, result[s].other.sheet);
  const grading = gradingSchema.safeParse({ ...state.grading, fasteners: [...others, rule] });
  if (!grading.success)
    throw new Error('A mark or fastener is already assigned. Review both sizes.');
  return { ...result, rule, row, state: { ...state, grading: grading.data } };
}

// Project the whole placket into a new workspace value. A move of the
// selected pair translates the two rails independently. Explicit pitch
// fixes that pair and lays out its neighbours along the existing axes.
export function hardwareDraft(
  e: HardwareEntry,
  fixture: ShirtFixture,
  pairs: readonly ShirtFastener[],
) {
  if (!e.rail) {
    const item = onePair(e, fixture, pairs);
    return { ...item, items: [item] };
  }
  const rail = placketButtonRow(fixture);
  const pivot = rail.findIndex((p) => p.id === e.id);
  if (pivot < 0 || rail.length < 2) throw new Error('Review the placket pairs.');
  const { model, size } = e;
  const previous = rail.map((p) => pairedRule(model, size, p.id));
  const step = e.step?.trim() ? number(e.step) : undefined;
  if (step !== undefined && step <= 0) throw new Error('Enter a positive pitch in mm.');
  for (const [index, pair] of rail.entries()) {
    const old = previous[index];
    if (old) verifyOrigin(fixture, pair, old);
    if (
      sides.some(
        (s) =>
          pair[s].pieceId !== rail[pivot][s].pieceId ||
          (old?.[s].size ?? size) !== (previous[pivot]?.[s].size ?? size),
      )
    )
      throw new Error('Match the same pair of sizes along the row.');
  }
  let state: WorkspacePatternGeometry = model.workspace;
  if (state.grading)
    state = {
      ...state,
      grading: {
        ...state.grading,
        fasteners: state.grading.fasteners?.filter((r) => !previous.includes(r)),
      },
    };
  const items = rail.map((pair, index) => {
    const draft = index === pivot ? { ...e } : openHardware(model, size, pair, pair.id);
    for (const side of sides) {
      const start = fastenerPoint(fixture, rail[0][side]),
        end = fastenerPoint(fixture, rail.at(-1)![side]);
      const span = dist(start, end);
      if (span < 1e-6) throw new Error('Check the placket axis.');
      const q = fastenerPoint(fixture, pair[side]),
        anchor = fastenerPoint(fixture, rail[pivot][side]);
      const delta = (key: 'x' | 'y') => {
        const origin = number(e[side][key]);
        const prior = previous[index]?.[side].offset[key] ?? 0;
        const shift =
          step === undefined
            ? prior - (previous[pivot]?.[side].offset[key] ?? 0)
            : anchor[key] - q[key] + ((index - pivot) * step * (end[key] - start[key])) / span;
        return (origin + shift).toFixed(7);
      };
      draft[side] = { ...draft[side], x: delta('x'), y: delta('y') };
    }
    // Keep renamed side sizes while excluding the rest of the old row
    // from collision checks against partially moved geometry.
    const old = previous[index];
    if (old && state.grading)
      state = {
        ...state,
        grading: { ...state.grading, fasteners: [...(state.grading.fasteners ?? []), old] },
      };
    try {
      const item = onePair({ ...draft, model: { ...model, workspace: state } }, fixture, pairs);
      state = item.state;
      return item;
    } catch (error) {
      throw new Error(
        'Pair ' + (index + 1) + ' · ' + (error instanceof Error ? error.message : String(error)),
      );
    }
  });
  const selected = items[pivot];
  return {
    ...selected,
    items,
    state,
    row: rowMetrics(
      fixture,
      selected.rule,
      items.map((x) => x.rule),
    ),
  };
}
