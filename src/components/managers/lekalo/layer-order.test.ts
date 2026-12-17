// LEKALO_DENSE_SCENE=<a dense shirt scene .json> node --test scripts/cloth/lekalo-shirt/layer-order.test.ts
// The shirt's scene gives the order gpu-fit holds by piece names today; the small charts check each rule.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  layerInputFromScene,
  layerOrder,
  type LayerInput,
  type LayerScene,
  type LayerVec,
} from './layer-order.ts';

const source = process.env.LEKALO_DENSE_SCENE;
const shirt = source ? (JSON.parse(readFileSync(source, 'utf8')) as LayerScene) : undefined;
const brief = ({ relations, refusals }: ReturnType<typeof layerOrder>) => ({
  relations: relations.map(({ over, under, by, source, facing, turned }) =>
    [
      over,
      'over',
      under,
      by,
      source,
      facing ? 'facing ' + facing : '',
      turned ? 'turned ' + turned.over + ' over ' + turned.under : '',
    ]
      .filter(Boolean)
      .join(' '),
  ),
  refusals: refusals.map(({ pieces, why }) => pieces.join('+') + ': ' + why),
});

test(
  'the shirt: yoke over its facing, collar over its facing at the neck, the buttonhole front on top',
  { skip: !shirt },
  () => {
    const order = layerOrder(layerInputFromScene(shirt!));
    assert.deepEqual(brief(order), {
      relations: [
        'BP over BP_2 sewn-layers derived facing BP_2',
        'CLR_3 over CLR_4 sewn-layers derived facing CLR_4',
        'FP_L over FP_R closure derived',
      ],
      refusals: [],
    });
    assert.deepEqual(Object.fromEntries([...order.layers].map(([id, { value }]) => [id, value])), {
      BP: 1,
      FP_R: 0,
      SL_R: 0,
      SL_L: 0,
      BP_1: 0,
      CLR_3: 1,
      FP_L: 1,
      BP_2: 0,
      CLR_4: 0,
    });
    // its layers are sewn along 0.53 and 0.67 of their outlines, any other two pieces 0.24 at most: nothing near the threshold
    assert.deepEqual(
      order.relations.filter(({ uncertain }) => uncertain),
      [],
    );
    assert.deepEqual(order.doubtful, []);
  },
);

test(
  'the shirt with its collar fold: past the fold the facing is outside',
  { skip: !shirt },
  () => {
    const folded = {
      ...shirt!,
      foldLines: [{ id: 'fall', panels: ['CLR_3', 'CLR_4'], angle: 170 }],
    };
    assert.deepEqual(brief(layerOrder(layerInputFromScene(folded))).relations, [
      'BP over BP_2 sewn-layers derived facing BP_2',
      'CLR_3 over CLR_4 sewn-layers derived facing CLR_4 turned CLR_4 over CLR_3',
      'FP_L over FP_R closure derived',
    ]);
  },
);

test('the shirt: a layer set on a piece overrides the derived order', { skip: !shirt }, () => {
  const order = layerOrder(
    layerInputFromScene(shirt!),
    new Map([
      ['BP_2', 2],
      ['FP_R', 1],
    ]),
  );
  assert.deepEqual(brief(order), {
    relations: [
      'BP_2 over BP sewn-layers set facing BP_2',
      'CLR_3 over CLR_4 sewn-layers derived facing CLR_4',
    ],
    refusals: ['FP_L+FP_R: the same layer is set on both'],
  });
  assert.deepEqual(order.layers.get('BP_2'), { value: 2, source: 'set' });
  assert.deepEqual(order.layers.get('BP'), { value: 1, source: 'derived' });
});

// small charts: rectangles as outlines, seams as points sampled along shared edges
type Box = readonly [number, number, number, number];
const outline = ([x0, y0, x1, y1]: Box) => {
  const c: LayerVec[] = [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
  return c.map((p, i) => [p, c[(i + 1) % 4]!] as const);
};
const along = (a: LayerVec, b: LayerVec, shift: LayerVec = [0, 0], n = 6) =>
  Array.from({ length: n + 1 }, (_, i): readonly [LayerVec, LayerVec] => {
    const p: LayerVec = [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n];
    return [p, [p[0] + shift[0], p[1] + shift[1]]];
  });
// a body piece, a second piece sewn to it, and a facing laid out 1 m to the right of the body piece
const body: Box = [0, 0, 0.4, 0.3];
const facingShift: LayerVec = [1, 0];
const facingSeam = [
  ...along([0, 0], [0.4, 0], facingShift),
  ...along([0.4, 0], [0.4, 0.3], facingShift),
  ...along([0, 0.3], [0, 0], facingShift),
];

test('simulation takes the order from the project or a joint fold, never from the number of neighbours', () => {
  const input: LayerInput = {
    pieces: [
      { id: 'a', outline: outline(body) },
      { id: 'b', outline: outline([1, 0, 1.4, 0.3]) },
      { id: 'c', outline: outline([0, 0.3, 0.4, 0.8]) },
    ],
    joins: [
      { a: 'a', b: 'b', couples: facingSeam },
      { a: 'a', b: 'c', couples: along([0, 0.3], [0.4, 0.3]) },
    ],
  };
  const blank = layerOrder(input, new Map(), 'simulation');
  assert.equal(blank.relations.length, 0);
  assert.equal(blank.refusals[0]?.missing, 'layer');
  const levels = new Map([
    ['a', 0],
    ['b', 1],
  ]);
  assert.deepEqual(brief(layerOrder(input, levels, 'simulation')).relations, [
    'b over a sewn-layers set',
  ]);
  const turned = { ...input, folds: [{ id: 'pleat', pieces: ['a', 'b'], angle: 180 }] };
  assert.equal(layerOrder(turned, new Map(), 'simulation').relations[0]?.turned?.over, 'b');
  const stretched = {
    ...input,
    joins: [
      { a: 'a', b: 'b', couples: facingSeam.map(([p, q]) => [p, [q[0], q[1] * 1.03]] as const) },
    ],
  };
  assert.deepEqual(layerOrder(stretched, levels, 'simulation').relations, []);
});

test('a facing sewn to its piece alone lies under it; the piece sewn into the garment is outside', () => {
  const input: LayerInput = {
    pieces: [
      { id: 'a', outline: outline(body) },
      { id: 'b', outline: outline([1, 0, 1.4, 0.3]) },
      { id: 'c', outline: outline([0, 0.3, 0.4, 0.8]) },
    ],
    joins: [
      { a: 'a', b: 'b', couples: facingSeam },
      { a: 'a', b: 'c', couples: along([0, 0.3], [0.4, 0.3]) },
    ],
  };
  assert.deepEqual(brief(layerOrder(input)), {
    relations: ['a over b sewn-layers derived facing b'],
    refusals: [],
  });
});

test('two layers both sewn into the garment: a refusal that asks for layer', () => {
  const input: LayerInput = {
    pieces: [
      { id: 'a', outline: outline(body) },
      { id: 'b', outline: outline([1, 0, 1.4, 0.3]) },
      { id: 'c', outline: outline([0, 0.3, 0.4, 0.8]) },
    ],
    joins: [
      { a: 'a', b: 'b', couples: facingSeam },
      { a: 'a', b: 'c', couples: along([0, 0.3], [0.4, 0.3]) },
      { a: 'b', b: 'c', couples: along([1, 0.3], [1.4, 0.3], [-1, 0]) },
    ],
  };
  const order = layerOrder(input);
  assert.deepEqual(brief(order).refusals, ['a+b: both layers are sewn into the garment']);
  assert.equal(order.refusals[0]!.missing, 'layer');
  assert.deepEqual(brief(layerOrder(input, new Map([['b', 1]]))).relations, [
    'b over a sewn-layers set',
  ]);
});

test('a patch pocket and a ruffle are not layers of the piece they are sewn to', () => {
  const pocket: LayerInput = {
    pieces: [
      { id: 'front', outline: outline(body) },
      { id: 'pocket', outline: outline([1, 0, 1.1, 0.1]) },
    ],
    // sewn on three sides, onto the front's middle
    joins: [
      {
        a: 'pocket',
        b: 'front',
        couples: [
          ...along([1, 0], [1.1, 0], [-0.85, 0.1]),
          ...along([1.1, 0], [1.1, 0.1], [-0.85, 0.1]),
          ...along([1, 0.1], [1, 0], [-0.85, 0.1]),
        ],
      },
    ],
  };
  const ruffle: LayerInput = {
    pieces: [
      { id: 'skirt', outline: outline(body) },
      { id: 'ruffle', outline: outline([0, -0.1, 0.4, 0]) },
    ],
    joins: [{ a: 'skirt', b: 'ruffle', couples: along([0, 0], [0.4, 0]) }],
  };
  assert.deepEqual(layerOrder(pocket).relations, []);
  assert.deepEqual(layerOrder(ruffle).relations, []);
});

test('the buttonhole piece lies over the button piece; holes on both is a refusal', () => {
  const pieces = [
    { id: 'left', outline: outline([0, 0, 0.3, 0.7]) },
    { id: 'right', outline: outline([0.5, 0, 0.8, 0.7]) },
  ];
  assert.deepEqual(
    brief(layerOrder({ pieces, joins: [], closures: [{ button: 'right', hole: 'left' }] }))
      .relations,
    ['left over right closure derived'],
  );
  const mixed = layerOrder({
    pieces,
    joins: [],
    closures: [
      { button: 'right', hole: 'left' },
      { button: 'left', hole: 'right' },
    ],
  });
  assert.deepEqual(brief(mixed).refusals, ['left+right: both pieces carry buttonholes']);
});

test('a sewn share near the threshold is flagged, not decided silently', () => {
  // outlines cut into short steps, so the share sewn counts along each side
  const fine = (box: Box, n = 20) =>
    outline(box).flatMap(([a, b]) =>
      Array.from({ length: n }, (_, i): readonly [LayerVec, LayerVec] => [
        [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n],
        [a[0] + ((b[0] - a[0]) * (i + 1)) / n, a[1] + ((b[1] - a[1]) * (i + 1)) / n],
      ]),
    );
  // a facing sewn along the bottom and up the right side to `up`, out of a 0.4 × 0.3 outline
  const sewnTo = (up: number): LayerInput => ({
    pieces: [
      { id: 'a', outline: fine(body) },
      { id: 'b', outline: fine([1, 0, 1.4, 0.3]) },
      { id: 'c', outline: fine([0, 0.3, 0.4, 0.8]) },
    ],
    joins: [
      {
        a: 'a',
        b: 'b',
        couples: [
          ...along([0, 0], [0.4, 0], facingShift),
          ...along([0.4, 0], [0.4, up], facingShift).slice(1),
        ],
      },
      { a: 'a', b: 'c', couples: along([0, 0.3], [0.4, 0.3]) },
    ],
  });
  const near = layerOrder(sewnTo(0.25)); // (0.4 + 0.255) / 1.4 = 0.47: over the threshold, within its band
  assert.deepEqual(brief(near).relations, ['a over b sewn-layers derived facing b']);
  assert.ok(near.relations[0]!.uncertain!.share > 0.4 && near.relations[0]!.uncertain!.share < 0.5);
  assert.deepEqual(near.doubtful, []);
  // a layer set on either piece settles the pair: nothing is left uncertain
  const settled = layerOrder(sewnTo(0.25), new Map([['b', 2]]));
  assert.deepEqual(brief(settled).relations, ['b over a sewn-layers set facing b']);
  assert.equal(settled.relations[0]!.uncertain, undefined);

  const under = layerOrder(sewnTo(0.12)); // (0.4 + 0.12) / 1.4 = 0.37: under the threshold, within its band
  assert.deepEqual(brief(under), { relations: [], refusals: [] });
  assert.deepEqual(
    under.doubtful.map(({ pieces }) => pieces.join('+')),
    ['a+b'],
  );
  assert.ok(under.doubtful[0]!.share > 0.3 && under.doubtful[0]!.share < 0.4);

  const sure = layerOrder(sewnTo(0.3)); // (0.4 + 0.3) / 1.4 = 0.5
  assert.equal(sure.relations[0]!.uncertain, undefined);
});
