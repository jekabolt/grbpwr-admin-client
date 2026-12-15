import { PATIMPORT } from 'lib/pattern-import/types';
import { sideOf } from 'lib/folds/folded';
import { fromPieceFraction } from './pattern-marks';
import { coveredRow } from './sheet-covered-row';
import { sheetFasteners } from './sheet-fasteners';
import { fastenerPoint } from './fasteners';
import { pathOf, pointAt } from 'lib/grade-map/geom';
import { PURPOSE } from 'lib/pattern-import/fabrics/scope';
import { sameRunLen } from 'lib/seams/resolve';
import { SELF_GAP } from './gpu-fit/gpu-fit-shared';
import type { ShirtFixture, ShirtPoint, ShirtSide } from './fixture';
import { pairSeamChain, seamChains, type ChainStation } from './seam-chain';
import { layerGuidePath } from './layer-guides';
import { assemblyMounts } from './sheet-units';
import { facingIron, sheetIronMarks } from './sheet-press';
import { sheetStitches } from './sheet-plies';
import type { FrontCorner } from './sheet-layers';
import { shirtStitchingContour } from './sewing';
import { checkFoldedEdges } from './sheet-fold-plies';
import { registeredSurfaceStitches } from './sheet-surfaces';
import { translatedPath } from './sheet-patch';
import { effectiveSkippedSeams, readSkippedSeamIds } from './fitting-operations';

type Panel = ShirtFixture['pieces'][number];
type SplitOpening = { panels: string[]; shift: ShirtPoint };
type Pose = { x: number; y: number; angle: number; back: boolean; mirrored?: boolean };
type Plane = { pose: Pose; w: number; h: number; index: number };
type Link = { id: string; peer: string; weight: number; offset: ShirtPoint; other: ShirtPoint };

// Each common portion of two sewn spans supplies a registration point.
// The material coordinates are relative to the same pivot as the 3D editor.
function connections(fixture: ShirtFixture) {
  const centers = new Map(fixture.pieces.map((p) => [p.pieceId, p.sourceCenterMm]));
  const links: Link[] = [];
  for (const seam of sheetStitches(fixture, fixture.seams)) {
    // Both layers of a single turn move with the same panel.
    if (seam.foldPly) continue;
    const arcs = new Map<ShirtSide, NonNullable<ReturnType<typeof pathOf>>>();
    function stitch(side: ShirtSide) {
      const arc = pathOf(side.fitSewingSamples ?? side.samples, false);
      if (!arc) return side;
      const copy = { ...side, lengthMm: arc.total };
      arcs.set(copy, arc);
      return copy;
    }
    const chain = pairSeamChain(
      {
        ...seam,
        sideA: stitch(seam.sideA),
        sideB: stitch(seam.sideB),
        sideATail: seam.sideATail?.map(stitch),
        sideBTail: seam.sideBTail?.map(stitch),
      },
      Number.MAX_VALUE,
    );
    function local(a: ChainStation, b: ChainStation) {
      const arc = arcs.get(a.side);
      if (!arc || a.side !== b.side) return;
      const pt = pointAt(arc, ((a.fraction + b.fraction) * arc.total) / 2);
      const c = centers.get(a.side.pieceId)!;
      return { x: (pt.x - c.x) / 1000, y: (pt.y - c.y) / 1000 };
    }
    for (let i = 1; i < chain.pairs.length; i++) {
      const from = chain.pairs[i - 1]!,
        to = chain.pairs[i]!;
      const id = from.a.side.pieceId,
        peer = from.b.side.pieceId;
      if (id === peer || from.progress === to.progress) continue;
      const offset = local(from.a, to.a),
        other = local(from.b, to.b);
      if (!offset || !other) continue;
      const weight = (to.progress - from.progress) * Math.min(...chain.lengthsM);
      links.push(
        { id, peer, weight, offset, other },
        { id: peer, peer: id, weight, offset: other, other: offset },
      );
    }
  }
  for (const { a, b } of fixture.sheetLayers?.guides ?? []) {
    const mid = (end: typeof a) => {
      const arc = pathOf(layerGuidePath(fixture, end), false)!;
      const point = pointAt(arc, arc.total / 2);
      const c = centers.get(end.pieceId)!;
      return { x: (point.x - c.x) / 1000, y: (point.y - c.y) / 1000, length: arc.total / 1000 };
    };
    const offset = mid(a),
      other = mid(b);
    const weight = Math.min(offset.length, other.length);
    links.push(
      { id: a.pieceId, peer: b.pieceId, weight, offset, other },
      { id: b.pieceId, peer: a.pieceId, weight, offset: other, other: offset },
    );
  }
  return links.sort((a, b) => b.weight - a.weight);
}

function rotated({ x, y }: ShirtPoint, pose: Pose) {
  const c = Math.cos(pose.angle),
    s = Math.sin(pose.angle);
  const u = pose.mirrored ?? pose.back ? -x : x;
  return { x: c * u - s * y, y: s * u + c * y };
}

function align(link: Link, target: Pose, pose: Pose) {
  const here = rotated(link.offset, pose),
    there = rotated(link.other, target);
  return { ...pose, x: target.x + there.x - here.x, y: target.y + there.y - here.y };
}

function mountedPanels(
  fixture: ShirtFixture,
  links: Link[],
  arrangement: ReturnType<typeof assemblyMounts>,
) {
  const poses = new Map<string, Pose>();
  const anchored = new Set<string>();
  for (const p of fixture.pieces) {
    const mount = arrangement.mounts.get(p.pieceId);
    if (!mount) continue;
    const { back, angle, height, x } = mount;
    const top = (p.cameraMm.maxY - p.sourceCenterMm.y) / 1000;
    const pose = { x, y: height, angle, back };
    const delta = rotated({ x: 0, y: top }, pose);
    poses.set(p.pieceId, { ...pose, x: x - delta.x, y: height - delta.y });
    if (arrangement.direct.has(p.pieceId)) anchored.add(p.pieceId);
  }
  if (!poses.size) return poses;
  // Extend the explicit placements through the longest common seam first.
  // A panel without either an anchor or a path stays in the staging row.
  for (;;) {
    const link = links.find((l) => !poses.has(l.id) && poses.has(l.peer));
    if (!link) break;
    const parent = poses.get(link.peer)!;
    poses.set(link.id, align(link, parent, parent));
  }
  // Minimize the in-plane seam error, with the original mount of each
  // anchored panel weighted by its own width. This also places panels
  // below a yoke instead of starting both at the neck.
  const mounts = new Map(poses);
  const widths = new Map(
    fixture.pieces.map((p) => [p.pieceId, (p.cameraMm.maxX - p.cameraMm.minX) / 1000]),
  );
  const neighbours = new Map([...poses.keys()].map((id) => [id, links.filter((l) => l.id === id)]));
  for (let pass = 0; pass < poses.size; pass++) {
    for (const [id, pose] of poses) {
      const m = mounts.get(id)!;
      let total = anchored.has(id) ? widths.get(id)! : 0;
      let x = m.x * total,
        y = m.y * total;
      for (const l of neighbours.get(id)!) {
        const peer = poses.get(l.peer)!;
        const p = align(l, peer, pose);
        x += p.x * l.weight;
        y += p.y * l.weight;
        total += l.weight;
      }
      if (total) poses.set(id, { ...pose, x: x / total, y: y / total });
    }
  }
  return poses;
}

// A side pocket can be closed by a seam on the opposite face of the
// garment. In that case the wall at the opening goes next to its shell,
// with the other wall towards the body. Mounts already establish which
// curved edges coincide. Check that the joins are still in use.
function orderPocketWalls(
  sorted: Panel[],
  fixture: ShirtFixture,
  poses: Map<string, Pose>,
  registered: ReadonlyMap<string, SplitOpening>,
) {
  const units = new Map<string, string[]>();
  const sides: [string, string, string][] = [];
  const mounts = fixture.sheetLayers?.pocketMounts;
  if (!mounts?.length) return { units, sides };
  const slots = fixture.patternSlots;
  const bag = (id: string) => slots?.get(id) === PURPOSE.pocketing;
  const shell = (id: string) => slots?.get(id) === PURPOSE.main;
  const joins = fixture.seams.map(seamChains);
  const partners = (id: string) =>
    joins.flatMap(([a, b]) => {
      if (a.some((s) => s.pieceId === id)) return [a.length === 1 ? b.map((s) => s.pieceId) : []];
      if (b.some((s) => s.pieceId === id)) return [b.length === 1 ? a.map((s) => s.pieceId) : []];
      return [];
    });
  const only = (ids: string[], id: string) => ids.length === 1 && ids[0] === id;
  for (const { part: inner, host: wall } of mounts) {
    if (!bag(inner) || !bag(wall)) continue;
    const host = mounts.find((m) => m.part === wall)?.host;
    if (!host || !shell(host)) continue;
    const side = poses.get(host)?.back;
    if (
      side === undefined ||
      [inner, wall].some((id) => poses.get(id)?.back !== side || fixture.layerByPiece?.has(id))
    )
      continue;
    // At a split opening the far wall is held by a continuous row on
    // both upper panels. The lower edge must reach the near wall first.
    const split = registered.get(inner);
    const touches = (id: string) => id === inner || id === wall;
    const original = fixture.sheetLayers?.guides ?? [];
    const current = (fixture.layerGuides ?? original).filter(
      (g) => touches(g.a.pieceId) || touches(g.b.pieceId),
    );
    if (split) {
      if (current.length !== 2 || current.some((g) => g.b.pieceId !== inner)) continue;
    } else if (current.length || original.some((g) => touches(g.a.pieceId) || touches(g.b.pieceId)))
      continue;
    const opening = partners(wall),
      inside = partners(inner);
    if (
      opening.length !== 2 ||
      !opening.some((p) => only(p, host)) ||
      !opening.some((p) => only(p, inner))
    )
      continue;
    if (split) {
      // A composite side seam may also catch this wall along with
      // its host. No other separate join may determine its order.
      if (inside.filter((p) => p.length).length !== 1 || !inside.some((p) => only(p, wall)))
        continue;
      if (
        joins.some((pair) =>
          pair.some(
            (chain) =>
              chain.length > 1 &&
              chain.some((s) => s.pieceId === inner) &&
              !chain.some((s) => s.pieceId === host),
          ),
        )
      )
        continue;
      for (const id of [inner, ...split.panels]) {
        const p = poses.get(id)!;
        poses.set(id, { ...p, x: p.x + split.shift.x, y: p.y + split.shift.y });
      }
      if (side) units.set(host, [host, wall, inner, ...split.panels]);
    } else if (
      inside.length !== 2 ||
      !inside.some((p) => p.some(shell) && p.every((id) => poses.get(id)?.back === !side))
    )
      continue;
    if (!split && !side) sides.push([host, wall, inner]);
    const i = sorted.findIndex((p) => p.pieceId === wall);
    const j = sorted.findIndex((p) => p.pieceId === inner);
    if (i >= 0 && i < j && j < sorted.findIndex((p) => p.pieceId === host)) {
      [sorted[i], sorted[j]] = [sorted[j]!, sorted[i]!];
    }
  }
  return { units, sides };
}

// A doubled band sewn across both faces cannot follow the body while
// all pieces are still flat. Keep it clear of the panels below it until
// the seam closes. Require the complete joining edge on each side to
// face the other unit. Do not infer this from the material or cut box.
function aboveJoin(
  fixture: ShirtFixture,
  poses: ReadonlyMap<string, Pose>,
  upper: string,
  lower: string,
) {
  const members = new Set([upper, lower]);
  const onBand = (s: ShirtSide) => members.has(s.pieceId);
  if (
    fixture.sheetLayers?.guides?.some(
      (g) => members.has(g.a.pieceId) || members.has(g.b.pieceId),
    ) ||
    fixture.sheetLayers?.pocketMounts?.some((m) => members.has(m.part) || members.has(m.host))
  )
    return;
  const links = fixture.seams
    .map(seamChains)
    .filter(
      ([a, b]) => (a.some(onBand) || b.some(onBand)) && !(a.every(onBand) && b.every(onBand)),
    );
  if (links.length !== 1) return;
  const [a, b] = links[0]!;
  const [band, base] = a.every(onBand) ? [a, b] : [b, a];
  if (!band.every(onBand) || base.some(onBand)) return;
  const faces = new Set(base.map((s) => poses.get(s.pieceId)?.back));
  if (!faces.has(true) || !faces.has(false)) return;
  let bottom = Infinity,
    top = -Infinity;
  const span = () => ({ left: Infinity, right: -Infinity });
  const strip = span(),
    panels = span();
  for (const s of [...band, ...base]) {
    const pose = poses.get(s.pieceId);
    const center = fixture.pieces.find((p) => p.pieceId === s.pieceId)?.sourceCenterMm;
    if (!pose || !center) return;
    for (const p of s.fitSewingSamples ?? s.samples) {
      const { x, y } = rotated({ x: (p.x - center.x) / 1000, y: (p.y - center.y) / 1000 }, pose);
      const extent = onBand(s) ? strip : panels;
      extent.left = Math.min(extent.left, x + pose.x);
      extent.right = Math.max(extent.right, x + pose.x);
      if (onBand(s)) {
        if (y >= 0) return;
        bottom = Math.min(bottom, pose.y + y);
      } else {
        if (y <= 0) return;
        top = Math.max(top, pose.y + y);
      }
    }
  }
  if (!Number.isFinite(top - bottom)) return;
  // Centre the whole span across the two faces. Preserve the same
  // clearance at the lower edge as between adjacent panels.
  return {
    x: (panels.left + panels.right - strip.left - strip.right) / 2,
    y: Math.max(0, top - bottom + 2 * SELF_GAP),
  };
}

function openingClearance(lo: ShirtPoint, hi: ShirtPoint, panel: Pose, first: Pose, second: Pose) {
  const x = lo.y - hi.y,
    y = hi.x - lo.x;
  const side = (p: Pose) => Math.sign(x * (p.x * 1000 - lo.x) + y * (p.y * 1000 - lo.y));
  const sign = side(panel);
  if (!sign || side(first) !== -sign || side(second) !== -sign) return;
  const gap = (-sign * SELF_GAP) / Math.hypot(x, y);
  return { x: x * gap, y: y * gap };
}

// The corner of two sections of the same pocket opening is also the
// end of a seam in the shell. Use it as the pivot on both panels.
// registeredSurfaceStitches checks the earlier seam and its direction.
function registerJunctions(f: ShirtFixture, poses: Map<string, Pose>, direct: ReadonlySet<string>) {
  const { guides, pocketMounts, card } = f.sheetLayers!;
  const registered = new Map<string, SplitOpening>();
  if (!guides?.length || !pocketMounts?.length || !card) return registered;
  const exact = registeredSurfaceStitches({ ...f, layerGuides: f.layerGuides ?? guides });
  const centers = new Map(f.pieces.map((p) => [p.pieceId, p.sourceCenterMm]));
  const shell = (id: string) => f.patternSlots?.get(id) === PURPOSE.main;
  const bag = (id: string) => f.patternSlots?.get(id) === PURPOSE.pocketing;
  const joined = (x: string, y: string) => {
    const matches = f.seams.filter(
      (s) =>
        !s.sideATail?.length &&
        !s.sideBTail?.length &&
        ((s.sideA.pieceId === x && s.sideB.pieceId === y) ||
          (s.sideA.pieceId === y && s.sideB.pieceId === x)),
    );
    return matches.length === 1 ? matches[0] : undefined;
  };
  const path = (points: readonly ShirtPoint[], piece: string, frame: Pose, reverse: boolean) => {
    const c = centers.get(piece)!;
    const pts = points.map((p) => rotated({ x: p.x - c.x, y: p.y - c.y }, frame));
    return pathOf(reverse ? pts.reverse() : pts, false);
  };
  for (const { part, host } of pocketMounts) {
    if (!bag(part) || !bag(host) || !joined(part, host)) continue;
    const base = pocketMounts.find((m) => m.part === host)?.host;
    const target = poses.get(part);
    if (!target || !base || !shell(base)) continue;
    const opening = joined(host, base);
    if (!opening) continue;
    const rows = guides.filter((g) => g.b.pieceId === part);
    if (rows.length !== 2) continue;
    const seam = card.seams.find(
      (s) =>
        s.kind === 'surface' &&
        s.side_b.length === 2 &&
        rows.every((g) => g.id === s.seam_key + '-0' || g.id === s.seam_key + '-1'),
    );
    if (!seam) continue;
    const updates = rows.map((g) => {
      const pair = exact.get(g.id);
      const id = g.a.pieceId,
        pose = poses.get(id);
      if (
        !pair ||
        !pose ||
        pose.back !== target.back ||
        direct.has(id) ||
        f.layerByPiece?.has(id) ||
        !shell(id) ||
        guides.some((other) => other !== g && (other.a.pieceId === id || other.b.pieceId === id))
      )
        return;
      const start = g.id === seam.seam_key + '-0' ? -1 : 0;
      const end = start === -1 ? 0 : -1;
      const angleOf = (path: readonly ShirtPoint[], frame: Pose) => {
        const a = path.at(start)!,
          b = path.at(end)!;
        const v = rotated({ x: b.x - a.x, y: b.y - a.y }, frame);
        return Math.atan2(v.y, v.x);
      };
      const turn = pose.angle + angleOf(pair.b, target) - angleOf(pair.a, pose);
      const aligned = { ...pose, angle: Math.atan2(Math.sin(turn), Math.cos(turn)) };
      const a = path(pair.a, id, aligned, start !== 0),
        b = path(pair.b, part, target, start !== 0);
      if (!a || !b || !translatedPath(a, b, false)) return;
      return {
        id,
        pose: {
          ...aligned,
          x: target.x + (b.pts[0]!.x - a.pts[0]!.x) / 1000,
          y: target.y + (b.pts[0]!.y - a.pts[0]!.y) / 1000,
        },
      };
    });
    const [first, second] = updates;
    if (!first || !second) continue;
    // The opening alone cannot justify pulling the far end of the
    // earlier seam apart. Require both the joint and the full run.
    const previous = joined(first.id, second.id);
    if (!previous) continue;
    const run = (s: ShirtSide, flip: boolean) => {
      const pose = s.pieceId === first.id ? first.pose : second.pose;
      const arc = path(
        s.fitSewingSamples ?? s.samples,
        s.pieceId,
        pose,
        Boolean(s.walkBackward) !== flip,
      );
      if (!arc) return;
      return { arc, x: pose.x * 1000 + arc.pts[0]!.x, y: pose.y * 1000 + arc.pts[0]!.y };
    };
    const a = run(previous.sideA, false),
      b = run(previous.sideB, previous.direction === 'reversed');
    if (
      !a ||
      !b ||
      !sameRunLen(Math.hypot(a.x - b.x, a.y - b.y), 0) ||
      !translatedPath(a.arc, b.arc, false)
    )
      continue;
    poses.set(first.id, first.pose);
    poses.set(second.id, second.pose);

    // Both ends must face the same opening on the base, with the
    // joined panels opposite it. Use the existing cloth clearance
    // along the normal, keeping the two guides registered together.
    const edge = opening.sideA.pieceId === base ? opening.sideA : opening.sideB;
    const panel = poses.get(base);
    if (
      !panel ||
      direct.has(host) ||
      direct.has(part) ||
      f.layerByPiece?.has(base) ||
      guides.some((g) => g.a.pieceId === part)
    )
      continue;
    const point = (p: ShirtPoint, id: string, pose: Pose) => {
      const center = centers.get(id)!;
      const v = rotated({ x: p.x - center.x, y: p.y - center.y }, pose);
      return { x: pose.x * 1000 + v.x, y: pose.y * 1000 + v.y };
    };
    const samples = edge.fitSewingSamples ?? edge.samples;
    const lo = point(samples[0]!, base, panel),
      hi = point(samples.at(-1)!, base, panel);
    const ends = rows.map((g) =>
      point(exact.get(g.id)!.b.at(g.id === seam.seam_key + '-0' ? 0 : -1)!, part, target),
    );
    const near = (x: ShirtPoint, y: ShirtPoint) => sameRunLen(Math.hypot(x.x - y.x, x.y - y.y), 0);
    if (!((near(lo, ends[0]!) && near(hi, ends[1]!)) || (near(lo, ends[1]!) && near(hi, ends[0]!))))
      continue;
    const shift = openingClearance(lo, hi, panel, first.pose, second.pose);
    if (shift) registered.set(part, { panels: [first.id, second.id], shift });
  }
  return registered;
}

// The same edge of a facing can be sewn to both sides of a turn and
// then onto a host panel. Keep its two neighbours in place. The gap
// between adjacent planes is sufficient for one intervening layer.
function placeSharedFacings(
  f: ShirtFixture,
  planes: Map<string, Plane>,
  direct: ReadonlySet<string>,
) {
  const { foldedEdges, folds, guides, stackedEdges, pocketMounts } = f.sheetLayers!;
  if (!foldedEdges?.length || !guides?.length || !folds?.length) return;
  const fit = {
    ...f,
    authoredPatternMarks: f.authoredPatternMarks ?? folds,
    layerGuides: f.layerGuides ?? guides,
  };
  for (const { seamId, pieceId } of foldedEdges) {
    const shared = checkFoldedEdges(fit, seamId);
    if (shared?.status !== 'matched' || shared.sharedGuides.length !== 1) continue;
    const g = guides.find((g) => g.id === shared.sharedGuides[0]);
    if (!g || g.a.pieceId !== shared.mate) continue;
    const id = g.a.pieceId,
      host = g.b.pieceId;
    if (
      direct.has(id) ||
      host === pieceId ||
      guides.some((other) => other !== g && (other.a.pieceId === id || other.b.pieceId === id)) ||
      stackedEdges?.some((p) => p.lower === id || p.upper === id) ||
      pocketMounts?.some((p) => p.part === id || p.host === id)
    )
      continue;
    const base = planes.get(host),
      flap = planes.get(pieceId),
      facing = planes.get(id);
    if (
      !base ||
      !flap ||
      !facing ||
      [id, host, pieceId].some((k) => f.layerByPiece?.has(k)) ||
      base.pose.back !== flap.pose.back ||
      base.pose.back !== facing.pose.back ||
      (flap.pose.mirrored ?? flap.pose.back) !== flap.pose.back ||
      shared.toward !== 'inside'
    )
      continue;
    if (base.index + 1 === flap.index && flap.index + 1 === facing.index)
      facing.index = (base.index + flap.index) / 2;
  }
}

// Apply only an explicit order for a covered row. Register the fixed
// side of the folded buttonhole strip, then move the other strip by
// one rigid transform matching the actual button marks.
function placeCoveredRow(
  f: ShirtFixture,
  planes: Map<string, Plane>,
  direct: ReadonlySet<string>,
  links: Link[],
  sides: readonly [string, string, string][],
) {
  const sheets = f.sheetLayers;
  if (!sheets?.card?.operations.some((op) => op.layerOrder?.length)) return;
  const fit = {
    ...f,
    authoredPatternMarks: f.authoredPatternMarks ?? sheets.folds,
    layerGuides: f.layerGuides ?? sheets.guides,
  };
  const buttons = sheetFasteners(fit);
  const c = coveredRow(fit, buttons);
  if (
    !c ||
    [c.facing, c.head, c.eye].some((id) => direct.has(id)) ||
    c.stack.some((id) => {
      const p = planes.get(id);
      return !p || p.pose.back || p.pose.mirrored || f.layerByPiece?.has(id);
    })
  )
    return;
  // A bag caught into the top of the cover must travel with the
  // cover, otherwise its stitches can spear the button extension.
  const bag = sides.find(([host]) => host === c.cover);
  const stack = [...c.stack];
  if (bag) {
    const [, wall, inner] = bag;
    if (
      [wall, inner].some(
        (id) =>
          !planes.has(id) ||
          planes.get(id)!.pose.back ||
          stack.includes(id) ||
          direct.has(id) ||
          f.layerByPiece?.has(id),
      )
    )
      return;
    stack.splice(stack.indexOf(c.eye), 0, inner, wall);
  }
  const pieces = new Map(f.pieces.map((p) => [p.pieceId, p]));
  const eye = pieces.get(c.eye),
    head = pieces.get(c.head);
  const guide = fit.authoredPatternMarks?.find((m) => m.pieceId === c.eye && m.clothFold?.preFold);
  if (!eye || !head || !guide?.clothFold || guide.points.length !== 2) return;
  const [a, b] = guide.points.map((p): [number, number] => {
    const q = fromPieceFraction(eye, p);
    return [q.x, q.y];
  });
  const register = links.filter(
    (l) =>
      l.id === c.eye &&
      l.peer === c.facing &&
      sideOf(a!, b!, [
        eye.sourceCenterMm.x + l.offset.x * 1000,
        eye.sourceCenterMm.y + l.offset.y * 1000,
      ]) !== guide.clothFold!.side,
  );
  if (register.length !== 1) return;
  // Anchor the facing on the outer stitching before
  // registering the folded edge. Moving only the two strips leaves
  // the cover short of one button edge on an angled seam.
  const path = fit.layerGuides?.find((g) => g.a.pieceId === c.facing && g.b.pieceId === c.cover);
  const anchors = path && registeredSurfaceStitches(fit).get(path.id);
  const join = links.filter((l) => l.id === c.facing && l.peer === c.cover);
  if (!anchors?.hasCorner || join.length !== 1) return;
  const outer = planes.get(c.cover)!.pose;
  const target = align(join[0]!, outer, planes.get(c.facing)!.pose);
  const hole = align(register[0]!, target, planes.get(c.eye)!.pose);
  const button = { ...planes.get(c.head)!.pose };
  const local = (p: Panel, q: ShirtPoint) => ({
    x: (q.x - p.sourceCenterMm.x) / 1000,
    y: (q.y - p.sourceCenterMm.y) / 1000,
  });
  const rows = buttons.map((pair) => ({
    u: local(head, fastenerPoint(fit, pair.a)),
    v: local(eye, fastenerPoint(fit, pair.b)),
  }));
  const start = rows[0]!,
    end = rows.at(-1)!;
  const angle = (p: ShirtPoint, q: ShirtPoint) => Math.atan2(q.y - p.y, q.x - p.x);
  button.angle = hole.angle + angle(start.v, end.v) - angle(start.u, end.u);
  const same = rows.map((r) =>
    align({ id: c.head, peer: c.eye, offset: r.u, other: r.v, weight: 1 }, hole, button),
  );
  if (same.some((p) => Math.hypot(p.x - same[0]!.x, p.y - same[0]!.y) * 1000 > PATIMPORT.snapMm))
    return;
  Object.assign(planes.get(c.facing)!.pose, target);
  Object.assign(planes.get(c.eye)!.pose, hole);
  Object.assign(planes.get(c.head)!.pose, same[0]);
  // One extra starting plane per folded component for the return ply.
  let depth = Math.min(...c.stack.map((id) => planes.get(id)!.index));
  for (const id of stack) {
    planes.get(id)!.index = depth;
    depth += id === c.eye || id === c.head ? 2 : 1;
  }
  return path && path.id === c.guideId ? facingIron(sheets.card, path) : undefined;
}

// A pair of split openings can meet above a four-panel junction.
// Keep the front closure in place. If both rear corners reach past
// their opposite front corners, share each transverse overhang with
// its front. Move each registered back unit as a whole, without turning
// or resampling a seam. The two sides move away from one another.
export function separateBackUnits(
  f: ShirtFixture,
  poses: Map<string, Pose>,
  direct: ReadonlySet<string>,
  units: ReadonlyMap<string, readonly string[]>,
  frontsOut?: FrontCorner[],
): boolean {
  if (units.size !== 2 || f.panelLayout || f.layerByPiece?.size) return false;
  const back = [...poses.values()].filter((p) => p.back);
  const owners = new Map<string, string>();
  for (const [base, members] of units) {
    if (!direct.has(base) || !poses.has(base) || !members.includes(base)) return false;
    const sign = Math.sign(poses.get(base)!.x);
    for (const id of members) {
      const p = poses.get(id);
      if (!p?.back || !sign || Math.sign(p.x) !== sign || owners.has(id)) return false;
      owners.set(id, base);
    }
  }
  if (back.length !== owners.size) return false;
  const centers = new Map(f.pieces.map((p) => [p.pieceId, p.sourceCenterMm]));
  const ends = sheetStitches(f, f.seams).flatMap((seam) => {
    const { sideA, sideB } = seam;
    if (
      seam.sideATail?.length ||
      seam.sideBTail?.length ||
      seam.zipper ||
      seam.foldPly ||
      !direct.has(sideA.pieceId) ||
      !direct.has(sideB.pieceId) ||
      !poses.has(sideA.pieceId) ||
      !poses.has(sideB.pieceId) ||
      !centers.has(sideA.pieceId) ||
      !centers.has(sideB.pieceId) ||
      (sideA.fitSewingSamples?.length ?? 0) < 2 ||
      (sideB.fitSewingSamples?.length ?? 0) < 2
    )
      return [];
    function end(s: ShirtSide, last: boolean) {
      const id = s.pieceId,
        point = s.fitSewingSamples!.at(last !== !!s.walkBackward ? -1 : 0)!;
      const frame = poses.get(id)!,
        c = centers.get(id)!;
      const local = rotated({ x: point.x - c.x, y: point.y - c.y }, frame);
      return {
        id,
        point,
        other: s.fitSewingSamples!.at(last !== !!s.walkBackward ? 0 : -1)!,
        x: frame.x + local.x / 1000,
      };
    }
    return [false, true].flatMap((last) => {
      const a = end(sideA, last),
        b = end(sideB, last !== (seam.direction === 'reversed'));
      return [
        { a, b },
        { a: b, b: a },
      ];
    });
  });
  type Corner = (typeof ends)[number]['a'];
  // Require the very same sewing station at each turn, not a close cut point.
  const same = (a: Corner, b: Corner) =>
    a.id === b.id &&
    Math.hypot(a.point.x - b.point.x, a.point.y - b.point.y) <=
      Number.EPSILON *
        Math.max(1, Math.hypot(a.point.x, a.point.y), Math.hypot(b.point.x, b.point.y));
  const fronts = (corner: Corner) =>
    ends.filter((e) => same(corner, e.a) && !poses.get(e.b.id)!.back);
  const candidates = ends.flatMap(({ a, b }) => {
    if (!units.has(a.id) || !units.has(b.id) || a.id >= b.id) return [];
    const left = fronts(a),
      right = fronts(b);
    if (left.length !== 1 || right.length !== 1) return [];
    const x = left[0]!.b,
      y = right[0]!.b;
    const across = ends.filter((e) => same(e.a, x) && same(e.b, y));
    if (x.id === y.id || across.length !== 1) return [];
    const crossed = (rear: Corner, front: Corner) => {
      const side = Math.sign(poses.get(rear.id)!.x);
      return (
        side === Math.sign(poses.get(front.id)!.x) &&
        side * rear.x < side * front.x &&
        side * front.x < 0
      );
    };
    if (a.x * b.x >= 0 || !crossed(a, x) || !crossed(b, y)) return [];
    // Move halfway towards the front separation, keeping the midpoint fixed.
    const shift = (x.x - a.x - (y.x - b.x)) / 4;
    return [
      {
        moves: new Map([
          [a.id, shift],
          [b.id, -shift],
        ]),
        fronts: [
          { pieceId: x.id, tip: x.point, top: across[0]!.a.other, foot: x.other },
          { pieceId: y.id, tip: y.point, top: across[0]!.b.other, foot: y.other },
        ],
      },
    ];
  });
  if (candidates.length !== 1) return false;
  for (const [id, base] of owners) {
    const pose = poses.get(id)!;
    poses.set(id, { ...pose, x: pose.x + candidates[0]!.moves.get(base)! });
  }
  frontsOut?.push(...candidates[0]!.fronts);
  return true;
}

// The hosts overlap, though the corresponding walls and upper panels
// on opposite sides have their own footprints. Keep equal spacing inside
// each registered stack. Stagger the pair by one cloth clearance so the
// two hosts still have separate planes without skipping a level above a wall.
export function staggerPocketPlanes(
  planes: ReadonlyMap<string, Pick<Plane, 'index'>>,
  units: ReadonlyMap<string, readonly string[]>,
) {
  if (units.size !== 2) return;
  type Level = { index: number };
  const stacks: Level[][] = [];
  for (const [base, ids] of units) {
    const [host, wall, inner, ...top] = ids.flatMap((id) => planes.get(id) ?? []);
    if (!host || !wall || !inner || base !== ids[0] || top.length + 3 !== ids.length) return;
    stacks.push([inner, wall, host, ...top.sort((a, b) => a.index - b.index)]);
  }
  const [a, b] = stacks.sort((u, v) => u[2]!.index - v[2]!.index);
  if (!a || !b || a.length !== b.length) return;
  const start = a[0]!.index;
  // Only compact the single extra plane reserved for the second host.
  for (let i = 0; i < a.length; i++) {
    const level = start + i;
    if (a[i]!.index !== (i > 2 ? level + 1 : level) || b[i]!.index !== (i >= 2 ? level + 1 : level))
      return;
  }
  a.forEach((plane, i) => {
    plane.index = start + i;
    b[i]!.index = start + i + 0.5;
  });
}

// A graded side can turn away from the straight pocket wall below
// the opening. Centre the two already registered walls on the new
// continuation corner before assigning depth. Only move a loose stack
// with a unique matching pair of corners, by less than one layer step.
export function registerPocketCorners(
  f: ShirtFixture,
  poses: Map<string, Pose>,
  sides: readonly (readonly [string, string, string])[],
  direct: ReadonlySet<string>,
) {
  if (f.panelLayout || f.layerByPiece?.size) return;
  const corners = (side: ShirtSide) => {
    const pose = poses.get(side.pieceId),
      path = side.fitSewingSamples;
    const c = f.pieces.find((p) => p.pieceId === side.pieceId)?.sourceCenterMm;
    if (!pose || pose.back || !path?.length || !c) return [];
    return [path[0]!, path.at(-1)!].map((p) => {
      const v = rotated({ x: p.x - c.x, y: p.y - c.y }, pose);
      return { x: pose.x + v.x / 1000, y: pose.y + v.y / 1000 };
    });
  };
  for (const [base, near, far] of sides) {
    if (direct.has(near) || direct.has(far)) continue;
    const options = [];
    for (const row of f.sheetLayers?.card?.seams ?? []) {
      if (!row.afterPocket || row.stale || row.review) continue;
      const bag = f.seams.find((s) => s.id === row.afterPocket);
      const side = f.seams.find((s) => s.id === row.seam_key);
      if (!bag || !side || bag.sideATail || bag.sideBTail || side.sideATail || side.sideBTail)
        continue;
      const host = [side.sideA, side.sideB].find((s) => s.pieceId === base);
      const walls = [bag.sideA, bag.sideB];
      if (!host || !walls.some((s) => s.pieceId === near) || !walls.some((s) => s.pieceId === far))
        continue;
      for (const p of corners(host))
        for (const a of corners(bag.sideA))
          for (const b of corners(bag.sideB)) {
            if (Math.hypot(a.x - b.x, a.y - b.y) > 1e-6) continue;
            const x = p.x - (a.x + b.x) / 2,
              y = p.y - (a.y + b.y) / 2;
            if (Math.hypot(x, y) < 2 * SELF_GAP) options.push({ x, y });
          }
    }
    if (options.length !== 1) continue;
    const { x, y } = options[0]!;
    for (const id of [near, far]) {
      const pose = poses.get(id)!;
      poses.set(id, { ...pose, x: pose.x + x, y: pose.y + y });
    }
  }
}

// The opening wall is held both by the host and by the second wall.
// Put it halfway between them if the longer approach is on the inside.
// Never cross another layer, even when rotated cut boxes overestimate
// the overlap of two sewing outlines.
function balanceOpeningWall(
  f: ShirtFixture,
  planes: Map<string, Plane>,
  ids: [string, string, string],
) {
  if (f.panelLayout || f.layerByPiece?.size) return;
  const [base, near, far] = ids;
  const host = planes.get(base),
    wall = planes.get(near),
    inner = planes.get(far);
  if (!host || !wall || !inner || wall.index >= host.index || wall.index <= inner.index) return;
  const target = (host.index + inner.index) / 2;
  if (target >= wall.index) return;
  const extent = (id: string, pose: Pose) => {
    const center = f.pieces.find((p) => p.pieceId === id)?.sourceCenterMm;
    const points = shirtStitchingContour(f, id);
    if (!points?.length || !center) return;
    let low = Infinity,
      high = -Infinity;
    for (const p of points) {
      const local = rotated({ x: p.x - center.x, y: p.y - center.y }, pose);
      const y = pose.y + local.y / 1000;
      low = Math.min(low, y);
      high = Math.max(high, y);
    }
    return { low, high };
  };
  const height = extent(near, wall.pose);
  if (!height) return;
  for (const [id, q] of planes) {
    if (
      q === wall ||
      q.pose.back !== wall.pose.back ||
      q.index < target ||
      q.index > wall.index ||
      Math.abs(q.pose.x - wall.pose.x) > q.w + wall.w + SELF_GAP
    )
      continue;
    const next = extent(id, q.pose);
    if (!next || !(height.high + SELF_GAP < next.low || next.high + SELF_GAP < height.low)) return;
  }
  wall.index = target;
}

// During closure the opposite pocket wall approaches the side at an
// angle. Project that approach through the stack to the innermost wall,
// leaving one cloth clearance. Keep the nearer wall between its mates.
export function pocketApproaches(
  units: ReadonlyMap<string, readonly string[]>,
  sides: readonly (readonly [string, string, string])[],
  links: readonly Link[],
  planes: ReadonlyMap<string, Pick<Plane, 'pose' | 'index'>>,
  distance: number,
) {
  const offsets = new Map<string, ShirtPoint>();
  const peers = new Set(sides.map((s) => s[2]));
  const gap = 2 * SELF_GAP;
  for (const [base, ids] of units) {
    const [host, wall, inner, ...panels] = ids;
    if (host !== base || !wall || !inner || !panels.length) continue;
    const incoming = links.filter((l) => ids.includes(l.id) && peers.has(l.peer));
    if (incoming.length !== 2) continue;
    const join = incoming.find((l) => l.id === host);
    const other = incoming.find((l) => l.id === inner || panels.includes(l.id));
    if (!join || !other || join.peer !== other.peer) continue;
    const a = planes.get(host),
      b = planes.get(join.peer),
      next = planes.get(wall);
    const end = planes.get(inner),
      upper = planes.get(other.id);
    if (
      !a ||
      !b ||
      !next ||
      !end ||
      !upper ||
      !a.pose.back ||
      b.pose.back ||
      next.index !== end.index + 1 ||
      a.index !== next.index + 1
    )
      continue;
    const p = rotated(join.offset, a.pose),
      q = rotated(join.other, b.pose);
    const x = a.pose.x + p.x;
    const dx = b.pose.x + q.x - x;
    const dy = b.pose.y + q.y - (a.pose.y + p.y);
    // Only the outside edge, approached from inside on the same half.
    if (!(x * a.pose.x > 0 && x * p.x > 0 && x * dx < 0 && x * (x + dx) > 0)) continue;
    const run = Math.hypot(dx, dy),
      depth = distance + (a.index + b.index) * gap;
    const span = (Math.max(upper.index, a.index) - end.index) * gap;
    const move = SELF_GAP + (span * run) / depth;
    if (!(depth > span && move > SELF_GAP && move < (a.index - end.index) * gap)) continue;
    // A very oblique approach can still catch the nearer wall.
    if (!(move / 2 > ((span - gap) * run) / depth)) continue;
    const shift = { x: (dx * move) / run, y: (dy * move) / run };
    offsets.set(wall, { x: shift.x / 2, y: shift.y / 2 });
    offsets.set(inner, shift);
  }
  return offsets;
}

export function placeSheetPanels(fixture: ShirtFixture): ShirtFixture {
  if (!fixture.sheetLayers) return fixture;
  // Use the same joins as the initial fitting. A deferred row stays on
  // the table, but cannot pull panels around or register a second ply.
  const skipped = effectiveSkippedSeams(fixture.seams, readSkippedSeamIds(fixture));
  // The short continuations share the original mounts. They must not
  // count as extra mounting choices for either wall.
  const returns = new Set(
    fixture.sheetLayers.card?.seams.flatMap((row) =>
      row.closeBelow ? [row.closeBelow.walls, row.closeBelow.shell] : [],
    ),
  );
  for (const id of fixture.sheetLayers.finishing ?? []) returns.add(id);
  const active = skipped.size
    ? { ...fixture, seams: fixture.seams.filter((s) => !skipped.has(s.id)) }
    : fixture;
  const edges = returns.size
    ? { ...active, seams: active.seams.filter((s) => !returns.has(s.id)) }
    : active;
  // A split insert follows both facings after they turn. Its two local
  // tacks cannot determine the mounting of the whole rear assembly.
  const insert = fixture.sheetLayers.splitBridge;
  // Finish the turned edges after mounting the panels. The inside
  // stitches are not instructions to place the shell on the strip.
  const across = fixture.sheetLayers.turnStitches;
  const joining =
    insert || across?.length
      ? {
          ...edges,
          sheetLayers: {
            ...fixture.sheetLayers,
            guides: fixture.sheetLayers.guides?.filter(
              (g) => !insert?.guides.includes(g) && !across?.includes(g),
            ),
          },
        }
      : edges;
  const links = connections(joining);
  const arrangement = assemblyMounts(joining, links);
  const poses = mountedPanels(fixture, links, arrangement);
  for (const mount of fixture.sheetLayers.pocketMounts ?? []) {
    const host = poses.get(mount.host);
    if (!host) continue;
    const mirrored = host.mirrored ?? host.back;
    const at = rotated({ x: mount.offset.x / 1000, y: mount.offset.y / 1000 }, host);
    const angle = host.angle + (mirrored ? -mount.angle : mount.angle);
    poses.set(mount.part, {
      x: host.x + at.x,
      y: host.y + at.y,
      back: host.back,
      angle: Math.atan2(Math.sin(angle), Math.cos(angle)),
      mirrored: mirrored !== mount.flip,
    });
  }
  const registered = registerJunctions(joining, poses, arrangement.direct);
  const hints = fixture.sheetLayers?.card?.mounts ?? [];
  const depth = (back: boolean) =>
    Math.max(0, ...hints.filter((h) => h.back === back).map((h) => h.depth));
  // Only for the initial position. The pocket bag starts between lining
  // and shell, without adding global collision constraints to either.
  const insideOut = [PURPOSE.lining, PURPOSE.pocketing] as readonly string[];
  const initialDepth = (p: Panel) => {
    if (arrangement.inner.has(p.pieceId)) return 0;
    const index = insideOut.indexOf(fixture.patternSlots?.get(p.pieceId) ?? '');
    return index < 0 ? insideOut.length : index;
  };
  const sorted = [...fixture.pieces].sort((a, b) => initialDepth(a) - initialDepth(b));
  const { units, sides } = orderPocketWalls(sorted, joining, poses, registered);
  registerPocketCorners(joining, poses, sides, arrangement.direct);
  const stacks = (fixture.sheetLayers.stackedEdges ?? []).filter((s) => !skipped.has(s.seamId));
  const doubled = new Map<string, string>();
  for (const { upper, lower } of stacks) {
    const u = poses.get(upper),
      l = poses.get(lower);
    if (!u || !l || u.angle !== l.angle || u.back !== l.back) continue;
    const origin = arrangement.direct.has(lower) ? l : u;
    poses.set(upper, origin);
    poses.set(lower, origin);
    if (
      ![upper, lower].some(
        (id) =>
          arrangement.direct.has(id) ||
          fixture.layerByPiece?.has(id) ||
          stacks.filter((s) => s.upper === id || s.lower === id).length !== 1,
      )
    ) {
      const offset = aboveJoin(joining, poses, upper, lower);
      if (offset) {
        const placed = { ...origin, x: origin.x + offset.x, y: origin.y + offset.y };
        poses.set(upper, placed);
        poses.set(lower, placed);
        doubled.set(upper, lower);
      }
    }
    // The local order applies only to this setup, never to the user's
    // global layer order. Leave unrelated panels in their original order.
    const i = sorted.findIndex((p) => p.pieceId === upper);
    const j = sorted.findIndex((p) => p.pieceId === lower);
    if (i < j) sorted.splice(i, 0, ...sorted.splice(j, 1));
  }
  // Only intersecting footprints need distinct starting planes. Count the
  // two sides of the mannequin separately so extra sheets do not displace
  // a sleeve by the thickness of every panel of the garment.
  const fronts: FrontCorner[] = [];
  const separated = separateBackUnits(joining, poses, arrangement.direct, units, fronts);
  const planes = new Map<string, Plane>();
  const gap = 2 * SELF_GAP;
  for (const p of sorted) {
    const pose = poses.get(p.pieceId);
    if (!pose) continue;
    const box = p.cameraMm;
    const halfX = (box.maxX - box.minX) / 2000,
      halfY = (box.maxY - box.minY) / 2000;
    const c = Math.abs(Math.cos(pose.angle)),
      s = Math.abs(Math.sin(pose.angle));
    const w = halfX * c + halfY * s,
      h = halfX * s + halfY * c;
    const mate = doubled.get(p.pieceId);
    const inner = mate ? planes.get(mate) : undefined;
    const halfWidth = Math.max(w, inner?.w ?? 0),
      halfHeight = Math.max(h, inner?.h ?? 0);
    let index = 0;
    for (const q of planes.values()) {
      if (
        q.pose.back === pose.back &&
        Math.abs(q.pose.x - pose.x) <= halfWidth + q.w + gap &&
        Math.abs(q.pose.y - pose.y) <= halfHeight + q.h + gap
      )
        index = Math.max(index, q.index + 1);
    }
    // Reserve adjacent planes at the outside ply, leaving the space
    // already allocated for unrelated pieces intact.
    if (inner && inner.index + 1 < index) {
      inner.index = index;
      index++;
    }
    planes.set(p.pieceId, { pose, w, h, index });
  }
  placeSharedFacings(joining, planes, arrangement.direct);
  const facing = placeCoveredRow(joining, planes, arrangement.direct, links, sides);
  if (separated) staggerPocketPlanes(planes, units);
  for (const ids of sides) balanceOpeningWall(joining, planes, ids);
  const pieces = fixture.pieces.map((p) => {
    const pose = poses.get(p.pieceId);
    const clear = gap * (planes.get(p.pieceId)?.index ?? sorted.indexOf(p));
    const [x, y, z] = p.positionM;
    const halfWidth = (p.cameraMm.maxX - p.cameraMm.minX) / 2000;
    const positionM: typeof p.positionM = pose
      ? [pose.x, pose.y, (pose.back ? -1 : 1) * (depth(pose.back) + clear)]
      : [
          Math.sign(x) * halfWidth,
          y,
          Math.max(z, depth(false) + 2 * SELF_GAP * sorted.length) + clear,
        ];
    const rotationRad: typeof p.rotationRad = !pose
      ? p.rotationRad
      : pose.mirrored ?? pose.back
        ? [0, Math.PI, -pose.angle]
        : [0, 0, pose.angle];
    return { ...p, positionM, rotationRad };
  });
  const staged = new Map(pieces.map((p) => [p.pieceId, p]));
  const irons = sheetIronMarks(stacks, staged, fixture.sheetLayers.card);
  if (facing) irons.push(facing);
  const sleeves = new Map(
    [...arrangement.mounts].flatMap(([id, m]) =>
      m.arm ? [[id, { side: m.arm, back: m.back, inner: arrangement.inner.has(id) }] as const] : [],
    ),
  );
  const rearJunction = separated
    ? {
        units,
        fronts,
        sides,
        pocketOffsets: pocketApproaches(units, sides, links, planes, depth(true) + depth(false)),
        seams: sheetStitches(active, active.seams).filter((s) => !s.foldPly),
      }
    : undefined;
  return {
    ...fixture,
    pieces,
    sheetLayers: { ...fixture.sheetLayers, irons, sleeves, rearJunction },
    projection: { ...fixture.projection, pieces },
    tableProjection: {
      ...fixture.tableProjection,
      pieces: fixture.tableProjection.pieces.map((p) => {
        const { positionM, rotationRad } = staged.get(p.pieceId)!;
        return { ...p, positionM, rotationRad };
      }),
    },
  };
}
