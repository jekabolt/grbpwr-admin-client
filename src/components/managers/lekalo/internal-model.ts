import { syncStations } from './internal-pairs';
import { v4 as uuid } from 'uuid';
import { dist, pathOf } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint as Point } from './fixture';
import { shirtConstructionFeatures } from './sewing';
import {
  internalMarkModes,
  markPath,
  canLinkPatternMark,
  canReferencePatternLine,
  patternBindingDependsOn,
  patternReferences,
  patternMarkControls,
  maximumPatternMarkPoints,
  toPieceFraction,
  type PatternMark,
} from './pattern-marks';
import { assertInternalGeometry } from './internal-drawing';
import { ringSelfIntersects } from './vendor/lib/fusing-dxf/spline';
import { replacesCanonicalPlacket } from './fasteners';
import { sourceKeys } from './internal-source';
import { bind, closed, nearestStation, sub, times, vector, type Piece } from './internal-geometry';
import { pointLineBindingsSchema } from './point-line-binding';

export type Marks = readonly PatternMark[];
export type Item = { mark: PatternMark; name: string; source?: PatternMark; lock?: string };
export type Catalog = Map<string, Item>;
const modes: readonly string[] = [
  ...internalMarkModes,
  'drill',
  'topstitch-edge',
  'cut-fold',
  'grainline',
];
function lockReason(mark: PatternMark) {
  if (mark.linkedMirror) return 'Linked mirror · edit the source or release the link.';
  if (mark.internalRecipe?.kind === 'topstitch') return 'Edit the seam offset in Topstitch.';
  if (mark.internalRecipe?.kind === 'pleat') return 'Change the depth in Pleat.';
  if (mark.buttonRow) return 'Edit this row in Button stand.';
  if (mark.foldGuide || mark.clothFold || mark.foldAtSeam)
    return 'Use the fold tool for this construction.';
  if (mark.waistband || mark.reinforcement || mark.stitchFinish || mark.mode === 'topstitch-edge')
    return 'Edit the construction in Finishing.';
  if (!canLinkPatternMark(mark)) return 'Edit this object with its construction tool.';
}
export function sources(f: ShirtFixture, ids = new Map<string, string>()): Catalog {
  const result: Catalog = new Map();
  const placket = f.panelLayout?.buttonRow;
  const replaced = replacesCanonicalPlacket(f.authoredFasteners ?? []);
  for (const piece of f.pieces) {
    const id = piece.pieceId,
      features = shirtConstructionFeatures(f, id);
    if (!features) continue;
    for (const set of [features.internal, features.drills]) {
      const keys = sourceKeys(set);
      set.forEach((v, i) => {
        const internalSource = keys[i]!;
        const title = v.kind === 'drill' ? 'Drill' : v.label || (v.closed ? 'Shape' : 'Line');
        const name = title + ' · ' + (v.ranges.length ? 'DXF ' + v.ranges[0]!.path : '#' + (i + 1));
        const ps = v.kind === 'drill' ? [v.at] : v.pts;
        if (!ps.length) return;
        const ring = v.kind === 'internal' && v.closed;
        const nodes = ring && dist(ps[0]!, ps.at(-1)!) < 1e-6 ? ps.slice(0, -1) : ps;
        const mode = v.kind === 'drill' ? 'drill' : ring ? 'polygon' : 'line';
        const quad = v.kind === 'internal' && !ring ? v.authoredQuadratic : undefined;
        const pts = quad ? [quad[0], quad[2]] : nodes;
        const handle = (a: Point, b: Point) => vector(piece, times(sub(a, b), 2 / 3));
        const key = JSON.stringify([id, internalSource]);
        const stable = ids.get(key) ?? uuid();
        ids.set(key, stable);
        const mark: PatternMark = {
          id: stable,
          pieceId: id,
          internalSource,
          mode,
          points: pts.map((p) => toPieceFraction(piece, p)),
          drillDiameterMm: v.kind === 'drill' && v.sizeMm && v.sizeMm <= 50 ? v.sizeMm : undefined,
          beginsOnEdge: mode === 'line' ? true : undefined,
          tangentFractions: quad ? [handle(quad[1], quad[0]), null] : undefined,
          incomingTangentFractions: quad ? [null, handle(quad[2], quad[1])] : undefined,
        };
        const lock =
          replaced &&
          (placket?.button === id || placket?.hole === id) &&
          v.kind === 'drill' &&
          v.origin === 'detected' &&
          v.form === 'circle'
            ? 'Replaced by Button stand.'
            : pts.length > maximumPatternMarkPoints
              ? 'This source exceeds the editable node limit.'
              : pts.length < (ring ? 3 : mode === 'line' ? 2 : 1)
                ? 'Incomplete source geometry.'
                : v.kind === 'internal' &&
                    (v.authoredTurnAllowance ||
                      v.label?.startsWith('draft-cad:dart') ||
                      v.label?.startsWith('draft-cad:fish-eye'))
                  ? 'Edit the source allowance or dart.'
                  : undefined;
        result.set(key, { mark, name, source: mark, lock });
      });
    }
  }
  return result;
}
export function inventory(catalog: Catalog, marks: Marks, pieceId: string) {
  const used = new Set<string>();
  const items: Item[] = [];
  for (const item of catalog.values()) {
    if (item.mark.pieceId !== pieceId) continue;
    const override = marks.find(
      (m) => m.pieceId === pieceId && m.internalSource === item.mark.internalSource,
    );
    if (override) used.add(override.id);
    items.push({ ...item, mark: override ?? item.mark });
  }
  for (const mark of marks) {
    if (
      mark.pieceId !== pieceId ||
      used.has(mark.id) ||
      !modes.includes(mark.mode) ||
      (!mark.points.length && !mark.edges)
    )
      continue;
    const name =
      mark.internalRecipe?.kind ??
      (mark.stationPair?.kind === 'balance'
        ? 'Paired mark'
        : mark.guideline
          ? 'Guide'
          : mark.stitchMm
            ? 'Stitch'
            : mark.mode);
    items.push({
      mark,
      name: name + ' · ' + (items.length + 1),
      lock: mark.internalSource ? 'Original feature missing.' : lockReason(mark),
    });
  }
  return items;
}
export function put(marks: Marks, ...updates: PatternMark[]): Marks {
  const next = new Map(marks.map((m) => [m.id, m]));
  for (const m of updates) next.set(m.id, m);
  return [...next.values()];
}
export function dependants(marks: Marks, id: string) {
  return marks.filter((m) => m.id !== id && patternBindingDependsOn(marks, m.id, id));
}
export function internalFrame(f: ShirtFixture, marks: Marks): ShirtFixture {
  return { ...f, authoredPatternMarks: marks };
}
export function validateInternal(
  base: ShirtFixture,
  previous: Marks,
  next: Marks,
  linksOnly = false,
  moved?: ReadonlySet<string>,
) {
  next = syncStations(previous, next);
  const f = internalFrame(base, next);
  const old = new Map(previous.map((m) => [m.id, m]));
  const changed = new Set<string>();
  const byId = new Map(next.map((m) => [m.id, m]));
  const keys = new Set<string>();
  for (const m of next)
    if (m.internalSource) {
      const key = JSON.stringify([m.pieceId, m.internalSource]);
      if (keys.has(key)) throw Error('Two drawings replace the same source.');
      keys.add(key);
    }
  if (byId.size !== next.length) throw Error('Duplicate line identity.');
  for (const m of [...previous, ...next]) if (old.get(m.id) !== byId.get(m.id)) changed.add(m.id);
  if (moved)
    for (const m of next)
      if (moved.has(m.pieceId) && canLinkPatternMark(m) && !m.stitchFinish && !m.foldAtSeam)
        changed.add(m.id);
  const affected = new Set(changed);
  const references = new Map<string, string[]>();
  for (const m of next)
    for (const r of patternReferences(m)) {
      if (r.kind === 'mark') references.set(r.markId, [...(references.get(r.markId) ?? []), m.id]);
    }
  for (const id of affected) for (const child of references.get(id) ?? []) affected.add(child);
  const sourceIds = new Map<string, Set<string>>();
  for (const id of affected) {
    const m = byId.get(id);
    if (
      !m ||
      (linksOnly &&
        !m.internalRecipe &&
        !m.linkedMirror &&
        !m.internalSource &&
        !m.pointBindings?.length)
    )
      continue;
    if (m.internalSource) {
      if (!sourceIds.has(m.pieceId)) {
        const features = shirtConstructionFeatures(base, m.pieceId);
        sourceIds.set(
          m.pieceId,
          new Set(
            features ? [...sourceKeys(features.internal), ...sourceKeys(features.drills)] : [],
          ),
        );
      }
      if (!sourceIds.get(m.pieceId)!.has(m.internalSource))
        throw Error('Original DXF feature missing. Restore the source before applying.');
    }
    for (const r of patternReferences(m)) {
      if (r.kind === 'mark' && patternBindingDependsOn(next, r.markId, m.id))
        throw Error('This link would create a cycle.');
    }
    if (m.pointBindings?.length) {
      if (
        m.pointBindings.some(
          (b) =>
            !m.points[b.index] ||
            (b.direction &&
              (m.mode !== 'line' ||
                m.points.length !== 2 ||
                m.tangentFractions?.some(Boolean) ||
                m.incomingTangentFractions?.some(Boolean))),
        ) ||
        !canLinkPatternMark(m) ||
        !pointLineBindingsSchema.safeParse(m.pointBindings).success
      )
        throw Error('Invalid anchor distance or point.');

      if (patternMarkControls(f, m).results.some((r) => !r.geometry))
        throw Error(
          m.pointBindings.some((b) => b.level)
            ? 'The two guides must meet once at the requested height. Check the drop.'
            : 'An anchor is missing or beyond the end of its line. Adjust or release it first.',
        );
    }
    const path = markPath(f, m);
    if (m.linkedMirror && !path.length)
      throw Error('The mirror needs its source and one straight axis.');
    if (
      m.points.length > maximumPatternMarkPoints ||
      !path.length ||
      path.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))
    )
      throw Error('Invalid internal geometry.');
    if (
      m.mode !== 'drill' &&
      (!pathOf(path, false) || path.some((p, i) => i > 0 && dist(p, path[i - 1]!) < 1e-7))
    )
      throw Error('Two adjacent points coincide.');
    if (closed(m) && ringSelfIntersects(path.slice(0, -1)))
      throw Error('The shape crosses itself.');
    if (!m.guideline) assertInternalGeometry(f, m, path);
  }
  return next;
}
export function rowAlong(f: ShirtFixture, line: PatternMark, items: Item[]) {
  const path = markPath(f, line);
  if (!pathOf(path, false)) return [];
  return items
    .flatMap(({ mark, lock }) => {
      if (
        lock ||
        mark.mode !== 'drill' ||
        mark.placementKind === 'landmark' ||
        !canLinkPatternMark(mark)
      )
        return [];
      const ref = mark.pointBindings?.[0]?.reference;
      const linked = ref?.kind === 'mark' && ref.markId === line.id;
      const at = markPath(f, mark)[0];
      if (!at || (!linked && ref)) return [];
      const loc = nearestStation(path, at);
      return loc.d <= 0.05 || linked ? [{ mark, linked, ...loc }] : [];
    })
    .sort((a, b) => a.mm - b.mm);
}
export function bindRow(
  line: PatternMark,
  row: ReturnType<typeof rowAlong>,
  start: number,
  pitch: number,
  fromEnd = false,
) {
  if (!row.length || !Number.isFinite(start) || start < 0 || !Number.isFinite(pitch) || pitch <= 0)
    throw Error('Enter a non-negative start and a positive pitch.');
  return (fromEnd ? [...row].reverse() : row).map(({ mark }, i) =>
    bind(mark, {
      index: 0,
      station: { unit: 'mm', value: start + i * pitch },
      offsetMm: 0,
      fromEnd: fromEnd ? true : undefined,
      reference: { kind: 'mark', markId: line.id },
    }),
  );
}
// Pair only the original placket marks, and only if there is exactly one
// matching axis on the named counterpart. Never infer pairs by screen position.
export function pairedRow(
  f: ShirtFixture,
  catalog: Catalog,
  line: PatternMark,
  row: ReturnType<typeof rowAlong>,
) {
  const connection = row.find((r) => r.mark.stationPair?.kind === 'placket')?.mark;
  if (connection) {
    const paired = connection.stationPair!;
    const marks = f.authoredPatternMarks ?? [];
    const peer = marks.find(
      (m) => m.pieceId !== line.pieceId && m.stationPair?.group === paired.group,
    );
    const anchor = peer?.pointBindings?.[0];
    const ref = anchor?.reference;
    if (!peer || ref?.kind !== 'mark') return;
    const items = inventory(catalog, marks, peer.pieceId);
    const other = items.find((i) => i.mark.id === ref.markId)?.mark;
    if (!other) return;
    const opposite = rowAlong(f, other, items);
    if (
      opposite.length !== row.length ||
      [...opposite, ...row].some((r) => r.mark.stationPair?.group !== paired.group)
    )
      return;
    return {
      line: other,
      row: opposite,
      reverse: !!connection.pointBindings?.[0]?.fromEnd !== !!anchor?.fromEnd,
    };
  }
  const pair = f.panelLayout?.buttonRow;
  if (!pair || row.length < 2 || !line.internalSource) return;
  const peer =
    pair.button === line.pieceId ? pair.hole : pair.hole === line.pieceId ? pair.button : undefined;
  if (!peer || peer === line.pieceId) return;
  const canonical = (id: string) =>
    inventory(catalog, f.authoredPatternMarks ?? [], id).filter(
      (o) => !o.lock && o.mark.internalSource?.startsWith('drill/detected/'),
    );
  const all = canonical(line.pieceId);
  if (all.length !== row.length || row.some((r) => !all.some((o) => o.mark.id === r.mark.id)))
    return;
  const other = canonical(peer);
  if (other.length !== row.length) return;
  const axes = inventory(catalog, f.authoredPatternMarks ?? [], peer)
    .filter((o) => !o.lock && o.source && canReferencePatternLine(o.mark))
    .map((o) => ({ line: o.mark, row: rowAlong(f, o.mark, other) }))
    .filter((o) => o.row.length === row.length);
  if (axes.length !== 1) return;
  const mate = axes[0]!;
  const down = (m: PatternMark) => {
    const path = markPath(f, m);
    return path[0]!.y > path.at(-1)!.y;
  };
  return { ...mate, reverse: down(line) !== down(mate.line) };
}
export function newLine(piece: Piece, points: Point[], mode: PatternMark['mode']): PatternMark {
  if (points.length < (mode === 'polygon' ? 3 : mode === 'drill' ? 1 : 2))
    throw Error('Add more points before finishing.');
  return {
    id: uuid(),
    pieceId: piece.pieceId,
    mode,
    points: points.map((p) => toPieceFraction(piece, p)),
    beginsOnEdge: mode === 'line' ? true : undefined,
  };
}
