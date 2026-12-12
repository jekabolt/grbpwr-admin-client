import { patternImportDxfPhaseECadTablePieceKeyV1 } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import { fashionCraftAttachment, type FashionCraftAttachment } from './fashioncraft-attachment';
import type { FashionCraftInput } from './fashioncraft-input';
import type { ShirtFixture } from './fixture';

type Vec2 = readonly [number, number];
type Piece = ShirtFixture['pieces'][number];

export type FashionCraftFacingStitch = Readonly<{
  id: string;
  a: FashionCraftAttachment;
  b: FashionCraftAttachment;
}>;

const shellId = 'CLR_3';
const facingId = 'CLR_4';
const sections = 24;
const inboardMm = 4;

/** Anchor 4 mm inside the matching cut edges so the facing can be caught at the neckline. */
function necklineStation(piece: Piece, startArc: number, station: number, winding: number): Vec2 {
  const ring = piece.contours[0].vertices;
  const arc = startArc + (1 - startArc) * station;
  const index = ring.findLastIndex(({ normalizedArc }) => normalizedArc <= arc);
  const a = ring[index]!;
  const b = ring[index + 1] ?? { pointMm: ring[0]!.pointMm, normalizedArc: 1 };
  const t = (arc - a.normalizedArc) / (b.normalizedArc - a.normalizedArc);
  const dx = b.pointMm.x - a.pointMm.x;
  const dy = b.pointMm.y - a.pointMm.y;
  const length = Math.hypot(dx, dy);
  return [
    (a.pointMm.x + dx * t - (winding * inboardMm * dy) / length) * 0.001,
    (a.pointMm.y + dy * t + (winding * inboardMm * dx) / length) * 0.001,
  ];
}

export function defaultCollarOuterSeam(fixture: ShirtFixture) {
  return fixture.seams.find(
    ({ sideA, sideB }) => sideA.pieceId === shellId && sideB.pieceId === facingId,
  );
}

function ringWinding(piece: Piece) {
  const ring = piece.contours[0].vertices;
  return Math.sign(
    ring.reduce((area, { pointMm: a }, i) => {
      const b = ring[(i + 1) % ring.length]!.pointMm;
      return area + a.x * b.y - a.y * b.x;
    }, 0),
  );
}

/** The recorded outer collar seam leaves the complementary neckline edge of the facing free. */
export function prepareFashionCraftCollarFacing(
  fixture: ShirtFixture,
  input: FashionCraftInput,
): readonly FashionCraftFacingStitch[] {
  const shell = fixture.pieces.find(({ pieceId }) => pieceId === shellId);
  const facing = fixture.pieces.find(({ pieceId }) => pieceId === facingId);
  const outer = defaultCollarOuterSeam(fixture);
  if (!shell || !facing || !outer) throw new Error('Collar facing geometry is unavailable.');
  if (outer.direction !== 'same' || outer.sideA.range[0] !== 0 || outer.sideB.range[0] !== 0) {
    throw new Error(
      'This collar facing expects a same-direction outer seam at the start of each cut.',
    );
  }
  const shellWinding = ringWinding(shell);
  const facingWinding = ringWinding(facing);
  return Array.from({ length: sections - 1 }, (_, index) => {
    // The existing outer seam already joins the endpoints of both neckline edges.
    const station = (index + 1) / sections;
    return {
      id: `collar-facing-neckline-${index + 1}`,
      a: fashionCraftAttachment(
        input,
        shellId,
        necklineStation(shell, outer.sideA.range[1], station, shellWinding),
      ),
      b: fashionCraftAttachment(
        input,
        facingId,
        necklineStation(facing, outer.sideB.range[1], station, facingWinding),
      ),
    };
  });
}

/** Prepare an optional fitting constraint from the matching guides on both collar layers. */
export function prepareFashionCraftCollarRoll(
  fixture: ShirtFixture,
  input: FashionCraftInput,
): readonly FashionCraftFacingStitch[] {
  const patternMarks = (pieceId: string, rightPath: number, leftPath: number) => {
    const piece = fixture.pieces.find(({ pieceId: id }) => id === pieceId);
    if (!piece) throw new Error(`Missing collar panel ${pieceId}.`);
    const key = patternImportDxfPhaseECadTablePieceKeyV1(piece.pieceId, piece.pieceLineKey);
    const features = fixture.pieceFeatures.get(key);
    const guide = (pathId: number) => {
      const curve = features?.internal.find(({ ranges }) =>
        ranges.some(({ path }) => path === pathId),
      );
      if (!curve || curve.pts.length < 2)
        throw new Error('Missing collar roll guide on ' + pieceId);
      return curve.pts;
    };
    return { right: guide(rightPath), left: guide(leftPath) };
  };
  // The DXF stores a same-shaped pair of shorter curved guides on each collar chart.
  const shell = patternMarks(shellId, 78, 79);
  const facing = patternMarks(facingId, 127, 128);
  const centerX = shell.right.at(-1)!.x;
  const facingOffsetMm = facing.right.at(-1)!.y - shell.right.at(-1)!.y;
  const sortedChart = (chart: typeof shell) =>
    [chart.left, chart.right].map((curve) => [...curve].sort((a, b) => a.x - b.x));
  const [shellLeft, shellRight] = sortedChart(shell);
  const [facingLeft, facingRight] = sortedChart(facing);
  const interpolate = (curve: typeof shellLeft, x: number) => {
    const index = curve.findIndex((point) => point.x >= x - 1e-9);
    if (index < 0 || x < curve[0]!.x - 1e-9) {
      throw new Error('Collar roll stitch falls outside the marked line.');
    }
    const b = curve[index]!;
    if (index === 0) return b.y;
    const a = curve[index - 1]!;
    return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
  };

  return Array.from({ length: 9 }, (_, index) => {
    const stationOffset = index - 4;
    const x = stationOffset === 0 ? centerX : Math.round(centerX + stationOffset * 50);
    const yShell = interpolate(stationOffset < 0 ? shellLeft : shellRight, x);
    const yFacing = interpolate(stationOffset < 0 ? facingLeft : facingRight, x);
    if (Math.abs(yFacing - yShell - facingOffsetMm) > 0.001) {
      throw new Error('Collar roll guides do not match.');
    }
    return {
      id: 'collar-facing-marked-roll-' + (index + 1),
      a: fashionCraftAttachment(input, shellId, [x * 0.001, yShell * 0.001]),
      b: fashionCraftAttachment(input, facingId, [x * 0.001, yFacing * 0.001]),
    };
  });
}
