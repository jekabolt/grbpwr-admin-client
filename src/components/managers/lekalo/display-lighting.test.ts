import { expect, it } from 'vitest';
import {
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  ShaderLib,
  SphereGeometry,
  type WebGLProgramParametersWithUniforms,
  type WebGLRenderer,
} from 'three';
import {
  createMeasurementSurfaceAcceptedClothMeshV1,
  fittedClothNearV1,
  updateMeasurementSurfaceAcceptedClothFrameV1,
} from 'components/managers/lekalo/vendor/components/shared/measurement-watertight-surface-v1-stage';
import {
  cottonWeaveChartV1,
  cottonWeaveRepeatMmV1,
  createMeasurementSurfaceCottonMapsV1,
} from 'components/managers/lekalo/vendor/components/shared/measurement-surface-cotton-v1';
import { PURPOSE } from 'lib/pattern-import/fabrics/scope';
import { displayFabric, separateStock } from './display-fabric';
import { prepareDisplayLighting, prepareFoldLift } from './display-lighting';

it('follows the grain on the cut without changing repeat length or handedness', () => {
  const spacing = cottonWeaveRepeatMmV1 / 1000;
  for (const degrees of [0, 55, 90, 92.5, 180, 270]) {
    const theta = (degrees * Math.PI) / 180;
    const dx = spacing * Math.cos(theta),
      dy = spacing * Math.sin(theta);
    const uv = new Float32Array(4);
    const weave = cottonWeaveChartV1(degrees);
    weave(uv, 0, dx, dy);
    weave(uv, 1, dy, -dx);
    expect(uv[0]).toBeCloseTo(0, 7);
    expect(uv[1]).toBeCloseTo(1, 7);
    expect(uv[2]).toBeCloseTo(1, 7);
    expect(uv[3]).toBeCloseTo(0, 7);
  }
});

it('varies the crossings beyond one fiber tile without shifting the dye', () => {
  const maps = createMeasurementSurfaceCottonMapsV1();
  try {
    const { aoMap, normalMap } = maps;
    expect(aoMap.channel).toBe(normalMap.channel);
    const { width, data } = aoMap.image;
    const yarns = Math.round(2 / aoMap.repeat.x);
    expect(yarns).toBeLessThan(width);
    let sum = 0,
      difference = 0;
    for (let y = 0; y < width; y++) {
      for (let x = 0; x < width; x++) {
        const sample = (u: number) => data[(y * width + u) * 4 + 2]!;
        sum += sample(x);
        difference += Math.abs(sample(x) - sample((x + yarns) % width));
      }
    }
    expect(Math.abs(sum / (width * width) - 128)).toBeLessThan(1);
    expect(difference / (width * width)).toBeGreaterThan(1);
  } finally {
    Object.values(maps).forEach((map) => map.dispose());
  }
});

const chart = (
  [
    [0, 0],
    [0, 1],
    [-1, 0],
    [1, 0],
  ] as const
).map((flat) => ({ panelId: 'p', flat }));
const corners = Uint32Array.of(0, 1, 2, 0, 3, 1);

it('does not borrow the shell weave or finish for a separate article without a preset', () => {
  const shell = { stockCode: 'a', weightGsm: 185, composition: [], grainDegrees: 90 };
  const lining = { ...shell, stockCode: 'b' };
  const fabricByPiece = new Map([
    ['outside', shell],
    ['inside', lining],
  ]);
  const pieces = [{ pieceId: 'outside' }, { pieceId: 'inside' }];
  const fixture = {
    pieces,
    fabricByPiece,
    patternSlots: new Map([['inside', PURPOSE.lining]] as const),
    sheetLayers: { fabrics: new Map([[PURPOSE.main, shell]] as const) },
  };
  const cloth = displayFabric('cotton', undefined, fixture);
  expect(cloth.cut('outside', 'outside').fabricPreset).toBe('cotton');
  expect(cloth.cut('copy', 'inside').fabricPreset).toBeNull();
  expect(separateStock(fixture, 'inside')).toBe(true);
  expect(displayFabric('cotton', undefined, { ...fixture, pieces: [pieces[1]!] }).hasCotton).toBe(
    false,
  );
  fabricByPiece.set('inside', { ...shell, stockCode: ' a ' });
  expect(separateStock(fixture, 'inside')).toBe(false);
  expect(displayFabric('cotton', undefined, fixture).cut('copy', 'inside').fabricPreset).toBe(
    'cotton',
  );
});

it('keeps main sheets with different articles separate regardless of import order', () => {
  const first = {
    stockCode: 'a',
    weightGsm: 185,
    composition: [],
    grainDegrees: 0,
    preset: 'cotton',
  };
  const second = { stockCode: 'b', weightGsm: 185, composition: [], grainDegrees: 90 };
  const pieces = [{ pieceId: 'front' }, { pieceId: 'back' }];
  const patternSlots = new Map(pieces.map((p) => [p.pieceId, PURPOSE.main] as const));
  for (const order of [pieces, pieces.slice().reverse()]) {
    const fabricByPiece = new Map(
      order.map((p) => [p.pieceId, p.pieceId === 'front' ? first : second] as const),
    );
    const fixture = { pieces, patternSlots, fabricByPiece, sheetLayers: { fabrics: new Map() } };
    const cloth = displayFabric('cotton', undefined, fixture);
    expect(cloth.cut('front', 'front').fabricPreset).toBe('cotton');
    expect(cloth.cut('back', 'back').fabricPreset).toBeNull();
    expect(separateStock(fixture, 'front')).toBe(true);
    expect(separateStock(fixture, 'back')).toBe(true);
    fabricByPiece.set('back', { ...second, stockCode: 'a ' });
    expect(separateStock(fixture, 'back')).toBe(false);
    expect(displayFabric('cotton', undefined, fixture).cut('back', 'back').fabricPreset).toBe(
      'cotton',
    );
  }
});

it('distinguishes an inherited weight class from the same weave assigned to a piece', () => {
  const stock = { stockCode: 'a', weightGsm: 120, composition: [], grainDegrees: 90 };
  const fabricByPiece = new Map<string, typeof stock & { preset?: string }>([
    ['outer', stock],
    ['inside', { ...stock, preset: 'cotton' }],
    ['other', { ...stock, stockCode: 'b' }],
  ]);
  const fixture = {
    pieces: [...fabricByPiece.keys()].map((pieceId) => ({ pieceId })),
    fabricByPiece,
    sheetLayers: { fabrics: new Map([[PURPOSE.main, stock]] as const) },
  };
  const cloth = displayFabric('cotton', { band: { preset: 'cotton' } }, fixture);
  expect(cloth.cut('outer', 'outer')).toMatchObject({
    fabricPreset: 'cotton',
    inheritsFabric: true,
  });
  expect(cloth.cut('inside', 'inside')).toMatchObject({
    fabricPreset: 'cotton',
    inheritsFabric: false,
  });
  expect(cloth.cut('band', 'outer')).toMatchObject({
    fabricPreset: 'cotton',
    inheritsFabric: false,
  });
  expect(cloth.cut('other', 'other')).toMatchObject({ fabricPreset: null, inheritsFabric: false });
});

it('keeps the finish without sampling a cotton chart from a reused fit', () => {
  const frame = {
    frameNumber: 1,
    isCurrent: () => true,
    positionsM: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
    cottonWeaveUvInDrawOrder: Float32Array.of(0, 0, 1, 0, 0, 1),
    ranges: [
      { triangleOffset: 0, triangleCount: 1, color: 0x112233, roughness: 0.39, fabricPreset: null },
    ],
  };
  const mesh = createMeasurementSurfaceAcceptedClothMeshV1(frame)!;
  try {
    expect(mesh.geometry.hasAttribute('uv1')).toBe(false);
    expect(mesh.material[0]!.normalMap).toBeNull();
    expect(mesh.material[0]!.color.getHex()).toBe(0x112233);
    expect(mesh.material[0]!.roughness).toBe(0.39);
    const ranges = [{ ...frame.ranges[0]!, fabricPreset: 'cotton' }];
    expect(updateMeasurementSurfaceAcceptedClothFrameV1(mesh, frame, { ...frame, ranges })).toBe(
      false,
    );
  } finally {
    mesh.geometry.dispose();
    mesh.material.forEach((m) => m.dispose());
  }
});

it('uses an explicit sheet weave and the grain of the actual cut without deriving either from weight', () => {
  const fabric = {
    stockCode: 'b',
    weightGsm: 170,
    composition: [],
    grainDegrees: 0,
    preset: 'cotton',
  };
  const fixture = {
    fabricByPiece: new Map([['inside', fabric]]),
    pieces: [{ pieceId: 'inside', grainDegrees: 20 }],
    patternSlots: new Map([['inside', PURPOSE.lining]] as const),
  };
  const cloth = displayFabric('linen', { copy: { preset: 'jersey', grainDegrees: 90 } }, fixture);
  expect(cloth.hasCotton).toBe(true);
  const a = cloth.cut('inside', 'inside'),
    b = cloth.cut('copy', 'inside');
  expect(a.fabricPreset).toBe('cotton');
  expect(b.fabricPreset).toBe('jersey');
  const uv = new Float32Array(4);
  a.weave(uv, 0, cottonWeaveRepeatMmV1 / 1000, 0);
  b.weave(uv, 1, cottonWeaveRepeatMmV1 / 1000, 0);
  expect(uv[0]).toBeCloseTo(0);
  expect(uv[1]).toBeCloseTo(1);
  expect(uv[2]).toBeCloseTo(1);
  expect(uv[3]).toBeCloseTo(0);
});

it('keeps the cotton chart on the woven piece when an adjoining band has its own material', () => {
  const ranges = ['cotton', 'jersey'].map((fabricPreset, triangleOffset) => ({
    fabricPreset,
    triangleOffset,
    triangleCount: 1,
    color: 0x112233,
  }));
  const frame = {
    frameNumber: 1,
    isCurrent: () => true,
    ranges,
    positionsM: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0),
    cottonWeaveUvInDrawOrder: Float32Array.of(0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1),
  };
  const mesh = createMeasurementSurfaceAcceptedClothMeshV1(frame)!;
  try {
    expect(mesh.material[0]!.normalMap).toBeTruthy();
    expect(mesh.material[1]!.normalMap).toBeNull();
    expect(mesh.material[1]!.aoMap).toBeNull();
    const next = {
      ...frame,
      frameNumber: 2,
      ranges: ranges.map((r) => ({ ...r, color: 0x997755 })),
    };
    expect(updateMeasurementSurfaceAcceptedClothFrameV1(mesh, frame, next)).toBe(true);
    expect(mesh.material[0]!.normalMap).toBeTruthy();
    expect(mesh.material[1]!.normalMap).toBeNull();
    const swapped = ranges.map((r, i) => ({ ...r, fabricPreset: ranges[1 - i]!.fabricPreset }));
    expect(
      updateMeasurementSurfaceAcceptedClothFrameV1(mesh, next, { ...next, ranges: swapped }),
    ).toBe(false);
  } finally {
    mesh.geometry.dispose();
    mesh.material.forEach((m) => m.dispose());
  }
});

const fold = {
  panels: ['p'],
  path: [
    [0, 0],
    [0, 1],
  ],
  angle: 90,
} as const;

it('fits depth only in front of visible bounds and keeps the normal near plane inside the garment', () => {
  const view = new PerspectiveCamera(35, 1, 0.001, 50);
  view.position.set(0, 0, 4);
  const scene = new Scene();
  const cloth = new Mesh(new SphereGeometry(1), new MeshBasicMaterial());
  scene.add(cloth);
  const hardware = new InstancedMesh(cloth.geometry, cloth.material, 1);
  hardware.scale.setScalar(0.1);
  hardware.position.set(0, 0, 1.5);
  hardware.setMatrixAt(0, new Matrix4().makeTranslation(0, 0, 5));
  scene.add(hardware);
  scene.updateMatrixWorld(true);
  try {
    expect(fittedClothNearV1(scene, view)).toBeCloseTo(0.95);
    hardware.visible = false;
    expect(fittedClothNearV1(scene, view)).toBeCloseTo(1.5);
    view.position.set(0.9, 0, 0);
    view.lookAt(0, 0, 0);
    expect(fittedClothNearV1(scene, view)).toBe(view.near);
    expect(view.near).toBe(0.001);
  } finally {
    hardware.dispose();
    cloth.geometry.dispose();
    cloth.material.dispose();
  }
});

it('samples shadows on covered cloth on both ends of the shader interface', () => {
  const mesh = createMeasurementSurfaceAcceptedClothMeshV1({
    frameNumber: 1,
    isCurrent: () => true,
    positionsM: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
    seamDistancesM: new Float32Array(9).fill(1),
    ranges: [{ triangleOffset: 0, triangleCount: 1, color: 0xffffff }],
  })!;
  const material = mesh.material[0]!;
  try {
    for (const program of [ShaderLib.standard, ShaderLib.physical]) {
      const shader = { ...program, uniforms: {} } as WebGLProgramParametersWithUniforms;
      material.onBeforeCompile(shader, {} as WebGLRenderer);
      for (const source of [shader.vertexShader, shader.fragmentShader])
        expect(source).toContain('centroid varying vec4 vDirectionalShadowCoord');
      for (const source of [shader.vertexShader, shader.fragmentShader])
        expect(source).toContain('uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];');
      expect(shader.fragmentShader).toContain(
        'mat3(directionalShadowMatrix[ i ]) * inverseTransformDirection(nonPerturbedNormal, viewMatrix)',
      );
      const shadow = shader.fragmentShader.split('float fabricShadow(')[1]!;
      expect(shadow.indexOf('q.xy += away')).toBeGreaterThan(shadow.indexOf('if (radius == 0.0)'));
      expect(shadow.indexOf('q.xy += away')).toBeLessThan(shadow.indexOf('float contact ='));
      expect(shadow).toContain('min(length(dx), length(dy)) * size.x');
      expect(shadow).toContain('if (softness == 0.0)');
      expect(shadow).toContain(
        'weight.x * weight.y * smoothstep(-1.0, 1.0, (depth - q.z) * size.x + spread)',
      );
    }
  } finally {
    mesh.geometry.dispose();
    material.dispose();
  }
});

it('uses the same light at grazing angles for the cloth, glint and sheen', () => {
  const mesh = createMeasurementSurfaceAcceptedClothMeshV1({
    frameNumber: 1,
    isCurrent: () => true,
    positionsM: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
    seamDistancesM: new Float32Array(9).fill(1),
    ranges: [{ triangleOffset: 0, triangleCount: 1, color: 0x343837 }],
  })!;
  const material = mesh.material[0]!;
  try {
    const shader = { ...ShaderLib.physical, uniforms: {} } as WebGLProgramParametersWithUniforms;
    material.onBeforeCompile(shader, {} as WebGLRenderer);
    const source = shader.fragmentShader;
    expect(source).toContain('float fabricCosine(float cosine)');
    expect(source).toContain(
      'dotNL = fabricCosine( dot( geometryNormal, directLight.direction ) )',
    );
    for (const brdf of ['BRDF_GGX', 'BRDF_Sheen']) {
      const body = source.split('vec3 ' + brdf + '(')[1]!.split('}')[0]!;
      expect(body).toContain('dotNL = fabricCosine( dot( normal, lightDir ) )');
    }
  } finally {
    mesh.geometry.dispose();
    material.dispose();
  }
});

it('filters the direct glint on glossy cloth without changing the catalogue finish', () => {
  const mesh = createMeasurementSurfaceAcceptedClothMeshV1({
    frameNumber: 1,
    isCurrent: () => true,
    positionsM: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
    seamDistancesM: new Float32Array(9).fill(1),
    ranges: [{ triangleOffset: 0, triangleCount: 1, color: 0x343837, roughness: 0.39 }],
  })!;
  const material = mesh.material[0]!;
  try {
    const shader = { ...ShaderLib.standard, uniforms: {} } as WebGLProgramParametersWithUniforms;
    material.onBeforeCompile(shader, {} as WebGLRenderer);
    const direct = shader.fragmentShader.split('vec3 BRDF_GGX(')[1]!.split('return F *')[0]!;
    expect(direct).toContain('D_GGX( sourceAlpha, dotNH )');
    expect(direct).toContain('V_GGX_SmithCorrelated( alpha, dotNL, dotNV )');
    expect(shader.fragmentShader).toContain('room / (room + shine * gloss)');
    expect(material.roughness).toBe(0.39);
    expect(material.color.getHex()).toBe(0x343837);
  } finally {
    mesh.geometry.dispose();
    material.dispose();
  }
});

it('spreads light across an isolated short interior edge but leaves sharp turns and boundaries intact', () => {
  const faces = Uint32Array.of(0, 1, 4, 1, 5, 4, 1, 2, 5, 2, 3, 5, 3, 4, 5, 3, 0, 4);
  const surface = (width: number, angle: number) => {
    const points = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
      [-width, 0],
      [width, 0],
    ] as const;
    const sheet = points.map((flat) => ({ panelId: 'p', flat }));
    const positions = Float32Array.from(points.flatMap(([x, y]) => [x, y, 0]));
    const original = positions.slice();
    const normals = Float32Array.from(
      points.flatMap(([x]) => [Math.sign(x) * Math.sin(angle), 0, Math.cos(angle)]),
    );
    const field = prepareDisplayLighting(sheet, faces, []).smooth(positions, normals);
    expect(positions).toEqual(original);
    return field;
  };
  const narrow = surface(0.02, 0.36),
    regular = surface(0.32, 0.36);
  expect(narrow.slice(0, 12)).toEqual(regular.slice(0, 12));
  expect(narrow[15]).toBeGreaterThan(0);
  expect(narrow[15]).toBeLessThan(regular[15]! * 0.1);
  expect(narrow[15]).toBeCloseTo(-narrow[12]!, 6);
  for (const i of [12, 15]) expect(Math.hypot(...narrow.slice(i, i + 3))).toBeCloseTo(1, 6);
  expect(surface(0.02, Math.PI / 2)).toEqual(surface(0.32, Math.PI / 2));
});

it('lights both sides of an authored crease independently without moving the surface', () => {
  const mesh = prepareDisplayLighting(chart, corners, [fold]);
  const positions = Float32Array.of(0, 0, 0, 0, 1, 0, -1, 0, 0, 0, 0, 1);
  const original = positions.slice();
  const field = mesh.smooth(positions, Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1, -1, 0, 0));
  const read = (i: number) => [...field.slice(3 * mesh.slots[i]!, 3 * mesh.slots[i]! + 3)];
  expect(read(0)).toEqual([0, 0, 1]);
  expect(read(3)).toEqual([-1, 0, 0]);
  expect(positions).toEqual(original);
});

it('keeps the continuous crease as two folds narrow to a fraction of a triangle', () => {
  const panel = (
    [
      [-3, 0],
      [0, 0],
      [0, 3],
      [0, -3],
      [-3, 3],
      [3, 1],
    ] as const
  ).map((flat) => ({ panelId: 'p', flat }));
  const main = {
    ...fold,
    path: [
      [0, -6],
      [0, 6],
    ] as const,
  };
  const diagonal = {
    ...fold,
    path: [
      [0, -6],
      [-2, 6],
    ] as const,
  };
  const faces = Uint32Array.of(0, 1, 2, 0, 3, 1, 0, 2, 4, 1, 5, 2);
  for (const lines of [
    [main, diagonal],
    [diagonal, main],
  ]) {
    const { slots, crease } = prepareDisplayLighting(panel, faces, lines);
    // The slender tip retains both neighbouring normals. The triangle
    // across the upright fold still has distinct normals on both ends.
    expect(slots[0]).toBe(slots[3]);
    expect(slots[0]).toBe(slots[6]);
    expect(slots[1]).toBe(slots[5]);
    expect(slots[2]).toBe(slots[7]);
    expect(slots[1]).not.toBe(slots[9]);
    expect(slots[2]).not.toBe(slots[11]);
    expect(crease).toEqual(new Set([0, 1, 2]));
    for (const vertex of crease) expect(slots).toContain(vertex);
  }

  // With room for two faces between folds, keep the full strip separate.
  const parallel = {
    ...fold,
    path: [
      [-1.5, -6],
      [-1.5, 6],
    ] as const,
  };
  const { slots } = prepareDisplayLighting(panel, faces, [main, parallel]);
  expect(slots[0]).toBe(slots[3]);
  expect(slots[0]).not.toBe(slots[6]);
  expect(slots[1]).not.toBe(slots[9]);
});

it('keeps the light continuous outside the specified panel and beyond a fold end', () => {
  for (const other of [
    { ...fold, panels: ['q'] },
    {
      ...fold,
      path: [
        [0, 2],
        [0, 3],
      ] as const,
    },
    { ...fold, angle: 0 },
  ]) {
    expect(prepareDisplayLighting(chart, corners, [other]).slots).toEqual(corners);
  }
});

it('carries the crease to another ply with a different cut origin', () => {
  const pair = [
    ...chart,
    ...chart.map(({ flat: [x, y] }) => ({ panelId: 'other', flat: [x + 5, y + 7] as const })),
  ];
  const mesh = prepareDisplayLighting(
    pair,
    Uint32Array.from([...corners, ...corners.map((v) => v + 4)]),
    [{ ...fold, panels: ['p', 'other'] }],
  );
  expect([...mesh.crease]).toEqual([0, 1, 4, 5]);
});

it('extends offsets from both flanks without normalizing or moving a disconnected layer', () => {
  const field = prepareFoldLift(5, corners, new Set([0, 1]));
  const n = Float32Array.of(1, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, -1, 0, 1, 0);
  const sides = Float32Array.of(1, 1, 0.5, -0.5, 1);
  const before = n.slice();
  const lift = field(n, sides, 0.002)!;
  for (let v = 0; v < 4; v++) expect([...lift.slice(v * 3, v * 3 + 3)]).toEqual([0, 0, 0.001]);
  expect([...lift.slice(12)]).toEqual([0, 0.002, 0]);
  expect(n).toEqual(before);
  expect(field(n, sides, 0)).toBeUndefined();
});
