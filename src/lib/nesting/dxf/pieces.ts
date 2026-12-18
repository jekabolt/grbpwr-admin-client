// Loops → pieces. Layer preference first (AAMA layer "1" = piece boundary), then the
// geometric workhorse: open loops are already gone, small loops (drills/notches) are
// dropped by area, the containment forest keeps only outermost contours (darts and
// internal lines die here — a piece is its outer contour, holes discarded on purpose),
// near-duplicate loops dedupe, and each surviving loop is Clipper-sanitized to a simple
// CCW polygon.
import type { Pt } from '../types';
import { MIN_PIECE_AREA_CM2 } from '../types';
import { area, bounds, ensureCCW, pointInPolygon, stripDegenerate } from '../geom/polygon';
import { sanitizeLoop } from '../geom/clipper';
import type { ClosedLoop } from './chain';
import type { EntityGroup, LayeredChain } from './transform';
import { chainLoops } from './chain';
import { isGrainArrow } from './grain-arrow';
import { duplicateNotches } from './notch';

// Долевая (grain line) в DXF — это отдельная НЕЗАМКНУТАЯ линия внутри блока, а не свойство
// контура. Какой слой её несёт, по одному блоку не понять (в реальном файле это слой 7, но на
// слое 8 лежат внутренние линии такой же формы и длиннее), поэтому парсер только собирает
// кандидатов, а выбор делается там, где виден весь файл.
export type GrainCandidate = {
  layer: string;
  // Угол оси в градусах CCW от +X, приведён к [0,180): у долевой нет направления, есть
  // направление ТКАНИ, а 0 и 180 движок и так разрешает обоим.
  angleDeg: number;
  lengthCm: number;
  // Сам отрезок в АБСОЛЮТНЫХ координатах чертежа — чтобы нарисовать его на листе там, где он
  // и лежит. Оператор должен видеть прочитанную долевую до того, как ткань разрезана: угол
  // числом ничего не проверяет, а линия поверх детали проверяет сразу.
  a: Pt;
  b: Pt;
};

export type InnerPath = { layer: string; closed: boolean; pts: Pt[] };

// Потолок на точку внутренней геометрии одной детали. Лекальные файлы бывают с тысячами
// вершин на кривых, и тащить их все в главный поток незачем: это картинка для человека, а не
// геометрия для движка. Что не поместилось — честно считается и называется.
// Cost it bounds: points packed per piece into the worker → main-thread buffer (piece-transfer.ts)
// and drawn on every preview / sheet. The real 4-size pattern peaks at ~650 points per piece.
export const MAX_INNER_POINTS = 4000;

/**
 * Fits a piece's internal paths into `budget` points without cutting any path mid-line. Short
 * paths (pocket marks, folds, notches — what the fusing mapper and the seams anchor on) are kept
 * whole first, smallest first, so dense artwork on one size cannot push them out; paths that do not
 * fit whole share what is left and are evenly thinned, keeping both ends and `closed`. A path whose
 * share is below its minimum (2 points, 3 closed) is dropped whole. The file's order is kept.
 */
export function budgetInnerPaths(paths: readonly InnerPath[], budget: number): InnerPath[] {
  const total = paths.reduce((sum, path) => sum + path.pts.length, 0);
  if (total <= budget) return [...paths];
  const order = paths
    .map((_, index) => index)
    .sort((a, b) => paths[a].pts.length - paths[b].pts.length);
  const out: (InnerPath | null)[] = paths.map(() => null);
  let left = budget;
  let at = 0;
  for (; at < order.length && paths[order[at]].pts.length <= left; at++) {
    out[order[at]] = paths[order[at]];
    left -= paths[order[at]].pts.length;
  }
  const rest = order.slice(at);
  rest.forEach((index, k) => {
    const path = paths[index];
    const share = Math.floor(left / (rest.length - k));
    if (share < (path.closed ? 3 : 2)) return;
    const pts = thinPath(path.pts, share, path.closed);
    out[index] = { ...path, pts };
    left -= pts.length;
  });
  return out.filter((path): path is InnerPath => path !== null);
}

function thinPath(pts: readonly Pt[], count: number, closed: boolean): Pt[] {
  if (pts.length <= count) return [...pts];
  // A closed path has no end to keep: spread `count` vertices round it. An open one keeps both ends.
  return closed
    ? Array.from({ length: count }, (_, i) => pts[Math.floor((i * pts.length) / count)])
    : Array.from(
        { length: count },
        (_, i) => pts[Math.round((i * (pts.length - 1)) / (count - 1))],
      );
}

// Свёрла конвертера — квадрат 1×1 см на слое внутренних линий (pattern-import write/plan.ts
// DRILL_SQUARE_MM = 10) или кружок пуговицы: замкнутый 20-угольник до 1.5 см (write/r2000.ts
// drillCircle — как рисует CLO). Здесь только чтобы СЧИТАТЬ их, не рисовать.
export const DRILL_SQUARE_CM = 1;
const DRILL_SQUARE_TOL_CM = 0.05;
const DRILL_CIRCLE_MAX_CM = 1.5;

// СЧЁТ ВНУТРЕННЕЙ ГЕОМЕТРИИ БЕЗ ПОТОЛКА (F14f, Codex R2). `inner` — картинка, урезанная бюджетом
// MAX_INNER_POINTS: шов на 5001 вершину съедает его целиком, и надсечка за ним в `inner` не попадает.
// Кто СУДИТ по числу надсечек и свёрл (сверка манифеста с чертежом), считает здесь: те же пути, что
// пошли бы в `inner` без бюджета, по слою — сколько путей и сколько из них квадратов свёрл.
// Since budgetInnerPaths an over-budget path is thinned, not cut, and short paths always fit; the
// tally still stays the count to judge by (a path can be dropped when its share is too small).
export type InnerTally = Record<string, { paths: number; drillSquares: number }>;

export function isDrillSquare(c: { closed: boolean; pts: readonly Pt[] }): boolean {
  if (!c.closed) return false;
  const q = bounds(c.pts);
  const w = q.maxX - q.minX;
  const h = q.maxY - q.minY;
  if (c.pts.length === 4)
    return (
      Math.abs(w - DRILL_SQUARE_CM) <= DRILL_SQUARE_TOL_CM &&
      Math.abs(h - DRILL_SQUARE_CM) <= DRILL_SQUARE_TOL_CM
    );
  // с допуском: Ø15 мм после мм → см выходит шириной 1.5000000000000018 (зависит от координаты)
  const max = DRILL_CIRCLE_MAX_CM + DRILL_SQUARE_TOL_CM;
  if (c.pts.length < 8 || w > max || h > max) return false;
  // кружок: все вершины на одном расстоянии от центра рамки
  const cx = (q.minX + q.maxX) / 2;
  const cy = (q.minY + q.maxY) / 2;
  const r = c.pts.map((p) => Math.hypot(p.x - cx, p.y - cy));
  return Math.max(...r) - Math.min(...r) <= DRILL_SQUARE_TOL_CM;
}

export type RawPiece = {
  name: string;
  // The DXF block this piece came from, or null for the loose-entity pool. Kept SEPARATE from
  // `name` (which falls back to a placeholder label for display): downstream this is the key
  // cut-piece aliases match on, so it must never be a fallback string that a real block could
  // also spell.
  blockName: string | null;
  // The DXF layer this contour was drawn on. A block routinely carries the SAME piece twice —
  // the sewing line and the cutting line on different layers — and which of them is the piece
  // cannot be decided here: it takes seeing every size at once. Measured on a real graded file,
  // layer 1 held one ungraded contour repeated in all five size blocks while layer 14 graded
  // properly, so trusting layer 1 (as this did) made every size come out identical.
  layer: string;
  // Кандидаты в долевую из ЭТОГО блока. Одни и те же у всех контуров блока: долевая
  // принадлежит детали, а не тому, по какой линии её кроят.
  grain: GrainCandidate[];
  // Внутренняя геометрия детали со слоями: линия шва (припуск виден как зазор между ней и
  // линией кроя), надсечки, свёрла, вытачки, базовые линии. Раньше всё это умирало здесь —
  // keepOutermost выбрасывал внутренние контуры, а мелкие отсекались по площади, — и раскройщик
  // получал маркер без единой надсечки. Координаты АБСОЛЮТНЫЕ чертёжные, как у poly до
  // нормализации.
  inner: InnerPath[];
  // Число путей `inner` по слоям БЕЗ бюджета точек (см. InnerTally).
  innerTally: InnerTally;
  poly: Pt[]; // CCW, cm, absolute drawing coords (normalized later)
};

function keepOutermost(loops: ClosedLoop[]): { roots: ClosedLoop[]; dropped: number } {
  const bbs = loops.map((l) => bounds(l.pts));
  // Hoisted out of the O(n²) scan — area() itself is O(v), and a blockless file can carry
  // hundreds of loops with hundreds of vertices each.
  const areas = loops.map((l) => area(l.pts));
  const roots: ClosedLoop[] = [];
  let dropped = 0;
  for (let i = 0; i < loops.length; i++) {
    let contained = false;
    for (let j = 0; j < loops.length && !contained; j++) {
      if (i === j) continue;
      const bi = bbs[i];
      const bj = bbs[j];
      const bboxInside =
        bi.minX >= bj.minX - 1e-6 &&
        bi.maxX <= bj.maxX + 1e-6 &&
        bi.minY >= bj.minY - 1e-6 &&
        bi.maxY <= bj.maxY + 1e-6;
      if (!bboxInside) continue;
      // Same bbox both ways = duplicate handled elsewhere; strict containment needs PIP.
      if (areas[i] >= areas[j]) continue;
      if (pointInPolygon(loops[i].pts[0], loops[j].pts)) contained = true;
    }
    if (contained) dropped++;
    else roots.push(loops[i]);
  }
  return { roots, dropped };
}

function dedupeLoops(loops: ClosedLoop[]): ClosedLoop[] {
  const out: ClosedLoop[] = [];
  const sigs: Array<{ a: number; b: ReturnType<typeof bounds> }> = [];
  for (const l of loops) {
    const a = area(l.pts);
    const bb = bounds(l.pts);
    const dup = sigs.some(
      (s) =>
        Math.abs(s.a - a) <= s.a * 0.005 &&
        Math.abs(s.b.minX - bb.minX) < 0.05 &&
        Math.abs(s.b.minY - bb.minY) < 0.05 &&
        Math.abs(s.b.maxX - bb.maxX) < 0.05 &&
        Math.abs(s.b.maxY - bb.maxY) < 0.05,
    );
    if (dup) continue;
    sigs.push({ a, b: bb });
    out.push(l);
  }
  return out;
}

// One group (block instance or the loose pool) → pieces.
export function groupToPieces(
  group: EntityGroup,
  tolChain: number,
  warnings: string[],
  converter = false,
): RawPiece[] {
  const label = group.blockName ?? 'model';

  // Кандидаты в долевую: прямые незамкнутые отрезки. Двухточечные — потому что долевую рисуют
  // одной линией; ломаная из восьми точек на том же слое (встречается на слое внутренних линий)
  // это уже не она. Исключение — СТРЕЛКА CLO (grain-arrow.ts): три вершины, древко P0→P1 и
  // усик назад; долевая — это древко. Надсечки из POINT (notch) кандидатами не бывают никогда.
  const grain: GrainCandidate[] = [];
  for (const c of group.chains) {
    if (c.closed || c.notch) continue;
    // Стрелка — только внутри блока: у «россыпи» подетальной долевой нет вовсе (grain.ts её не
    // читает), а наш плоттерный DXF несёт там трёхточечные выноски подписей.
    if (c.pts.length !== 2 && !(group.blockName != null && isGrainArrow(c.pts))) continue;
    const dx = c.pts[1].x - c.pts[0].x;
    const dy = c.pts[1].y - c.pts[0].y;
    const lengthCm = Math.hypot(dx, dy);
    if (lengthCm < 1) continue; // засечка или мусор, не долевая
    let angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
    // Ось, а не вектор: −30° и 150° — одна и та же долевая.
    angleDeg = ((angleDeg % 180) + 180) % 180;
    grain.push({ layer: c.layer, angleDeg, lengthCm, a: c.pts[0], b: c.pts[1] });
  }

  // Chained PER LAYER, not with layer 1 winning outright. Two reasons. A contour belongs to one
  // layer, so joining open chains ACROSS layers can only invent geometry that is in no file. And
  // the old preference silently answered a question it had no business answering: it returned the
  // layer-1 contour and threw the rest away, so a file whose layer 1 is not graded (a real one:
  // layer 1 identical in all five size blocks, layer 14 grading correctly) reported every size as
  // the same piece. Emitting one candidate PER LAYER moves that choice to where all the sizes are
  // visible at once.
  //
  // Fallback for files that split one contour across layers: chain everything together, which is
  // what the old code did whenever layer 1 was absent.
  const byLayer = new Map<string, LayeredChain[]>();
  // POINT-надсечки — не контур: в сшивку их не пускаем (без них разбор ровно прежний).
  const contourChains = group.chains.some((c) => c.notch)
    ? group.chains.filter((c) => !c.notch)
    : group.chains;
  for (const c of contourChains) {
    const list = byLayer.get(c.layer) ?? [];
    list.push(c);
    byLayer.set(c.layer, list);
  }
  let perLayer: ClosedLoop[][] = [];
  for (const chains of byLayer.values()) {
    const loops = chainLoops(chains, tolChain, []).loops;
    if (loops.length > 0) perLayer.push(loops);
  }
  if (perLayer.length === 0) {
    const all = chainLoops(contourChains, tolChain, warnings).loops;
    if (all.length > 0) perLayer = [all];
  }

  // Счёт всей внутренней геометрии группы — один раз; у детали из него вычитаются её собственный
  // слой и её близнецы надсечек (ровно те пути, что цикл ниже не кладёт в `inner`).
  const groupTally: InnerTally = {};
  const drillAt: boolean[] = [];
  for (let ci = 0; ci < group.chains.length; ci++) {
    const c = group.chains[ci];
    drillAt.push(isDrillSquare(c));
    if (c.pts.length < 2) continue;
    const t = (groupTally[c.layer] ??= { paths: 0, drillSquares: 0 });
    t.paths++;
    if (drillAt[ci]) t.drillSquares++;
  }

  const pieces: RawPiece[] = [];
  let small = 0;
  for (const group0 of perLayer) {
    // Area floor: drills, notches, buttonholes.
    const before = group0.length;
    let loops = group0.filter((l) => area(l.pts) >= MIN_PIECE_AREA_CM2);
    small += before - loops.length;

    // Deduped and nested-filtered WITHIN the layer. Across layers both are wrong now: the sewing
    // line sits inside the cutting line, so a cross-layer keepOutermost would drop exactly the
    // graded contour this exists to keep, and a cross-layer dedupe would erase whichever of the
    // two happened to coincide on one size — making that piece vanish for one layer only.
    loops = dedupeLoops(loops);
    const { roots } = keepOutermost(loops);
    // A block instance is ONE piece per layer: keep the largest root, the rest are stray
    // annotation shapes. The loose pool has no such promise — every root is its own piece.
    const chosen =
      group.blockName != null
        ? roots.length > 0
          ? [roots.reduce((m, l) => (area(l.pts) > area(m.pts) ? l : m))]
          : []
        : roots;

    for (const loop of chosen) {
      const cleaned = sanitizeLoop(stripDegenerate(loop.pts, 1e-4));
      if (!cleaned || area(cleaned) < MIN_PIECE_AREA_CM2) continue;
      // Внутренняя геометрия = всё, что НЕ на слое самого контура. Для детали, взятой по линии
      // шва (слой 14), сюда попадает и линия кроя (слой 1) — то есть припуск виден как зазор
      // между двумя линиями, а не как число, которое надо кому-то верить.
      const candidates: InnerPath[] = [];
      // Одна надсечка — один путь: CLO пишет её дважды (на линии кроя и на линии шва, или точной
      // копией). Остаётся та, что лежит на контуре ЭТОЙ детали (notch.ts).
      // Our writer emits one layer-4 entity per notch, including overlapping slits.
      const twins = converter ? new Set<number>() : duplicateNotches(group.chains, cleaned);
      const innerTally: InnerTally = {};
      for (const [layer, t] of Object.entries(groupTally))
        if (layer !== loop.layer) innerTally[layer] = { ...t };
      for (const ci of twins) {
        const c = group.chains[ci];
        const t = innerTally[c.layer];
        if (!t || c.pts.length < 2) continue;
        t.paths--;
        if (drillAt[ci]) t.drillSquares--;
      }
      for (let ci = 0; ci < group.chains.length; ci++) {
        const c = group.chains[ci];
        if (c.layer === loop.layer || c.pts.length < 2 || twins.has(ci)) continue;
        candidates.push({ layer: c.layer, closed: c.closed, pts: c.pts });
      }
      const inner = budgetInnerPaths(candidates, MAX_INNER_POINTS);
      pieces.push({
        name: label,
        blockName: group.blockName,
        layer: loop.layer,
        grain,
        inner,
        innerTally,
        poly: ensureCCW(cleaned),
      });
    }
  }
  if (small > 0 && group.blockName == null) {
    warnings.push(`${small} small contours (< ${MIN_PIECE_AREA_CM2} cm²) dropped`);
  }
  return pieces;
}
