import type { MeasurementSurfaceMeshV1 } from 'lib/cloth/body/measurement-watertight-surface-v1';
import * as THREE from 'three';
import type { BodyBuildState } from './body-build';
import type { FlyingPiece } from './body-build-pieces';
import {
  bodyHeightOf,
  MOST_ROWS,
  sameSlab,
  SLAB_POINTS,
  sliceBody,
  zoneOfPiece,
  type BodyZone,
  type Flat,
  type Slab,
} from './body-build-slices';
import {
  LOST_S,
  bodyTimeline,
  clamp01,
  easeOut,
  flightDelays,
  flightOf,
  mix,
  smooth,
  type BodyTimeline,
} from './body-build-timeline';

export type BodyBuildNumbers = Readonly<
  Partial<Record<'waist' | 'hips' | 'chest' | 'thigh' | 'arm', number | undefined>>
>;
export type BodyBuildFrame = Readonly<{
  state: BodyBuildState;
  now: number;
  pieces: readonly FlyingPiece[];
  numbers: BodyBuildNumbers;
}>;
type Color = readonly [number, number, number];
type Screen = readonly [x: number, y: number, depth: number];

const HIDDEN_S = 0.2;
const APPEAR_S = 0.14;
const REVEAL_S = 0.28;
const SETTLE_S = 0.35;
const SETTLE_LAG_S = 0.2;
const FACE_FRONT_S = 0.6;
const FACE_FRONT_LATE_S = 0.12;
const PULLED_OUT_M = 0.075;
const PITCH = 0.24;
const FOV = 32;
const HALF_FOV = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
/** A slab thinner than this is a grey smear. */
const SLAB_PX = 5.4;
const FEWEST_ROWS = 60;
const LINE = 0.62;
/** The host also covers the gap to the board on its left, so a crossing piece is never cut there. */
export const GAP_PX = 9;

/** One slab: a wall, then a cap above and a cap below. */
const CAP = SLAB_POINTS + 1;
const SLAB_VERTICES = SLAB_POINTS * 2 + CAP * 2;
const SLAB_FLOATS = 10;
const SLAB_INDICES = (SLAB_POINTS - 1) * 12;

/** Slides past the slab's end a little and comes back. */
const overshoot = (x: number) => {
  const k = clamp01(x) - 1;
  return 1 + 2.4 * k ** 3 + 1.4 * k ** 2;
};

const LIGHT = `
float lit(vec3 n) {
  return min(1., .62 + .13 * n.y + .42 * max(0., dot(n, normalize(vec3(.35, .55, 1.))))
    + .1 * max(0., dot(n, normalize(vec3(-.8, .3, .2)))));
}`;
const SLAB_VERTEX = `
attribute vec4 edge;
varying vec4 vEdge;
varying vec3 vNormal;
void main() {
  vEdge = edge;
  vNormal = vec3(mat3(viewMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
}`;
const SLAB_FRAGMENT = `
varying vec4 vEdge;
varying vec3 vNormal;
uniform vec3 ink, live, paper;
uniform float px, cut;
${LIGHT}
void main() {
  bool wall = vEdge.y < .5;
  float d = wall ? min(vEdge.x, 1. - vEdge.x) : 1. - vEdge.x;
  float shade = lit(normalize(vNormal));
  if (!wall) shade *= 1. - .16 * (1. - vEdge.x * vEdge.x);
  float line = 1. - smoothstep(px * .45, px * 1.25, d / max(fwidth(vEdge.x), 1e-5));
  vec3 color = mix(paper * shade, mix(ink, live, min(1., vEdge.z * 1.6)),
    line * mix(vEdge.w, 1., min(1., vEdge.z * 1.2)));
  if (cut > 0.) color = mix(live, color, smoothstep(px * 3., px * 9., gl_FragCoord.y - cut));
  gl_FragColor = vec4(color, 1.);
}`;
/** Pieces come already placed on the screen; their distance keeps them behind or before slabs. */
const PIECE_VERTEX = `
attribute vec3 tint;
uniform vec3 size;
varying vec3 vTint;
void main() {
  vTint = tint;
  vec2 at = vec2((position.x + size.z) / size.x * 2. - 1., 1. - position.y / size.y * 2.);
  gl_Position = vec4(at * position.z,
    -position.z * projectionMatrix[2][2] + projectionMatrix[3][2], position.z);
}`;
const PIECE_FRAGMENT = `
varying vec3 vTint;
void main() { gl_FragColor = vec4(vTint, 1.); }`;

function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function rgb(css: string): Color {
  const { r, g, b } = new THREE.Color(css).getRGB(new THREE.Color(), THREE.SRGBColorSpace);
  return [r, g, b];
}

const mixColor = (a: Color, b: Color, k: number): Color => [
  mix(a[0], b[0], k),
  mix(a[1], b[1], k),
  mix(a[2], b[2], k),
];
const css = (color: Color) => `rgb(${color.map((v) => Math.round(v * 255)).join(' ')})`;

type LiveSlab = Slab & { from: readonly Flat[]; changedAt: number };
type Mark = Readonly<{ slab: LiveSlab; name: keyof BodyBuildNumbers }>;
type Placed = Readonly<{ x: number; z: number; y: number; turn: number; height: number }> & {
  live: number;
  settled: number;
};

function fitCanvas(canvas: HTMLCanvasElement, width: number, height: number, ratio: number) {
  const w = Math.round(width * ratio);
  const h = Math.round(height * ratio);
  if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
}

/**
 * Draws the mannequin as thin slabs that close from drawers into a body while it is computed,
 * with the pattern pieces crossing over from the board. Throws when WebGL is unavailable.
 */
export function createBodyBuildScene({
  host,
  board: readBoard,
  still,
}: {
  host: HTMLElement;
  /** Lies over the 2D board; null while the board is not on screen. */
  board: () => HTMLCanvasElement | null;
  still: boolean;
}) {
  const layer = () => {
    const canvas = document.createElement('canvas');
    canvas.className = 'absolute inset-0 h-full w-full opacity-0';
    return canvas;
  };
  const view = layer();
  const labels = layer();
  const renderer = new THREE.WebGLRenderer({ canvas: view, antialias: true, alpha: true });
  renderer.autoClear = false;
  const sheet = document.createElement('div');
  sheet.className = 'absolute inset-0';
  sheet.append(view, labels);
  host.append(sheet);
  const ink = rgb(token('--color-textColor'));
  const live = rgb(token('--color-highlightColor'));
  const white = rgb(token('--color-bgColor'));
  const ground = new THREE.Color(token('--color-pageBg'));
  const font = `12px ${token('--font-family-mono') || 'monospace'}`;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 100);

  const slabUniforms = {
    ink: { value: ink },
    live: { value: live },
    paper: { value: white },
    px: { value: 1 },
    cut: { value: 0 },
  };
  const slabGeometry = new THREE.BufferGeometry();
  const slabMesh = new THREE.Mesh(
    slabGeometry,
    new THREE.ShaderMaterial({
      vertexShader: SLAB_VERTEX,
      fragmentShader: SLAB_FRAGMENT,
      uniforms: slabUniforms,
      side: THREE.DoubleSide,
    }),
  );
  slabMesh.frustumCulled = false;
  const pieceUniforms = { size: { value: new THREE.Vector3(1, 1, 0) } };
  const pieceGeometry = new THREE.BufferGeometry();
  const pieceMesh = new THREE.Mesh(
    pieceGeometry,
    new THREE.ShaderMaterial({
      vertexShader: PIECE_VERTEX,
      fragmentShader: PIECE_FRAGMENT,
      uniforms: pieceUniforms,
      side: THREE.DoubleSide,
    }),
  );
  pieceMesh.frustumCulled = false;
  scene.add(slabMesh, pieceMesh);
  let grid: THREE.GridHelper | null = null;

  let run = 0;
  let mesh: MeasurementSurfaceMeshV1 | null = null;
  let slabs: LiveSlab[] = [];
  let marks: Mark[] = [];
  let height = 1.8;
  let width = 1.5;
  let rowCount = MOST_ROWS;
  let line = LINE;
  const bodyCenter = new THREE.Vector3();
  let bodyRadius = 0.1;
  let slabData = new THREE.InterleavedBuffer(new Float32Array(0), SLAB_FLOATS);
  let pieceData = new THREE.InterleavedBuffer(new Float32Array(0), 6);
  let fit: { center: THREE.Vector3; radius: number } | null = null;
  let last = 0;
  let drawn = '';
  const rows = new Map<number, { turn: number; speed: number; lift: number }>();
  const hand = { y: null as number | null, x: 0, moved: 0 };
  const papers = new Map<string, Color>();

  function reserveSlabs(count: number) {
    if (slabData.count >= count * SLAB_VERTICES) return;
    slabData = new THREE.InterleavedBuffer(
      new Float32Array(count * SLAB_VERTICES * SLAB_FLOATS),
      SLAB_FLOATS,
    ).setUsage(THREE.DynamicDrawUsage);
    slabGeometry.setAttribute('position', new THREE.InterleavedBufferAttribute(slabData, 3, 0));
    slabGeometry.setAttribute('normal', new THREE.InterleavedBufferAttribute(slabData, 3, 3));
    slabGeometry.setAttribute('edge', new THREE.InterleavedBufferAttribute(slabData, 4, 6));
    const index = new Uint32Array(count * SLAB_INDICES);
    for (let s = 0, w = 0; s < count; s++) {
      const wall = s * SLAB_VERTICES;
      const top = wall + SLAB_POINTS * 2;
      const bottom = top + CAP;
      for (let j = 0; j < SLAB_POINTS - 1; j++, w += 12) {
        const a = wall + j * 2;
        index.set([a, a + 1, a + 2, a + 2, a + 1, a + 3], w);
        index.set([top + CAP - 1, top + j, top + j + 1], w + 6);
        index.set([bottom + CAP - 1, bottom + j, bottom + j + 1], w + 9);
      }
    }
    slabGeometry.setIndex(new THREE.BufferAttribute(index, 1));
  }

  /** How near the camera may come while only the body is in the picture. */
  const closeUp = (aspect: number) =>
    Math.max((height * 0.68) / HALF_FOV, (width * 0.56) / HALF_FOV / aspect) + 0.15;

  const settledAt = (slab: Slab, times: BodyTimeline, t: number) => {
    const end = times.ends[slab.zone];
    if (t < end) return 0;
    if (still) return 1;
    return clamp01((t - end - slab.order * SETTLE_LAG_S) / SETTLE_S);
  };
  const shapeOf = (slab: LiveSlab, t: number) =>
    still ? 1 : easeOut((t - slab.changedAt) / SETTLE_S);

  /** Takes over the body the last finished step produced and moves every slab to its new outline. */
  function take(
    next: MeasurementSurfaceMeshV1,
    state: BodyBuildState,
    times: BodyTimeline,
    t: number,
    [w, h]: readonly [number, number],
  ) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(next.positions, 3));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    const box = geometry.boundingBox!;
    const size = box.getSize(new THREE.Vector3());
    box.getCenter(bodyCenter);
    bodyRadius = Math.max(geometry.boundingSphere!.radius, 0.1);
    height = bodyHeightOf(next);
    width = size.x;
    if (!slabs.length) {
      const tall = (height * h) / 2 / HALF_FOV / closeUp(w / h);
      rowCount = Math.round(Math.max(FEWEST_ROWS, Math.min(MOST_ROWS, tall / SLAB_PX)));
      line = LINE * Math.max(0.4, clamp01(tall / rowCount / SLAB_PX));
    }
    const earlier = sameSlab(slabs);
    const cut = sliceBody(next, rowCount);
    slabs = cut.map((slab) => {
      const known = earlier(slab, cut) as LiveSlab | undefined;
      const k = known ? shapeOf(known, t) : 1;
      const end = times.ends[slab.zone];
      return {
        ...slab,
        from: known
          ? known.points.map(
              ([x, z], i): Flat => [mix(known.from[i]![0], x, k), mix(known.from[i]![1], z, k)],
            )
          : slab.points,
        changedAt: Math.max(t, Number.isFinite(end) ? end : 0) + slab.order * SETTLE_LAG_S,
      };
    });
    mesh = next;
    grid?.removeFromParent();
    grid?.dispose();
    grid = new THREE.GridHelper(
      Math.max(size.x, size.z, 1.2) * 1.25,
      12,
      token('--color-borderColor'),
      token('--color-hairline'),
    );
    scene.add(grid);
    reserveSlabs(slabs.length);
    const station = (id: 'waist' | 'hip' | 'chest') =>
      state.frame.torsoStations.find((one) => one.id === id)?.yM;
    const levels: [keyof BodyBuildNumbers, BodyZone, number | undefined][] = [
      ['waist', 'waist', station('waist')],
      ['hips', 'waist', station('hip')],
      ['chest', 'chest', station('chest')],
      ['thigh', 'legs', height * 0.411],
      ['arm', 'arms', height * 0.72],
    ];
    marks = levels.flatMap(([name, zone, y]) => {
      const among = slabs.filter(
        (slab) => slab.zone === zone && (zone === 'waist' || zone === 'chest' || slab.side > 0),
      );
      if (y === undefined || !among.length) return [];
      const slab = among.reduce((a, b) => (Math.abs(b.y - y) < Math.abs(a.y - y) ? b : a));
      return [{ slab, name }];
    });
  }

  /** The camera of the finished view, so the body that replaces the slabs stands on the same spot. */
  function aim(
    frame: BodyBuildFrame,
    times: BodyTimeline,
    t: number,
    dt: number,
    w: number,
    h: number,
  ) {
    const bounds = new THREE.Box3();
    for (const piece of frame.pieces) bounds.union(piece.bounds);
    const sphere = bounds.getBoundingSphere(new THREE.Sphere());
    const radius = bounds.isEmpty()
      ? bodyRadius
      : Math.max(bodyRadius, sphere.center.distanceTo(bodyCenter) + sphere.radius);
    if (!fit || still || t >= times.arrived) fit = { center: bodyCenter.clone(), radius };
    else {
      const k = 1 - Math.exp(-dt * 9);
      fit.center.lerp(bodyCenter, k);
      fit.radius = mix(fit.radius, radius, k);
    }
    const facing = Math.max(
      smooth((t - times.posed) / FACE_FRONT_S),
      smooth((t - times.arrived) / FACE_FRONT_LATE_S),
    );
    const turned = still ? 1 : 1 - facing;
    const yaw = (still ? 0.25 : 0.25 + 0.3 * Math.sin(t * 0.45)) * turned;
    const pitch = PITCH * turned;
    camera.aspect = w / h;
    camera.setViewOffset(w, h, -GAP_PX, 0, w + GAP_PX, h);
    const half = THREE.MathUtils.degToRad(FOV / 2);
    const narrow = Math.min(half, Math.atan(Math.tan(half) * camera.aspect));
    const finished = (fit.radius / Math.sin(narrow)) * 1.12;
    const distance = mix(finished, Math.min(finished, closeUp(camera.aspect)), turned);
    camera.position
      .set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
      .multiplyScalar(distance)
      .add(fit.center);
    camera.lookAt(fit.center);
    camera.updateMatrixWorld();
  }

  const spot = new THREE.Vector3();
  function project(point: THREE.Vector3, w: number, h: number): Screen {
    spot.copy(point).applyMatrix4(camera.matrixWorldInverse);
    const depth = -spot.z;
    const scale = h / 2 / HALF_FOV / depth;
    return [w / 2 + spot.x * scale, h / 2 - spot.y * scale, depth];
  }

  function play(dt: number) {
    for (const slab of slabs) {
      let row = rows.get(slab.row);
      if (!row) rows.set(slab.row, (row = { turn: 0, speed: 0, lift: 0 }));
    }
    for (const [i, row] of rows) {
      const y = ((i + 0.5) * height) / rowCount;
      const away = hand.y === null ? 9 : (y - hand.y) / 0.13;
      const near = Math.exp(-away * away);
      row.speed += hand.moved * 0.05 * near - row.turn * 7 * dt;
      row.speed = Math.max(-14, Math.min(14, row.speed * Math.exp(-1.5 * dt)));
      row.turn += row.speed * dt;
      const lift = hand.y === null ? 0 : Math.sign(away) * Math.min(1, Math.abs(away) * 1.5) * near;
      row.lift += (lift - row.lift) * Math.min(1, dt * 9);
    }
    hand.moved = 0;
  }

  /** Where a slab is right now: a drawer on its way out, or closed into the body. */
  function place(
    slab: LiveSlab,
    times: BodyTimeline,
    t: number,
    marked: boolean,
    reveal: number,
  ): Placed {
    const k = Math.max(settledAt(slab, times, t), reveal);
    const settled = easeOut(k);
    const open = 1 - settled;
    const isLive = times.live === slab.zone;
    const stay = marked ? (1 - reveal) * PULLED_OUT_M : 0;
    if (still)
      return {
        x: isLive || k ? stay : 0,
        y: slab.y,
        z: 0,
        turn: 0,
        height: mix(0.5, 0.86, settled),
        live: isLive && marked ? 1 : 0,
        settled,
      };
    const age = t - times.liveSince;
    const wave = (slab.order - (0.5 - 0.5 * Math.cos(age * 1.5))) / 0.16;
    const hit = isLive ? Math.exp(-wave * wave) * smooth(age / 0.25) : 0;
    const angle = slab.y * 10.74 + t * 0.55;
    const slide = open * (0.03 + 0.15 * hit);
    const row = rows.get(slab.row)!;
    return {
      x: slide * Math.cos(angle) * (slab.zone === 'arms' ? 0.6 : 1) + stay * overshoot(k),
      y: slab.y + open * row.lift * 0.03,
      z: slide * Math.sin(angle),
      turn: open * (0.12 * Math.sin(t * 0.8 - slab.y * 3) + row.turn),
      height: mix(0.5, 0.86, settled),
      live: isLive ? 0.15 + 0.85 * hit : 0,
      settled,
    };
  }

  const tips = new Map<LiveSlab, THREE.Vector3>();
  function drawSlabs(numbers: BodyBuildNumbers, times: BodyTimeline, t: number, reveal: number) {
    const data = slabData.array as Float32Array;
    const xs = new Float32Array(SLAB_POINTS);
    const zs = new Float32Array(SLAB_POINTS);
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    let c = 0;
    const put = (
      x: number,
      y: number,
      z: number,
      nx: number,
      ny: number,
      nz: number,
      edge: number,
      cap: number,
      alive: number,
    ) => {
      data[c] = x;
      data[c + 1] = y;
      data[c + 2] = z;
      data[c + 3] = nx;
      data[c + 4] = ny;
      data[c + 5] = nz;
      data[c + 6] = edge;
      data[c + 7] = cap;
      data[c + 8] = alive;
      data[c + 9] = line;
      c += SLAB_FLOATS;
    };
    tips.clear();
    for (const slab of slabs) {
      const mark = marks.find(
        ({ slab: own }) =>
          own.zone === slab.zone &&
          Math.abs(own.row - slab.row) < 2 &&
          (own.zone === 'waist' || own.zone === 'chest' || own.side === slab.side),
      );
      const at = place(slab, times, t, Boolean(mark && numbers[mark.name]), reveal);
      const k = shapeOf(slab, t);
      const cos = Math.cos(at.turn);
      const sin = Math.sin(at.turn);
      const half = (at.height * slab.thickness) / 2;
      let cx = 0;
      let cz = 0;
      let tip = 0;
      for (let j = 0; j < SLAB_POINTS; j++) {
        const x = mix(slab.from[j]![0], slab.points[j]![0], k);
        const z = mix(slab.from[j]![1], slab.points[j]![1], k);
        cx += x / SLAB_POINTS;
        cz += z / SLAB_POINTS;
        xs[j] = x * cos + z * sin + at.x;
        zs[j] = -x * sin + z * cos + at.z;
        if (xs[j]! * right.x + zs[j]! * right.z > xs[tip]! * right.x + zs[tip]! * right.z) tip = j;
      }
      for (let j = 0; j < SLAB_POINTS; j++) {
        const [a, b] = slab.normals[j]!;
        const nx = a * cos + b * sin;
        const nz = -a * sin + b * cos;
        put(xs[j]!, at.y - half, zs[j]!, nx, 0, nz, 0, 0, at.live);
        put(xs[j]!, at.y + half, zs[j]!, nx, 0, nz, 1, 0, at.live);
      }
      const mx = cx * cos + cz * sin + at.x;
      const mz = -cx * sin + cz * cos + at.z;
      for (const up of [1, -1]) {
        const y = at.y + half * up;
        for (let j = 0; j < SLAB_POINTS; j++) put(xs[j]!, y, zs[j]!, 0, up, 0, 1, 1, at.live);
        put(mx, y, mz, 0, up, 0, 0, 1, at.live);
      }
      if (mark?.slab === slab) tips.set(slab, new THREE.Vector3(xs[tip], at.y, zs[tip]));
    }
    slabData.needsUpdate = true;
    slabGeometry.setDrawRange(0, slabs.length * SLAB_INDICES);
  }

  const swatch = Object.assign(document.createElement('canvas'), { width: 1, height: 1 });
  /** The colour a board piece shows over the white board, whatever way it is written. */
  function paperOf(id: string, node: Element | null | undefined): Color {
    const known = papers.get(id);
    if (known) return known;
    const shape = node?.querySelector('path');
    const pen = swatch.getContext('2d');
    if (!shape || !pen) return rgb(token('--color-bgColor'));
    const { fill, fillOpacity } = getComputedStyle(shape);
    pen.fillStyle = token('--color-bgColor');
    pen.fillRect(0, 0, 1, 1);
    pen.globalAlpha = Number(fillOpacity);
    pen.fillStyle = fill;
    pen.fillRect(0, 0, 1, 1);
    pen.globalAlpha = 1;
    const [r, g, b] = pen.getImageData(0, 0, 1, 1).data;
    const color: Color = [r! / 255, g! / 255, b! / 255];
    papers.set(id, color);
    return color;
  }

  /** Draws every piece that has left the board; returns the front ones that already cover slabs. */
  function drawPieces(frame: BodyBuildFrame, times: BodyTimeline, t: number, w: number, h: number) {
    const zones = frame.pieces.map((piece) => ({ ...piece, zone: zoneOfPiece(piece, height) }));
    const delays = flightDelays(zones);
    const board = readBoard();
    const { x: hostX, y: hostY } = host.getBoundingClientRect();
    const screen = { x: hostX + GAP_PX, y: hostY };
    const boardRect = board?.getBoundingClientRect();
    const boardInk = board?.getContext('2d') ?? null;
    if (board && boardRect && boardInk) {
      const ratio = Math.min(2, devicePixelRatio || 1);
      fitCanvas(board, boardRect.width, boardRect.height, ratio);
      boardInk.setTransform(1, 0, 0, 1, 0, 0);
      boardInk.clearRect(0, 0, board.width, board.height);
      boardInk.setTransform(
        ratio,
        0,
        0,
        ratio,
        (screen.x - boardRect.x) * ratio,
        (screen.y - boardRect.y) * ratio,
      );
    }
    const out: number[] = [];
    const covers: { low: number; high: number; k: number }[] = [];
    zones.forEach((piece, order) => {
      const k = flightOf(times.ends[piece.zone], delays.get(piece.id)!, t, times.arrived, still);
      if (k <= 0) return;
      if (!piece.behind) covers.push({ low: piece.low, high: piece.high, k });
      const node = board?.parentElement?.querySelector<SVGGElement>(
        `[data-cad-zero-connect-piece="${CSS.escape(piece.id)}"]`,
      );
      const matrix = k < 1 ? node?.getScreenCTM() : null;
      const eased = smooth(k);
      const up = Math.sin(Math.PI * eased);
      const points = piece.placed.map((point, i): Screen => {
        const to = project(point, w, h);
        if (k >= 1) return to;
        const [x, y] = piece.flat[i]!;
        const from = matrix
          ? [
              matrix.a * x - matrix.c * y + matrix.e - screen.x,
              matrix.b * x - matrix.d * y + matrix.f - screen.y,
            ]
          : [-w * 0.45 + x * 0.35, h * (0.3 + 0.045 * (order % 9)) - y * 0.35];
        const sway = 10 * Math.sin(x * 0.007 + k * 6);
        return [
          mix(from[0]!, to[0], eased) + sway * up,
          mix(from[1]!, to[1], eased) - 46 * up,
          to[2],
        ];
      });
      const near = smooth((k - 0.82) / 0.18);
      const { normal } = piece;
      const shade =
        1 -
        0.09 * Math.abs(normal.x * 0.25 + Math.abs(normal.y) * 0.15) -
        (normal.z < -0.5 ? 0.05 : 0);
      const paper = paperOf(piece.id, node);
      const fill = paper.map((v) => v * mix(1, shade, near)) as unknown as Color;
      const line = mixColor(live, ink, near);
      for (const i of piece.indices) out.push(...points[i]!, ...fill);
      for (const ring of piece.rings)
        ring.forEach((i, j) => {
          const a = points[i]!;
          const b = points[ring[(j + 1) % ring.length]!]!;
          const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          const dx = ((b[0] - a[0]) / length) * 0.55;
          const dy = ((b[1] - a[1]) / length) * 0.55;
          const corners = [
            [a[0] - dx + dy, a[1] - dy - dx, a[2] - 0.004],
            [a[0] - dx - dy, a[1] - dy + dx, a[2] - 0.004],
            [b[0] + dx + dy, b[1] + dy - dx, b[2] - 0.004],
            [b[0] + dx - dy, b[1] + dy + dx, b[2] - 0.004],
          ];
          for (const q of [0, 1, 2, 2, 1, 3]) out.push(...corners[q]!, ...line);
        });
      if (boardInk && k < 1 && points.some(([x]) => x < 0)) {
        boardInk.beginPath();
        for (const ring of piece.rings) {
          ring.forEach((i, j) =>
            j
              ? boardInk.lineTo(points[i]![0], points[i]![1])
              : boardInk.moveTo(points[i]![0], points[i]![1]),
          );
          boardInk.closePath();
        }
        boardInk.fillStyle = css(fill);
        boardInk.fill('evenodd');
        boardInk.strokeStyle = css(line);
        boardInk.lineWidth = 1.1;
        boardInk.stroke();
      }
    });
    if (pieceData.array.length < out.length) {
      pieceData = new THREE.InterleavedBuffer(
        new Float32Array(Math.ceil((out.length * 1.25) / 6) * 6),
        6,
      ).setUsage(THREE.DynamicDrawUsage);
      pieceGeometry.setAttribute('position', new THREE.InterleavedBufferAttribute(pieceData, 3, 0));
      pieceGeometry.setAttribute('tint', new THREE.InterleavedBufferAttribute(pieceData, 3, 3));
    }
    (pieceData.array as Float32Array).set(out);
    pieceData.needsUpdate = true;
    pieceGeometry.setDrawRange(0, out.length / 6);
    pieceMesh.visible = out.length > 0;
    return covers;
  }

  function drawNumbers(
    { numbers }: BodyBuildFrame,
    times: BodyTimeline,
    t: number,
    covers: ReturnType<typeof drawPieces>,
    alpha: number,
    [w, h, ratio]: readonly [number, number, number],
  ) {
    fitCanvas(labels, w + GAP_PX, h, ratio);
    const pen = labels.getContext('2d');
    if (!pen) return;
    pen.setTransform(ratio, 0, 0, ratio, GAP_PX * ratio, 0);
    pen.clearRect(-GAP_PX, 0, w + GAP_PX, h);
    if (alpha <= 0) return;
    pen.font = font;
    pen.lineJoin = 'round';
    const lines = marks.flatMap(({ slab, name }) => {
      const value = numbers[name];
      const tip = tips.get(slab);
      const isLive = times.live === slab.zone;
      const done = settledAt(slab, times, t) > 0;
      if (value === undefined || !tip || !(isLive || done)) return [];
      if (isLive && !still && t - times.liveSince < 0.12) return [];
      const covered =
        slab.zone === 'arms'
          ? 0
          : Math.max(
              0,
              ...covers
                .filter(({ low, high }) => low < slab.y && slab.y < high)
                .map(({ k }) => smooth(k)),
            );
      return covered < 1
        ? [
            {
              at: project(tip, w, h),
              text: done ? `${name} ${value}` : name,
              color: done ? ink : live,
              alpha: 1 - covered,
            },
          ]
        : [];
    });
    lines.sort((a, b) => a.at[1] - b.at[1]);
    const unit = h / 2 / HALF_FOV / camera.position.distanceTo(fit!.center);
    const longest = Math.max(0, ...lines.map(({ text }) => pen.measureText(text).width));
    const column = Math.min(w - longest - 8, w / 2 + unit * height * 0.42);
    let previous = -Infinity;
    for (const { at, text, color, alpha: own } of lines) {
      const y = (previous = Math.max(at[1], previous + 17));
      pen.globalAlpha = alpha * own;
      pen.lineWidth = 0.8;
      pen.strokeStyle = pen.fillStyle = css(color);
      pen.beginPath();
      pen.moveTo(at[0] + 4, at[1]);
      pen.lineTo(Math.max(at[0] + 4, column - 14), at[1]);
      pen.lineTo(column - 5, y);
      pen.stroke();
      // A number may stand over the hand: the ground around the letters keeps it readable.
      pen.lineWidth = 4;
      pen.strokeStyle = token('--color-pageBg');
      pen.strokeText(text, column, y + 4);
      pen.fillText(text, column, y + 4);
    }
    pen.globalAlpha = 1;
  }

  /** From the floor to the crown, in pixels above the lower edge of the view. */
  function sweep(w: number, h: number): [number, number] {
    const level = (y: number) =>
      h - clamp01(project(new THREE.Vector3(fit!.center.x, y, fit!.center.z), w, h)[1] / h) * h;
    return [level(-0.02), level(height + 0.05)];
  }

  return {
    /**
     * Uncovers the finished body from the floor up. The browser runs it outside of the page's own
     * work, which is busiest right when the body arrives.
     */
    reveal() {
      if (still || !fit) return;
      const [from, to] = sweep(host.clientWidth - GAP_PX, host.clientHeight);
      const timing = {
        duration: REVEAL_S * 1000,
        easing: 'cubic-bezier(0.33, 1, 0.68, 1)',
        fill: 'forwards',
      } as const;
      for (const [node, up] of [
        [host, -1],
        [sheet, 1],
      ] as const)
        node.animate(
          [from, to].map((px) => ({ transform: `translateY(${px * up}px)` })),
          timing,
        );
    },
    /** Draws one frame; true once the finished body is fully uncovered. */
    draw(frame: BodyBuildFrame): boolean {
      const { state, now } = frame;
      const w = host.clientWidth - GAP_PX;
      const h = host.clientHeight;
      const t = (now - state.startedAt) / 1000;
      const times = bodyTimeline(state, now, still);
      if (still && t >= times.arrived) return true;
      if (t > times.posed + LOST_S) return true;
      const reveal = Number.isFinite(times.arrived) ? easeOut((t - times.arrived) / REVEAL_S) : 0;
      if (reveal >= 1) return true;
      const step = state.steps.pose ?? state.steps.shape ?? state.steps.waist ?? state.steps.height;
      if (!w || !h || !step) return false;
      if (state.run !== run) {
        run = state.run;
        slabs = [];
        fit = null;
        mesh = null;
      }
      if (step.mesh !== mesh) take(step.mesh, state, times, t, [w, h]);
      const visible = still ? Number(t >= HIDDEN_S) : clamp01((t - HIDDEN_S) / APPEAR_S);
      if (still) {
        // A still picture is drawn again only when it has something new to show.
        const key = [
          visible,
          w,
          h,
          frame.pieces.length,
          times.live,
          state.run,
          Object.keys(state.steps),
        ].join();
        if (key === drawn) return false;
        drawn = key;
      }
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      const ratio = Math.min(2, devicePixelRatio || 1);
      if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
      const size = renderer.getSize(new THREE.Vector2());
      if (size.x !== w + GAP_PX || size.y !== h) renderer.setSize(w + GAP_PX, h, false);
      aim(frame, times, t, dt, w, h);
      if (!still) play(dt);
      drawSlabs(frame.numbers, times, t, reveal);
      const covers = visible > 0 ? drawPieces(frame, times, t, w, h) : [];
      const cut = reveal > 0 ? mix(...sweep(w, h), reveal) : 0;
      slabUniforms.px.value = ratio;
      slabUniforms.cut.value = cut * ratio;
      pieceUniforms.size.value.set(w + GAP_PX, h, GAP_PX);
      renderer.setClearColor(ground, 1);
      renderer.clear();
      renderer.render(scene, camera);
      view.style.opacity = labels.style.opacity = String(visible);
      drawNumbers(frame, times, t, covers, 1 - reveal, [w, h, ratio]);
      return false;
    },
    /** The pointer over the view: slabs near it spread, a flick spins them. */
    touch(at: Readonly<{ x: number; y: number }> | null) {
      if (!at || !fit) {
        hand.y = null;
        return;
      }
      if (hand.y !== null) hand.moved += at.x - hand.x;
      hand.x = at.x;
      const unit = host.clientHeight / 2 / HALF_FOV / camera.position.distanceTo(fit.center);
      hand.y = fit.center.y + (host.clientHeight / 2 - at.y) / unit;
    },
    dispose() {
      slabGeometry.dispose();
      pieceGeometry.dispose();
      slabMesh.material.dispose();
      pieceMesh.material.dispose();
      grid?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      sheet.remove();
    },
  };
}
