import { SKELETON, type Pt2 } from 'lib/assembly-skeleton/types';
import { sideOf, reflect } from 'lib/folds/folded';
import { dist } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { toPieceFraction, fromPieceFraction } from './pattern-marks';
import { shirtConstructionFeatures } from './sewing';
import { checkFastenerFit, shirtFastenerSchema, type ShirtFastener } from './fasteners';
import type { LayerCard } from './sheet-layers';

type Mark = { pts: readonly ShirtPoint[]; closed?: boolean };
type Panel = ShirtFixture['pieces'][number];
type Fold = { a: Pt2; b: Pt2; side: 1 | -1 };
type Station = { centre: ShirtPoint; mate: ShirtPoint; angle: number };

const xy = (p: ShirtPoint): Pt2 => [p.x, p.y];
const near = (a: ShirtPoint, b: ShirtPoint) => dist(a, b) <= SKELETON.resampleMm;

// A lone line, notch or circle is not a fastening. Look for an
// straight slit with three transverse ticks, or a full
// circle with a cross. Its mate on the turned ply must agree too.
export function markedRow(
  marks: readonly Mark[],
  fold: Fold,
  role: 'button' | 'hole',
  size: number,
) {
  const segments = marks
    .filter((m) => m.pts.length === 2)
    .map(({ pts }) => {
      const [a, b] = pts as [ShirtPoint, ShirtPoint];
      return {
        a,
        b,
        centre: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        length: dist(a, b),
        horizontal: Math.abs(a.y - b.y) <= SKELETON.resampleMm,
        vertical: Math.abs(a.x - b.x) <= SKELETON.resampleMm,
      };
    })
    .filter((s) => s.length > SKELETON.resampleMm);
  const turned = (p: ShirtPoint) => sideOf(fold.a, fold.b, xy(p)) === fold.side;
  const vertical = segments.filter((s) => s.vertical);
  const results: Station[] = [];
  for (const { a, b, centre, length, horizontal } of segments) {
    if (!horizontal || turned(centre) || !vertical.some((t) => near(t.centre, centre))) continue;
    if (role === 'hole') {
      if (length < size || ![a, b].every((p) => vertical.some((t) => near(t.centre, p)))) continue;
    } else {
      const circles = marks.filter(
        (m) =>
          m.closed &&
          m.pts.length >= 3 &&
          m.pts.every((p, i) => {
            const q = m.pts[(i + 1) % m.pts.length]!;
            const middle = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
            const radius = dist(m.pts[0]!, centre);
            return [p, middle].every(
              (pt) => Math.abs(dist(pt, centre) - radius) <= SKELETON.resampleMm,
            );
          }),
      );
      if (circles.length !== 1 || dist(circles[0]!.pts[0]!, centre) * 2 < size) continue;
    }
    const mates = segments.filter((s) => {
      if (!turned(s.centre) || s.length < size) return false;
      const [x, y] = reflect(xy(s.centre), fold.a, fold.b);
      return near({ x, y }, centre);
    });
    if (mates.length === 1)
      results.push({
        centre,
        mate: mates[0]!.centre,
        angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
      });
  }
  return results.sort((a, b) => b.centre.y - a.centre.y);
}

// In an assembly the buttonholes can be cut in one piece, while the
// buttons are sewn onto a completed unit. Follow the actual inputs of
// each step, retaining a row only when both operations identify it.
type Step = LayerCard['operations'][number];
type Row = { panel: Panel; points: Station[]; step: Step; members: Set<string> };
export function sheetFasteners(fixture: ShirtFixture): ShirtFastener[] {
  const sheets = fixture.sheetLayers,
    card = sheets?.card;
  if (!card || !sheets?.folds?.length || !card.operations.some((op) => op.fastening)) return [];
  const units = new Map(card.pieces.map((p) => [p.lineKey, new Set([p.lineKey])]));
  const rows: Row[] = [];
  const folds = sheets.folds;
  for (const step of [...card.operations].sort((a, b) => a.operationNumber - b.operationNumber)) {
    const keys = step.inputKeys?.length ? step.inputKeys : step.pieceLineKeys;
    if (!keys?.length || keys.some((k) => !units.has(k))) continue;
    const members = new Set(keys.flatMap((k) => [...units.get(k)!]));
    if (step.outputUnitKey) units.set(step.outputUnitKey, members);
    const spec = step.fastening;
    if (!spec) continue;
    const choices: Row[] = [];
    for (const panel of fixture.pieces) {
      const line = sheets.lineByPiece.get(panel.pieceId);
      if (!line || !members.has(line)) continue;
      const turns = folds.filter((m) => m.pieceId === panel.pieceId && m.clothFold?.preFold);
      const turn = turns[0];
      if (turns.length !== 1 || turn?.points.length !== 2 || !turn.clothFold) continue;
      if (
        !card.operations.some(
          (op) => op.operationNumber < step.operationNumber && op.foldKeys?.includes(turn.id),
        )
      )
        continue;
      const [a, b] = turn.points.map((pt) => xy(fromPieceFraction(panel, pt)));
      const marks = shirtConstructionFeatures(fixture, panel.pieceId)?.internal ?? [];
      const points = markedRow(
        marks,
        { a: a!, b: b!, side: turn.clothFold.side },
        spec.role,
        spec.size,
      );
      if (points.some((p, i) => i && near(p.centre, points[i - 1]!.centre))) continue;
      if (points.length === spec.count) choices.push({ panel, points, step, members });
    }
    if (choices.length === 1) rows.push(choices[0]!);
  }
  const pairs: ShirtFastener[] = [];
  const matches = (button: Row, hole: Row) => {
    const line = sheets.lineByPiece.get(hole.panel.pieceId);
    if (
      !line ||
      !button.members.has(line) ||
      button.panel === hole.panel ||
      button.points.length !== hole.points.length ||
      button.step.operationNumber <= hole.step.operationNumber
    )
      return false;
    const offset = (row: Row, i: number) => ({
      x: row.points[i]!.centre.x - row.points[0]!.centre.x,
      y: row.points[i]!.centre.y - row.points[0]!.centre.y,
    });
    return button.points.every((_, i) => near(offset(button, i), offset(hole, i)));
  };
  const buttons = rows.filter((r) => r.step.fastening?.role === 'button');
  const holes = rows.filter((r) => r.step.fastening?.role === 'hole');
  for (const button of buttons) {
    const mates = holes.filter((hole) => matches(button, hole)),
      hole = mates[0];
    const head = button.step.fastening,
      slit = hole?.step.fastening;
    if (
      mates.length !== 1 ||
      !hole ||
      buttons.filter((row) => matches(row, hole)).length !== 1 ||
      head?.role !== 'button' ||
      slit?.role !== 'hole' ||
      head.size > slit.size
    )
      continue;
    const groupId = 'sheet-buttons-' + button.step.operationNumber;
    const station = (row: Row, i: number) => ({
      pieceId: row.panel.pieceId,
      point: toPieceFraction(row.panel, row.points[i]!.centre),
    });
    try {
      const group = hole.points.map(({ angle }, i) => {
        const pair = shirtFastenerSchema.parse({
          id: groupId + '-' + i,
          name: 'button ' + (i + 1),
          diameterMm: head.size,
          holeAngle: angle,
          finish: {
            button: head.style,
            hole: 'straight',
            holeLengthMm: slit.size,
            color: head.color,
            sewing: head.sewing,
            groupId,
          },
          a: station(button, i),
          b: station(hole, i),
        });
        checkFastenerFit(fixture, pair);
        return pair;
      });
      pairs.push(...group);
    } catch {
      /* An incomplete row is not a closure. Keep the pattern marks. */
    }
  }
  return pairs;
}

// A sewn button may have a separate registration mark on its return.
// Keep the original sewing point on the fixed ply. The other point must
// come from the drawing, not from reflecting an arbitrary user button.
export function sewnButtonReturns(fixture: ShirtFixture, pieceId: string) {
  const found = new Map<string, ShirtPoint>();
  const sheets = fixture.sheetLayers;
  const panel = fixture.pieces.find((p) => p.pieceId === pieceId);
  const folds = fixture.authoredPatternMarks?.filter(
    (m) => m.pieceId === pieceId && m.clothFold && !m.skipFitting,
  );
  const fold = folds?.[0],
    spec = fold?.clothFold;
  if (
    !sheets?.fasteners?.length ||
    !panel ||
    folds?.length !== 1 ||
    !fold ||
    !spec?.preFold ||
    !spec.beforeSewing ||
    spec.angle !== 180 ||
    spec.innerLayer ||
    spec.taper ||
    fold.points.length !== 2
  )
    return found;
  const seed = sheets.folds?.find((m) => m.id === fold.id && m.pieceId === pieceId);
  if (
    !seed?.clothFold ||
    seed.clothFold.side !== spec.side ||
    seed.clothFold.toward !== spec.toward ||
    seed.points.length !== 2 ||
    seed.points.some((p, i) => dist(p, fold.points[i]!) !== 0)
  )
    return found;
  const [a, b] = fold.points.map((p) => xy(fromPieceFraction(panel, p)));
  if (dist(fold.points[0]!, fold.points[1]!) === 0) return found;
  const marks = shirtConstructionFeatures(fixture, pieceId)?.internal;
  if (!marks) return found;
  const rows = new Map<number, Station[]>();
  for (const pair of fixture.authoredFasteners ?? []) {
    if (pair.a.pieceId !== pieceId) continue;
    const original = sheets.fasteners.find((p) => p.id === pair.id);
    if (
      !original ||
      original.a.pieceId !== pieceId ||
      original.diameterMm !== pair.diameterMm ||
      dist(original.a.point, pair.a.point) !== 0
    )
      continue;
    let row = rows.get(pair.diameterMm);
    if (!row) {
      row = markedRow(marks, { a: a!, b: b!, side: spec.side }, 'button', pair.diameterMm);
      rows.set(pair.diameterMm, row);
    }
    const match = row.filter((p) => dist(toPieceFraction(panel, p.centre), pair.a.point) === 0);
    if (match.length === 1) found.set(pair.id, match[0]!.mate);
  }
  return found;
}
