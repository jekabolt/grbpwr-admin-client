import type { DxfGroup, DxfRead } from 'lib/pattern-import/adapters/dxf/dxf-types';
import type { IRPath, PtMm } from 'lib/pattern-import/types';
import { bboxOf, closestOnPolyline } from 'lib/pattern-import/write/geom';
import { pointInPolygon } from 'lib/pattern-import/adapters/dxf/geometry';

export class FlatDrawingIssue extends Error {
  readonly page: DxfRead['doc']['pages'][number];
  constructor(message: string, page: DxfRead['doc']['pages'][number]) {
    super(message);
    this.page = page;
  }
}

const distance = (a: PtMm, b: PtMm) => Math.hypot(a.x - b.x, a.y - b.y);
const closed = (p: IRPath) =>
  p.pts.length > 2 && (p.closed || distance(p.pts[0]!, p.pts.at(-1)!) < 0.001);
// Flat LWPOLYLINEs often repeat the first coordinate in lieu of the
// closed flag, sometimes twice. Strip only zero-length steps before
// assigning vertex indices. Never change the source or simplify a curve.
function closeRing(path: IRPath) {
  const ring = path.pts.filter((p, i, pts) => !i || distance(p, pts[i - 1]!) >= 1e-8);
  while (ring.length > 1 && distance(ring[0]!, ring.at(-1)!) < 1e-8) ring.pop();
  if (ring.length < 3) throw Error('A flat outline needs three distinct points.');
  path.closed = true;
  path.pts = ring;
}
function center(path: IRPath) {
  const { minX, maxX, minY, maxY } = bboxOf(path.pts);
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
}
function atOutline(p: PtMm, ring: PtMm[]) {
  const b = bboxOf(ring);
  return (
    p.x >= b.minX - 0.1 &&
    p.y >= b.minY - 0.1 &&
    p.x <= b.maxX + 0.1 &&
    p.y <= b.maxY + 0.1 &&
    (pointInPolygon(p, ring) || closestOnPolyline(p, ring, true).d <= 0.1)
  );
}

// Some flat patterns leave a straight edge common to CUT and SEAM on
// the SEAM layer alone. Only use a segment that is physically present.
function sharedEdge(cut: IRPath, seam: IRPath) {
  const a = cut.pts[0]!,
    b = cut.pts.at(-1)!;
  const n = Math.ceil(distance(a, b) / 2);
  if (!n || n > 2500) return false;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    if (
      closestOnPolyline({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, seam.pts, true).d >
      0.1
    )
      return false;
  }
  return true;
}

export function groupLooseDrawing(input: DxfRead) {
  if (input.meta.groups.some((g) => g.kind === 'insert')) return;
  const page = input.doc.pages[0]!;
  if (
    input.meta.tally.rows.some((row) => row.type === '3DFACE') &&
    !page.paths.some((p) => page.styles[p.style]?.layer?.toUpperCase() === 'CUT')
  )
    throw Error(
      'This DXF contains a 3D mesh. Export the flat 2D pattern with cut or stitch outlines.',
    );
  if (!page.paths.length) return;
  const layer = (p: IRPath) => page.styles[p.style]?.layer?.trim().toUpperCase();
  const cuts = page.paths.filter((p) => layer(p) === 'CUT');
  const sewing = page.paths.filter((p) => layer(p) === 'SEAM' && closed(p));
  const paths = page.paths.map((p) => ({ ...p }));
  const labels = page.texts.filter((t) => /^LABELS?$/i.test(t.layer ?? '') && t.text.trim());
  if (!cuts.length && !sewing.length) return;
  // Our marker writer (lib/nesting/render/dxf) emits each complete CUT
  // immediately followed by that instance's INNER paths. Keep repetitions.
  const strip =
    paths.filter((p) => layer(p) === 'STRIP').length === 1 &&
    cuts.length === labels.length &&
    cuts.every(closed) &&
    paths.every((p) => ['STRIP', 'CUT', 'INNER', 'SEAM', 'LABELS'].includes(layer(p) ?? ''));
  const problem = (why: string) => {
    throw new FlatDrawingIssue(
      'Flat DXF · ' + why + ' Export one closed outline per piece in separate blocks.',
      page,
    );
  };
  if (!labels.length || labels.length > 2000) problem('Cannot identify the pieces from labels.');
  const names = new Map<string, string>();
  const groups: DxfGroup[] = [];
  const used = new Set<number>();
  const owners: { group: DxfGroup; ring: PtMm[] }[] = [];
  const copies = new Map<number, IRPath>(paths.map((p) => [p.id, p]));
  const attach = (group: DxfGroup, path: IRPath) => {
    if (used.has(path.id)) problem('An outline belongs to several pieces.');
    group.paths.push(path.id);
    used.add(path.id);
  };
  // Each flat piece needs its own closed reference and one independent label.
  const bases = !strip && sewing.length ? sewing : cuts.filter(closed);
  if (bases.length !== labels.length)
    problem(
      labels.length +
        ' labels and ' +
        bases.length +
        ' closed ' +
        (sewing.length ? 'stitch' : 'cut') +
        ' outlines.',
    );
  const seen = new Set<number>();
  for (const base of bases) {
    const at = center(base);
    const local = labels.filter((l) => distance(l.anchor, at) <= 0.25);
    const matches = local.length ? local : labels.filter((l) => atOutline(l.anchor, base.pts));
    const tag = matches[0]!;
    if (matches.length !== 1 || seen.has(tag.id)) problem('A label is missing or ambiguous.');
    seen.add(tag.id);
    const block = 'FLAT' + String(groups.length + 1).padStart(4, '0');
    names.set(block, tag.text.trim().slice(0, 80));
    const group: DxfGroup = {
      index: groups.length,
      kind: 'insert',
      block,
      insertOp: null,
      transform: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
      paths: [],
      texts: [tag.id],
    };
    groups.push(group);
    const ref = copies.get(base.id)!;
    closeRing(ref);
    attach(group, ref);
    let outer = ref;
    if (!strip && sewing.length) {
      const candidates = cuts.filter(
        (p) =>
          p.pts.length >= 3 &&
          !used.has(p.id) &&
          distance(center(p), at) <
            Math.min(
              90,
              Math.max(
                30,
                0.12 *
                  Math.hypot(
                    bboxOf(ref.pts).maxX - bboxOf(ref.pts).minX,
                    bboxOf(ref.pts).maxY - bboxOf(ref.pts).minY,
                  ),
              ),
            ),
      );
      if (candidates.length > 1) problem(tag.text + ' has more than one possible cut edge.');
      if (candidates.length === 1) {
        const c = copies.get(candidates[0]!.id)!;
        if (!closed(c)) {
          // Short CUT returns often connect the main path to the common fold.
          const pts = [...c.pts];
          for (const end of [true, false]) {
            const at = end ? pts.at(-1)! : pts[0]!;
            const links = cuts.filter(
              (p) =>
                p.pts.length === 2 &&
                !used.has(p.id) &&
                p.pts.some((q) => distance(at, q) <= 0.001),
            );
            if (links.length !== 1) continue;
            const link = links[0]!;
            const next = link.pts.find((q) => distance(q, at) > 0.001);
            if (!next) continue;
            if (end) pts.push(next);
            else pts.unshift(next);
            used.add(link.id);
          }
          c.pts = pts;
          if (!closed(c) && !sharedEdge(c, ref)) problem(tag.text + ' has an open cut edge.');
        }
        if (!ref.pts.every((p) => atOutline(p, c.pts)))
          problem(tag.text + ' has a stitch line outside its proposed cut.');
        closeRing(c);
        outer = c;
        attach(group, c);
      }
    }
    owners.push({ group, ring: outer.pts });
  }

  let previous: (typeof owners)[number] | undefined;
  for (const path of paths) {
    if (strip && layer(path) === 'CUT')
      previous = owners.find((o) => o.group.paths.includes(path.id));
    if (used.has(path.id) || layer(path) === 'STRIP') continue;
    if (layer(path) === 'CUT') problem('There are unmatched cut segments.');
    if (strip && layer(path) === 'LABELS') continue;
    if (strip && previous) {
      const b = bboxOf(previous.ring);
      const c = center(path);
      if (c.x < b.minX - 0.1 || c.x > b.maxX + 0.1 || c.y < b.minY - 0.1 || c.y > b.maxY + 0.1)
        problem('A marker line falls outside its piece.');
      attach(previous.group, path);
      continue;
    }
    // Marker exports write a CUT followed by its own INNER paths. A
    // touching neighbour can share an endpoint, never claim the whole line.
    const samples = [
      path.pts[0],
      path.pts[Math.floor(path.pts.length / 2)],
      path.pts.at(-1),
    ].filter((p): p is PtMm => !!p);
    const matches = owners.filter((o) => samples.filter((q) => atOutline(q, o.ring)).length >= 2);
    if (matches.length !== 1) problem('A construction line has no unique owner.');
    if (layer(path) === 'SEAM') {
      // An open construction line is not a second stitch perimeter.
      if (closed(path)) problem('Unmatched stitch perimeter.');
      path.style = internalStyle();
    }
    attach(matches[0]!.group, path);
  }
  function internalStyle() {
    const index = page.styles.findIndex((s) => s.layer?.toUpperCase() === 'INTERNAL');
    if (index < 0) problem('Unclassified open line on SEAM.');
    return index;
  }
  const source: DxfRead = {
    ...input,
    doc: { ...input.doc, pages: [{ ...page, paths }] },
    meta: { ...input.meta, groups },
  };
  return { source, names };
}
