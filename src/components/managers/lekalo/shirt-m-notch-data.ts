// Authored and projected match stations from the saved Drafted in Lekalo M sheet.
// Coordinates are DXF material millimetres. A tip marks a new, projected cut-notch.
export type DraftMPoint = readonly [number, number];
type DraftMSpan = Readonly<{
  pieceId: string;
  walkBackward: boolean;
  cutEnds: readonly [DraftMPoint, DraftMPoint];
}>;
type DraftMNotch = Readonly<{
  id: string;
  cut: DraftMPoint;
  sewing: DraftMPoint;
  tip?: DraftMPoint;
}>;
export type DraftMMatchRecipe = Readonly<{
  id: string;
  operationNumber: number;
  direction: 'same' | 'reversed';
  a: DraftMSpan;
  b: DraftMSpan;
  pairs: readonly Readonly<{ a: DraftMNotch; b: DraftMNotch }>[];
}>;

export const draftMWorkspaceSha256 =
  '32adddd781cacba0667dc0d0ad7e641038e2c55e77081b30a251d99b47ece395';

// Original implicit order and authored sewing choices in this archive.
// Later edits may set an explicit contour, which always takes precedence.
export const draftMSequence: readonly {
  id: string;
  operation: number;
  stitching?: { orderedNotches: boolean; finish?: 'turn' | 'stitch' };
}[] = [
  {
    id: '028107cc-f8a1-4aae-ac90-38c547d09075',
    operation: 10,
    stitching: { orderedNotches: true, finish: 'turn' },
  },
  {
    id: 'd5d4c33a-caeb-4680-aebe-25f5fa3fd21f',
    operation: 20,
    stitching: { orderedNotches: true, finish: 'turn' },
  },
  {
    id: '2f76f9c5-6fa8-43a0-bdc3-14e9a03a5163',
    operation: 30,
    stitching: { orderedNotches: true, finish: 'turn' },
  },
  {
    id: 'abc7c21f-1971-4a64-837e-301efba02c76',
    operation: 40,
    stitching: { orderedNotches: true, finish: 'turn' },
  },
  { id: '4317f422-6088-494d-958c-d7166f62200a', operation: 50 },
  { id: 'f2d70efe-92c0-4a5c-a65e-0dc64b284075', operation: 60 },
  {
    id: '727cde2d-6c20-4f25-8193-7db80165a269',
    operation: 70,
    stitching: { orderedNotches: true },
  },
  {
    id: '4398f9f2-009c-433b-aff9-51c3a3b9f71f',
    operation: 80,
    stitching: { orderedNotches: true },
  },
  {
    id: '6de91ca4-19af-493f-9262-b422b0e29de6',
    operation: 90,
    stitching: { orderedNotches: true },
  },
  {
    id: 'd5dd473c-777d-4a90-b86e-46a6dcb7f21a',
    operation: 100,
    stitching: { orderedNotches: false, finish: 'turn' },
  },
  { id: '5f6d62a8-f4b5-4eb5-831f-d5fb3afd9532', operation: 110 },
  { id: '0afe4f03-823a-4fa2-aa09-3464fd3f0a0c', operation: 120 },
  {
    id: '3dcda38c-a2e9-4c96-9eec-456323c2a139',
    operation: 130,
    stitching: { orderedNotches: true },
  },
  { id: '86902f2f-b3e6-4f53-b62a-eac2c9610e83', operation: 140 },
  { id: 'ee4f5701-883b-4b48-8055-bc99085bc8a1', operation: 150 },
  {
    id: 'c32a70ac-2ff2-421a-93ae-06578171a199',
    operation: 160,
    stitching: { orderedNotches: false, finish: 'turn' },
  },
  { id: 'a6db1ab1-5c54-4d6c-a68f-3456d1a9541d', operation: 170 },
  { id: '4c4a0d97-bdf0-4c86-ac98-b14b4cc5a60b', operation: 180 },
  { id: '3b8d0953-99c1-4f45-b4d2-ecdc03f32033', operation: 190 },
  {
    id: '6d72987b-94ba-426a-9673-9958dce22af0',
    operation: 200,
    stitching: { orderedNotches: true, finish: 'stitch' },
  },
];
export const draftMPartialSequences = [
  '100,110,120',
  '140,150,160',
  '100,110,120,230,240,250',
  '260,270,280,140,150,160',
];
export const draftMRepairedPositions = [9, 10, 11, 13, 14, 15];
export const draftMSharedNotches = [
  { operation: 170, neighbour: 180, index: 0 },
  { operation: 190, neighbour: 180, index: -1 },
];

export const draftMMatchRecipes: readonly DraftMMatchRecipe[] = [
  {
    id: '5f6d62a8-f4b5-4eb5-831f-d5fb3afd9532',
    operationNumber: 110,
    direction: 'reversed',
    a: {
      pieceId: 'piece-2b820c9c-eb0b-4c0b-bd72-4657fd5fc5e4',
      walkBackward: false,
      cutEnds: [
        [672.4152293, 1422.1628223],
        [564.1445904, 1386.2808785],
      ],
    },
    b: {
      pieceId: 'piece-5050942a-78ac-4bd1-8a15-981b19cad986',
      walkBackward: false,
      cutEnds: [
        [-36.34787, 326.253052],
        [-22.589661, 442.585083],
      ],
    },
    pairs: [
      {
        a: {
          id: '366b49e7-9a9d-4321-9ce0-f5da7d4bf022',
          cut: [655.19031, 1423.64514],
          sewing: [655.19226, 1413.61609],
        },
        b: {
          id: 'm-projected-notch:5f6d62a8-f4b5-4eb5-831f-d5fb3afd9532:0',
          cut: [-25.9047911, 419.8146475],
          sewing: [-35.9564433, 421.290226],
          tip: [-29.8623752, 420.3956193],
        },
      },
    ],
  },
  {
    id: '0afe4f03-823a-4fa2-aa09-3464fd3f0a0c',
    operationNumber: 120,
    direction: 'reversed',
    a: {
      pieceId: 'piece-2b820c9c-eb0b-4c0b-bd72-4657fd5fc5e4',
      walkBackward: false,
      cutEnds: [
        [564.1445904, 1386.2808785],
        [419.933655, 1300.317383],
      ],
    },
    b: {
      pieceId: 'piece-20cf9d45-c450-4dda-b39d-f5a3a7834e4d',
      walkBackward: false,
      cutEnds: [
        [327.541321, 140.274536],
        [265.467957, 274.152771],
      ],
    },
    pairs: [
      {
        a: {
          id: '1705556d-2273-4783-a26f-186fde7b9799',
          cut: [526.66815, 1355.73804],
          sewing: [532.975492, 1347.9781431],
        },
        b: {
          id: 'm-projected-notch:0afe4f03-823a-4fa2-aa09-3464fd3f0a0c:0',
          cut: [262.7793085, 217.9182521],
          sewing: [252.785605, 217.5107336],
          tip: [258.7826299, 217.7552774],
        },
      },
    ],
  },
  {
    id: '86902f2f-b3e6-4f53-b62a-eac2c9610e83',
    operationNumber: 140,
    direction: 'reversed',
    a: {
      pieceId: 'piece-40df8a1b-448f-44bc-b38c-46f3f426428d',
      walkBackward: false,
      cutEnds: [
        [-440.136719, 1324.920898],
        [-584.443394, 1410.9563068],
      ],
    },
    b: {
      pieceId: 'piece-20cf9d45-c450-4dda-b39d-f5a3a7834e4d',
      walkBackward: false,
      cutEnds: [
        [-277.426331, 253.10083],
        [-328.166077, 114.436859],
      ],
    },
    pairs: [
      {
        a: {
          id: '2b5e5dab-29cb-4406-8e1c-e20aac02eb16',
          cut: [-546.87122, 1380.34155],
          sewing: [-553.1797403, 1372.5826767],
        },
        b: {
          id: 'm-projected-notch:86902f2f-b3e6-4f53-b62a-eac2c9610e83:0',
          cut: [-270.2563391, 197.5651945],
          sewing: [-260.0230284, 197.5475441],
          tip: [-266.256345, 197.5582953],
        },
      },
    ],
  },
  {
    id: 'ee4f5701-883b-4b48-8055-bc99085bc8a1',
    operationNumber: 150,
    direction: 'reversed',
    a: {
      pieceId: 'piece-40df8a1b-448f-44bc-b38c-46f3f426428d',
      walkBackward: false,
      cutEnds: [
        [-584.443394, 1410.9563068],
        [-692.7005354, 1446.7594831],
      ],
    },
    b: {
      pieceId: 'piece-5050942a-78ac-4bd1-8a15-981b19cad986',
      walkBackward: false,
      cutEnds: [
        [-543.448669, 442.585083],
        [-529.69043, 326.253052],
      ],
    },
    pairs: [
      {
        a: {
          id: 'ccdefb95-2abf-468b-b25c-93953e15ffcb',
          cut: [-675.39337, 1448.24866],
          sewing: [-675.41527, 1438.21808],
        },
        b: {
          id: 'm-projected-notch:ee4f5701-883b-4b48-8055-bc99085bc8a1:0',
          cut: [-540.1248988, 419.7555273],
          sewing: [-530.0731873, 421.2311052],
          tip: [-536.1673142, 420.3364955],
        },
      },
    ],
  },
  {
    id: 'a6db1ab1-5c54-4d6c-a68f-3456d1a9541d',
    operationNumber: 170,
    direction: 'same',
    a: {
      pieceId: 'piece-acd6d04c-55d8-4053-9c73-2d7f66af79f1',
      walkBackward: false,
      cutEnds: [
        [-232.349823, 1636.59668],
        [-95.7817277, 1655.2455495],
      ],
    },
    b: {
      pieceId: 'piece-cae9017a-e389-4866-a6a8-4ff60910a0c5',
      walkBackward: false,
      cutEnds: [
        [-92.219971, 1506.219604],
        [-185.634384, 1577.196777],
      ],
    },
    pairs: [
      {
        a: {
          id: 'c04f351d-fd9c-480f-b273-32727505f80c',
          cut: [-196.38615, 1639.73828],
          sewing: [-197.35117, 1649.69202],
        },
        b: {
          id: '688903a8-2d65-42e8-9d63-1cc18950663f',
          cut: [-126.53722, 1506.21973],
          sewing: [-127.8968799, 1496.3124943],
        },
      },
    ],
  },
  {
    id: '4c4a0d97-bdf0-4c86-ac98-b14b4cc5a60b',
    operationNumber: 180,
    direction: 'same',
    a: {
      pieceId: 'piece-acd6d04c-55d8-4053-9c73-2d7f66af79f1',
      walkBackward: false,
      cutEnds: [
        [-95.7817277, 1655.2455495],
        [110.0807371, 1655.245788],
      ],
    },
    b: {
      pieceId: 'piece-5050942a-78ac-4bd1-8a15-981b19cad986',
      walkBackward: false,
      cutEnds: [
        [-196.450165, 510.807159],
        [-369.588196, 510.807159],
      ],
    },
    pairs: [
      {
        a: {
          id: 'ea552782-ea9f-4145-9fae-f41e95ce1813',
          cut: [-93.91386, 1655.62329],
          sewing: [-95.6186155, 1665.4768605],
        },
        b: {
          id: 'm-projected-notch:4c4a0d97-bdf0-4c86-ac98-b14b4cc5a60b:0',
          cut: [-201.860632, 501.3344627],
          sewing: [-193.0108841, 496.4140557],
          tip: [-198.3646539, 499.3907197],
        },
      },
      {
        a: {
          id: '5d8055cb-e77a-4bc6-9515-6e8cb3951edb',
          cut: [7.15009, 1662.5083],
          sewing: [7.15009, 1672.50832],
        },
        b: {
          id: 'm-projected-notch:4c4a0d97-bdf0-4c86-ac98-b14b4cc5a60b:1',
          cut: [-283.01915, 472.4088179],
          sewing: [-283.01915, 462.41782],
          tip: [-283.01915, 468.4088179],
        },
      },
      {
        a: {
          id: 'd44c5935-8c63-4281-abe9-e0e6da4dd1db',
          cut: [108.21405, 1655.62329],
          sewing: [110.2157758, 1665.4209185],
        },
        b: {
          id: 'm-projected-notch:4c4a0d97-bdf0-4c86-ac98-b14b4cc5a60b:2',
          cut: [-364.3252266, 501.5928248],
          sewing: [-373.1719872, 496.6740787],
          tip: [-367.8212048, 499.6490818],
        },
      },
    ],
  },
  {
    id: '3b8d0953-99c1-4f45-b4d2-ecdc03f32033',
    operationNumber: 190,
    direction: 'same',
    a: {
      pieceId: 'piece-acd6d04c-55d8-4053-9c73-2d7f66af79f1',
      walkBackward: false,
      cutEnds: [
        [110.0807371, 1655.245788],
        [246.649963, 1636.59668],
      ],
    },
    b: {
      pieceId: 'piece-739e7715-0a1c-4cc8-a795-f91968b865f7',
      walkBackward: false,
      cutEnds: [
        [98.857346, 1577.229004],
        [5.442932, 1506.251709],
      ],
    },
    pairs: [
      {
        a: {
          id: '334e6081-c9e4-4271-b522-b6bee3ce15a6',
          cut: [210.68633, 1639.73828],
          sewing: [211.65134, 1649.69202],
        },
        b: {
          id: 'e0797c0f-ed15-4a14-87f0-a146760ee9c0',
          cut: [39.76018, 1506.25183],
          sewing: [41.1201061, 1496.3446632],
        },
      },
    ],
  },
];
