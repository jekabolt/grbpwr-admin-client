import collarStart from './draft-m-collar-start.json';
import type { FashionCraftFinishedScene } from './fashioncraft-finished-back';
import type { FashionCraftInput } from './fashioncraft-input';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { simplify } from 'lib/pattern-import/write/geom';
import { layerGuidePath, type ShirtLayerGuide } from './layer-guides';
import { stageAuthoredCollarTurnover } from './fashioncraft-collar-turnover';
import type { ShirtReference } from './shirt-reference';
import type { ShirtPlacement } from './simulation';

type Vec2 = readonly [number, number];
type Triple = readonly [number, number, number];
type Panel = FashionCraftInput['panels'][number];
type Piece = ShirtFixture['pieces'][number];
type RollTarget = Readonly<{ vertex: number; weight: number; stand: boolean }>;
type RollPanel = Readonly<{
  curve: readonly Vec2[];
  facing: boolean;
  vertices: readonly RollTarget[];
}>;

export type FashionCraftCollarForming = Readonly<{
  support: Triple;
  supportLocal: number;
  neckline: readonly number[];
  panels: readonly RollPanel[];
  edges: readonly Vec2[];
  radiusM: number;
  turnDegrees: number;
  pressGain: number;
  takeFormedRest: boolean;
  afterDrapeFrames: number;
  formingFrames: number;
}>;

const owns = (panel: Panel, vertex: number) =>
  vertex >= panel.vertexStart && vertex < panel.vertexStart + panel.vertexCount;

export function usesLayerAssemblyCollarStart(
  shell: ShirtPlacement | undefined,
  reference: ShirtPlacement | undefined,
) {
  // The documented Layer assembly layout stages the shell at the neckline.
  const translation = [0, 1.525, 0.206] as const;
  return Boolean(
    shell &&
      reference &&
      shell.translationM.every((value, i) => value === translation[i]) &&
      shell.rotationRowMajor.every((value, i) => value === reference.rotationRowMajor[i]),
  );
}

/** Preset initial collar pose from physical preforming of the documented M chart. */
function applyDraftMCollarStart(
  vertices: FashionCraftInput['vertices'],
  panels: readonly [Panel, Panel],
): FashionCraftInput['vertices'] | undefined {
  const rows = [collarStart.facing, collarStart.outer] as const;
  const formed = [...vertices];
  for (const [ply, panel] of panels.entries()) {
    const part = rows[ply]!;
    if (part.length !== panel.vertexCount) return undefined;
    for (const [offset, [u, v, x, y, z]] of part.entries()) {
      const index = panel.vertexStart + offset;
      const vertex = vertices[index]!;
      // Equivalent sewing contours can differ by roundoff when rebuilt from their marks.
      if (Math.abs(vertex.flat[0] - u!) > 1e-12 || Math.abs(vertex.flat[1] - v!) > 1e-12)
        return undefined;
      formed[index] = { ...vertex, world: [x!, y!, z!] };
    }
  }
  return formed;
}

function registerFacing(
  scene: FashionCraftFinishedScene,
  shell: Panel,
  facing: Panel,
): FashionCraftInput['vertices'] {
  const faces = scene.triangles.filter((face) => owns(shell, face[0]));
  const lowerY = (panel: Panel) =>
    Math.min(
      ...scene.vertices
        .slice(panel.vertexStart, panel.vertexStart + panel.vertexCount)
        .map(({ flat }) => flat[1]),
    );
  const height = lowerY(facing) - lowerY(shell);
  return scene.vertices.map((vertex, i) => {
    if (!owns(facing, i)) return vertex;
    const [x, y] = vertex.flat;
    let nearest: { face: Triple; weights: Triple; overhang: number } | undefined;
    for (const face of faces) {
      const [a, b, c] = face.map((node) => scene.vertices[node]!.flat) as [Vec2, Vec2, Vec2];
      const ux = b[0] - a[0],
        uy = b[1] - a[1],
        vx = c[0] - a[0],
        vy = c[1] - a[1];
      const determinant = ux * vy - uy * vx;
      if (Math.abs(determinant) < 1e-14) continue;
      const dx = x - a[0],
        dy = y - height - a[1];
      const u = (dx * vy - dy * vx) / determinant;
      const v = (ux * dy - uy * dx) / determinant;
      const weights = [1 - u - v, u, v] as const;
      const overhang = Math.max(0, ...weights.map((weight) => -weight));
      if (!nearest || overhang < nearest.overhang) nearest = { face, weights, overhang };
      if (overhang < 1e-6) break;
    }
    if (!nearest || nearest.overhang > 0.25)
      throw new Error('Collar facing is too far from the registered shell chart.');
    const { face, weights } = nearest;
    const at = (axis: 0 | 1 | 2) =>
      face.reduce(
        (sum, node, corner) => sum + scene.vertices[node]!.world[axis] * weights[corner]!,
        0,
      );
    // Both layers start in the authored XZ plane, separated by the material depth.
    return { ...vertex, world: [at(0), at(1) - 0.004, at(2)] as const };
  });
}

function authoredRollGuides(fixture: ShirtFixture, shell: string, facing: string) {
  const paired = (a: string, b: string) =>
    (a === shell && b === facing) || (a === facing && b === shell);
  return (fixture.layerGuides ?? []).filter(
    ({ name, a, b }) =>
      (name === 'Collar guide 2' || name === 'Collar guide 3') && paired(a.pieceId, b.pieceId),
  );
}

function authoredRollPath(
  fixture: ShirtFixture,
  guides: readonly ShirtLayerGuide[],
  pieceId: string,
) {
  const line = new Map<number, ShirtPoint>();
  for (const { a, b } of guides) {
    const end = a.pieceId === pieceId ? a : b;
    for (const { x, y } of layerGuidePath(fixture, end)) {
      const station = Math.round(x * 1e5) * 1e-5;
      line.set(station, { x: station, y });
    }
  }
  return [...line.values()].sort((a, b) => a.x - b.x);
}

const rollRowsMm = [0, 8, 16] as const;
const leafRowsMm = [24, 34] as const;
const cutEdgeGripWeight = 2.45;
const leafGripDepthM = 0.021;

export function authoredCollarRollMeshPaths(
  fixture: ShirtFixture,
  pieceId: string,
  [shell, facing]: readonly [string, string],
) {
  if (pieceId !== shell && pieceId !== facing) return [];
  const guides = authoredRollGuides(fixture, shell, facing);
  if (new Set(guides.map(({ name }) => name)).size !== 2) return [];
  const source = simplify(authoredRollPath(fixture, guides, pieceId), false, 0.14);
  const samples = source.flatMap((a, i) => {
    const b = source[i + 1];
    if (!b) return [a];
    const subdivisions = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 15);
    return Array.from({ length: subdivisions }, (_, k) => ({
      x: a.x + ((b.x - a.x) * k) / subdivisions,
      y: a.y + ((b.y - a.y) * k) / subdivisions,
    }));
  });
  return [...rollRowsMm, ...leafRowsMm].map((offset) =>
    samples.map(({ x, y }) => ({ x, y: y + offset })),
  );
}

function restoreStagedRollWinding(
  scene: FashionCraftFinishedScene,
  vertices: FashionCraftInput['vertices'],
  fixture: ShirtFixture,
  panels: readonly [Panel, Panel],
): FashionCraftInput['vertices'] {
  const needle = new Set(scene.seams.flatMap(({ pairs }) => pairs.flat()));
  const ids = panels.map(({ id }) => id) as [string, string];
  const result = [...vertices];
  const key = ([x, y]: Vec2) => `${Math.round(x * 1e8)},${Math.round(y * 1e8)}`;
  const doubleArea = (a: Vec2, b: Vec2, c: Vec2) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (const panel of panels) {
    const rails = new Set(
      authoredCollarRollMeshPaths(fixture, panel.id, ids)
        .flat()
        .map(({ x, y }) => key([x * 0.001, y * 0.001])),
    );
    const isRail = (i: number) => !needle.has(i) && rails.has(key(vertices[i]!.flat));
    const staged = new Map<number, Vec2>();
    const projected = (i: number): Vec2 =>
      staged.get(i) ?? [vertices[i]!.world[0], vertices[i]!.world[2]];
    const faces = scene.triangles.filter(([first]) => owns(panel, first));
    // Re-triangulating the roll can put an interior rail sample across a triangle in the
    // curved initial layout. Restore the planar winding before those cloth layers activate.
    for (let pass = 0; pass < 75; pass++) {
      let changed = false;
      for (const face of faces) {
        const [a, b, c] = face.map(projected) as [Vec2, Vec2, Vec2];
        const [u, v, w] = face.map((i) => vertices[i]!.flat) as [Vec2, Vec2, Vec2];
        const deficit = Math.max(0.035 * doubleArea(u, v, w), 1e-10) - doubleArea(a, b, c);
        if (deficit <= 1e-12) continue;
        const gradients: readonly Vec2[] = [
          [b[1] - c[1], c[0] - b[0]],
          [c[1] - a[1], a[0] - c[0]],
          [a[1] - b[1], b[0] - a[0]],
        ];
        const moving = face.flatMap((vertex, i) =>
          isRail(vertex) ? [{ vertex, gradient: gradients[i]! }] : [],
        );
        const span = moving.reduce((sum, { gradient: [dx, dy] }) => sum + dx * dx + dy * dy, 0);
        if (span < 1e-14) throw new Error('Collar roll winding cannot preserve the sewn edge.');
        for (const {
          vertex,
          gradient: [dx, dy],
        } of moving) {
          const [x, y] = projected(vertex);
          staged.set(vertex, [x + (deficit * dx) / span, y + (deficit * dy) / span]);
        }
        changed = true;
      }
      if (!changed) break;
      if (pass === 74) throw new Error('Collar roll winding did not settle.');
    }
    for (const [i, [x, z]] of staged) {
      const old = vertices[i]!;
      if (Math.hypot(x - old.world[0], z - old.world[2]) > 0.002)
        throw new Error('Collar roll mesh needs a smaller shaping subdivision.');
      result[i] = { ...old, world: [x, old.world[1], z] };
    }
  }
  return result;
}

function findRollEdges(
  chart: readonly Vec2[],
  curve: readonly Vec2[],
  edgeCounts: Map<string, number>,
  rollY: (x: number) => number,
) {
  const direct = [...edgeCounts].flatMap(([key, count]): Vec2[] => {
    if (count !== 2) return [];
    const [a, b] = key.split(',').map(Number) as [number, number];
    const deltas = [a, b].map((i) => 1000 * (chart[i]![1] - rollY(chart[i]![0])));
    if (Math.abs(chart[a]![0] - chart[b]![0]) < 0.002) return [];
    return rollRowsMm.some((offset) => deltas.every((delta) => Math.abs(delta - offset) <= 0.2))
      ? [[a, b]]
      : [];
  });
  if (direct.length >= 50) return direct;
  const relativeHeight = (i: number) => chart[i]![1] - rollY(chart[i]![0]) - 0.008;
  const graph = new Map<number, [number, number][]>();
  for (const [key, count] of edgeCounts) {
    if (count !== 2) continue;
    const [a, b] = key.split(',').map(Number) as [number, number];
    const da = relativeHeight(a),
      db = relativeHeight(b);
    if (Math.max(Math.abs(da), Math.abs(db)) > 0.026) continue;
    const length = Math.hypot(chart[a]![0] - chart[b]![0], chart[a]![1] - chart[b]![1]);
    const cost = length * (1 + (da * da + db * db) / (2 * 0.007 ** 2));
    if (!graph.has(a)) graph.set(a, []);
    if (!graph.has(b)) graph.set(b, []);
    graph.get(a)!.push([b, cost]);
    graph.get(b)!.push([a, cost]);
  }
  const nearest = (x: number) => {
    const error = (i: number) => Math.hypot(chart[i]![0] - x, relativeHeight(i));
    return [...graph.keys()].toSorted((a, b) => error(a) - error(b))[0];
  };
  const begin = nearest(curve[0]![0] + 0.004);
  let end = nearest(curve.at(-1)![0] - 0.004);
  if (begin === undefined || end === undefined)
    throw new Error('The roll guides miss the collar mesh.');
  const previous = new Map<number, number>();
  const cost = new Map([[begin, 0]]);
  const remaining = new Set(graph.keys());
  while (remaining.size) {
    const current = [...remaining].toSorted(
      (a, b) => (cost.get(a) ?? Infinity) - (cost.get(b) ?? Infinity),
    )[0]!;
    remaining.delete(current);
    const currentCost = cost.get(current);
    if (current === end || currentCost === undefined) break;
    for (const [next, weight] of graph.get(current)!) {
      const trial = currentCost + weight;
      if (trial >= (cost.get(next) ?? Infinity)) continue;
      cost.set(next, trial);
      previous.set(next, current);
    }
  }
  if (!previous.has(end))
    throw new Error('No two-sided cloth edge follows the authored collar roll.');
  const edges: Vec2[] = [];
  while (end !== begin) {
    const from = previous.get(end)!;
    edges.push(end < from ? [end, from] : [from, end]);
    end = from;
  }
  return edges;
}

function rollPanel(
  scene: FashionCraftFinishedScene,
  fixture: ShirtFixture,
  guides: readonly ShirtLayerGuide[],
  piece: Piece,
  panel: Panel,
  facing: boolean,
) {
  const chart = scene.vertices.map(({ flat }) => flat);
  const curve = authoredRollPath(fixture, guides, panel.id).map(
    ({ x, y }): Vec2 => [x * 0.001, y * 0.001],
  );
  if (curve.length < 2) throw new Error('The collar needs two or more authored roll guide points.');
  const rollY = (x: number) => {
    const i = curve.findIndex(([u]) => u >= x);
    const upper = i < 0 ? curve.length - 1 : Math.max(1, i);
    const a = curve[upper - 1]!,
      b = curve[upper]!;
    const dx = b[0] - a[0];
    const offset = Math.min(
      dx + (upper === curve.length - 1 ? 0.012 : 0),
      Math.max(upper === 1 ? -0.012 : 0, x - a[0]),
    );
    return a[1] + ((b[1] - a[1]) * offset) / dx;
  };
  const edgeCounts = new Map<string, number>();
  for (const [a, b, c] of scene.triangles) {
    if (!owns(panel, a)) continue;
    for (const [u, v] of [
      [a, b],
      [b, c],
      [c, a],
    ] as const) {
      const key = u < v ? `${u},${v}` : `${v},${u}`;
      edgeCounts.set(key, (edgeCounts.get(key) ?? 0) + 1);
    }
  }
  const targets = new Map<number, RollTarget>();
  const cutBoundary = new Set<number>();
  for (const [key, count] of edgeCounts) {
    if (count !== 1) continue;
    for (const vertex of key.split(',').map(Number)) {
      cutBoundary.add(vertex);
      const [x, y] = chart[vertex]!;
      if (y - rollY(x) > leafGripDepthM) {
        targets.set(vertex, { vertex, weight: cutEdgeGripWeight, stand: false });
      }
    }
  }
  const center = (piece.cameraMm.minX + piece.cameraMm.maxX) * 0.0005;
  const ids = Array.from({ length: panel.vertexCount }, (_, i) => i + panel.vertexStart);
  for (const fromCenterMm of [-196, -166, -135, -105, -75, -38, 0, 38, 75, 105, 135, 166, 196]) {
    const x = center + fromCenterMm * 0.001;
    for (const depthMm of [2, 18, 37]) {
      const y = rollY(x) + depthMm * 0.001;
      const error = (i: number) => Math.hypot(chart[i]![0] - x, chart[i]![1] - y);
      const vertex = ids.toSorted((a, b) => error(a) - error(b))[0]!;
      if (error(vertex) > 0.018 || targets.has(vertex)) continue;
      targets.set(vertex, {
        vertex,
        weight: depthMm === 37 ? 1.3 : depthMm === 18 ? 1 : 0.75,
        stand: depthMm === 2,
      });
    }
  }
  const roll = { curve, facing, vertices: [...targets.values()] } satisfies RollPanel;
  return {
    panel: roll,
    edges: findRollEdges(chart, curve, edgeCounts, rollY),
    gripSewnLeaf(stations: readonly number[]): RollPanel {
      const inner = roll.vertices.filter(({ weight }) => weight !== cutEdgeGripWeight);
      const innerVertices = new Set(inner.map(({ vertex }) => vertex));
      const leaf = [...new Set(stations)].filter((vertex) => {
        const [x, y] = chart[vertex]!;
        return (
          y - rollY(x) > leafGripDepthM && !cutBoundary.has(vertex) && !innerVertices.has(vertex)
        );
      });
      const cutGripTotal = (roll.vertices.length - inner.length) * cutEdgeGripWeight;
      // Preserve the force budget seen by the native normalized patch. The returned
      // allowance follows its sewn perimeter without being pulled back around it.
      if (leaf.length === 0 || cutGripTotal === 0) return { ...roll, vertices: inner };
      const weight = cutGripTotal / leaf.length;
      return {
        ...roll,
        vertices: [...inner, ...leaf.map((vertex) => ({ vertex, weight, stand: false }))],
      };
    },
  };
}

export function prepareFashionCraftAuthoredCollar(
  scene: FashionCraftFinishedScene,
  fixture: ShirtFixture,
  binding: ShirtReference,
): FashionCraftFinishedScene {
  const shellId = binding.find(({ role }) => role === 'CLR_3')?.pieceId;
  const facingId = binding.find(({ role }) => role === 'CLR_4')?.pieceId;
  const shell = scene.panels.find(({ id }) => id === shellId);
  const facing = scene.panels.find(({ id }) => id === facingId);
  const shellPiece = fixture.pieces.find(({ pieceId }) => pieceId === shellId);
  const facingPiece = fixture.pieces.find(({ pieceId }) => pieceId === facingId);
  const options = scene.options;
  if (
    !shell ||
    !facing ||
    !shellPiece ||
    !facingPiece ||
    !options?.stagePanelsUntilFirstSeam?.includes(shell.id)
  )
    return scene;
  const guides = authoredRollGuides(fixture, shell.id, facing.id);
  if (new Set(guides.map(({ name }) => name)).size !== 2) return scene;
  const isCollarTack = ({ a, b }: FashionCraftFinishedScene['layerTacks'][number]) =>
    (a.vertices.every((i) => owns(shell, i)) && b.vertices.every((i) => owns(facing, i))) ||
    (a.vertices.every((i) => owns(facing, i)) && b.vertices.every((i) => owns(shell, i)));
  const collarTacks = scene.layerTacks.filter(isCollarTack);
  if (collarTacks.length !== 24) return scene;
  const collarSeam = scene.seams.find(
    ({ pairs }) =>
      pairs.length > 1 &&
      pairs.every(
        ([a, b]) => (owns(shell, a) && owns(facing, b)) || (owns(shell, b) && owns(facing, a)),
      ),
  );
  if (!collarSeam) return scene;
  const neckline = new Set<number>();
  const joinOperations = new Set<number>();
  const outsideCollar = (i: number) => !owns(shell, i) && !owns(facing, i);
  for (const { operation, pairs } of scene.seams) {
    for (const [a, b] of pairs) {
      if (owns(shell, a) && outsideCollar(b)) {
        neckline.add(a);
        joinOperations.add(operation);
      } else if (owns(shell, b) && outsideCollar(a)) {
        neckline.add(b);
        joinOperations.add(operation);
      }
    }
  }
  const joins = [...joinOperations].sort((a, b) => a - b);
  if (joins.length !== 3 || neckline.size < 6) return scene;
  const stageAfter = Math.max(
    ...scene.seams.map(({ operation }) => operation).filter((op) => op < joins[0]!),
  );
  if (!Number.isFinite(stageAfter)) return scene;
  const x = (i: number) => scene.vertices[i]!.flat[0];
  const neck = [...neckline].sort((a, b) => x(a) - x(b));
  const center = (x(neck[0]!) + x(neck.at(-1)!)) * 0.5;
  const knot = neck.toSorted((a, b) => Math.abs(x(a) - center) - Math.abs(x(b) - center))[0]!;
  const support = scene.triangles.find((face) => face.includes(knot));
  if (!support) throw new Error('The collar center needs an incident cloth face.');
  const rolls = [
    rollPanel(scene, fixture, guides, shellPiece, shell, false),
    rollPanel(scene, fixture, guides, facingPiece, facing, true),
  ];
  const registered = registerFacing(scene, shell, facing);
  const turned = rolls.every(({ edges }) => edges.length >= 50)
    ? stageAuthoredCollarTurnover(
        scene,
        restoreStagedRollWinding(scene, registered, fixture, [shell, facing]),
        [
          { panel: shell, guide: rolls[0]!.panel.curve },
          { panel: facing, guide: rolls[1]!.panel.curve },
        ],
      )
    : { vertices: registered, creases: [], rim: undefined };
  const preformed = turned.rim && applyDraftMCollarStart(turned.vertices, [shell, facing]);
  const formedEdges = preformed ? rolls.flatMap(({ edges }) => edges) : [];
  // Rebinding a seam retessellates its needle line. The cached preformed pose
  // is tied to its original chart. Let an edited chart approach each join
  // gradually, with time at full tension before advancing to the next join.
  const necklineFrames = preformed ? [3, 3, 22] : [10, 12, 24];
  const necklineApproach = Object.fromEntries(
    joins.map((operation, i) => {
      const frames = preformed ? (i === joins.length - 1 ? [8, 6, 6, 4] : [7, 5, 4, 4]) : [6, 6];
      const tension = preformed ? [0.007, 0.03, 0.13, 0.43] : [0.08, 0.35];
      return [operation, frames.map((frames, phase) => ({ frames, stiffnessScale: tension[phase]! }))];
    }),
  );
  return {
    ...scene,
    vertices: preformed ?? turned.vertices,
    layerTacks: scene.layerTacks.map((tack) =>
      isCollarTack(tack) ? { ...tack, afterOperation: stageAfter } : tack,
    ),
    options: {
      ...options,
      contactLayerTackIds: [
        ...new Set([...(options.contactLayerTackIds ?? []), ...collarTacks.map(({ id }) => id)]),
      ],
      contactLapSewingOperations: [
        ...new Set([...(options.contactLapSewingOperations ?? []), collarSeam.operation]),
      ],
      hemCreases: [...(options.hemCreases ?? []), ...turned.creases, ...formedEdges],
      sewingApproachByOperation: { ...options.sewingApproachByOperation, ...necklineApproach },
      ...(preformed && {
        // Carry both folded plies along the moving needle until the collar can hold its shape.
        collarNeedleFollow: {
          operations: joins,
          rimOperation: collarSeam.operation,
          carrierPanel: shell.id,
          outerPanel: facing.id,
          perVertexStrength: 45,
          formedRollMemoryEdges: formedEdges,
        },
        drapeContactDistanceM: {
          ...options.drapeContactDistanceM,
          [shell.id]: 0.0013,
          [facing.id]: 0.0013,
        },
        pressedAllowanceCreases: [...(options.pressedAllowanceCreases ?? []), ...formedEdges],
      }),
      holdPanelsUntilFirstSeam: options.holdPanelsUntilFirstSeam?.filter((id) => id !== facing.id),
      stagePanelsUntilFirstSeam: [...new Set([...options.stagePanelsUntilFirstSeam, facing.id])],
      sewingFramesByOperation: {
        ...options.sewingFramesByOperation,
        ...Object.fromEntries(
          joins.map((op, i) => [op, necklineFrames[i]!]),
        ),
      },
      ...(!preformed && {
        collarForming: {
          support,
          supportLocal: support.indexOf(knot),
          neckline: neck,
          panels: rolls.map(({ panel, gripSewnLeaf }, i) => {
            const stations = turned.rim?.map((pair) => pair[i]!);
            return stations ? gripSewnLeaf(stations) : panel;
          }),
          edges: rolls.flatMap(({ edges }) => edges),
          radiusM: 0.007,
          turnDegrees: 154,
          pressGain: 3,
          takeFormedRest: false,
          afterDrapeFrames: 6,
          formingFrames: 64,
        },
      }),
    },
  };
}
