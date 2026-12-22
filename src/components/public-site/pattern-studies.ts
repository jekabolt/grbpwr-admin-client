import contours from './shirt-contours.json';

// The drawing and notches use local coordinates, with the piece number at the origin.
type Cut = {
  id: string;
  x: number;
  y: number;
  angle: number;
  path: string;
  notches: string[];
  scale?: number;
  labelY?: number;
};

const placements = [
  { x: 147, y: 145, angle: -11, w: 105, h: 204 },
  { x: 297, y: 143, angle: -2, w: 149, h: 203 },
  { x: 439, y: 191, angle: 22, w: 101, h: 176 },
  { x: 270, y: 306, angle: -7, w: 207, h: 57, labelY: -12.5 },
  { x: 109, y: 300, angle: 13, w: 59, h: 84 },
];

const shirt: Cut[] = contours.map((piece, index) => {
  const { w, h, ...placement } = placements[index];
  return {
    ...placement,
    id: piece.id,
    path: `M${piece.points[2]}Z`,
    notches: piece.notches,
    scale: Math.min(w / piece.width, h / piece.height),
  };
});

// Illustrative pattern sets for the public landing page.
const trousers: Cut[] = [
  {
    id: 'front',
    x: 133,
    y: 192,
    angle: -8,
    path: 'M-25 -144 Q-2 -139 32 -144 L31 -107 Q30 -69 52 -66 Q31 -2 29 47 L26 143 H-30 L-38 34 Q-45 -36 -43 -92 Z',
    notches: ['-43,-92', '31,-107', '-38,34', '29,47', '-29,134', '26,134'],
  },
  {
    id: 'back',
    x: 270,
    y: 188,
    angle: 5,
    path: 'M-35 -151 Q2 -138 42 -141 C55 -114 54 -63 47 -18 L36 44 L32 148 H-30 L-32 44 Q-34 -11 -65 -61 C-28 -66 -31 -93 -35 -151Z',
    notches: ['-6,-144', '52,-87', '36,44', '-32,44', '-32,39', '-30,139', '32,139'],
  },
  {
    id: 'pocket-bag',
    x: 423,
    y: 100,
    scale: 0.88,
    angle: 16,
    path: 'M-48 -53 L28 -53 L48 -5 L42 37 Q40 65 8 65 C-33 65 -52 46 -51 5Z',
    notches: ['-49,-31', '48,-5', '42,37'],
  },
  {
    id: 'fly-facing',
    x: 452,
    y: 257,
    angle: 12,
    path: 'M-19 -58 H19 V22 Q19 50 -11 58 H-19Z',
    notches: ['19,22', '-19,-49'],
  },
  {
    id: 'waistband',
    x: 378,
    y: 257,
    angle: 5,
    path: 'M-13 89 Q-23 3 -12 -85 L19 -87 Q8 0 18 88Z',
    notches: ['-15,68', '-18,0', '13.5,0', '17,-68'],
  },
];

const hoodie: Cut[] = [
  {
    id: 'front',
    x: 148,
    y: 146,
    angle: -8,
    path: 'M-71 92 L-76 -26 Q-54 -34 -53 -83 L-25 -94 C-20 -58 20 -58 25 -94 L53 -83 Q54 -34 76 -26 L71 92Z',
    notches: ['-57,-52', '57,-52', '0,-67', '-71,84', '71,84', '0,92'],
  },
  {
    id: 'hood',
    x: 313,
    y: 118,
    angle: 10,
    path: 'M-60 59 Q-53 40 -56 8 C-68 -57 -31 -85 21 -73 Q53 -67 61 -42 Q38 1 54 69 L35 78 Q-10 55 -60 59Z',
    notches: ['-56,8', '61,-42', '35,78', '-20,61'],
  },
  {
    id: 'sleeve',
    x: 427,
    y: 189,
    angle: 11,
    path: 'M-53 -70 C-31 -81 -26 -113 0 -113 C27 -113 26 -82 54 -70 L29 115 H-32Z',
    notches: ['0,-113', '-36,-85', '35,-85', '39,-81', '-32,108', '30,108'],
  },
  {
    id: 'pouch',
    x: 284,
    y: 279,
    angle: -6,
    path: 'M-73 47 V12 Q-42 -9 -40 -46 H40 Q42 -9 73 12 V47Z',
    notches: ['-73,12', '73,12', '0,-46', '0,47'],
  },
  {
    id: 'cuff',
    x: 122,
    y: 300,
    angle: 9,
    path: 'M-46 -25 H46 V25 H-46Z',
    notches: ['-46,0', '46,0'],
  },
];

const dress: Cut[] = [
  {
    id: 'front-bodice',
    x: 125,
    y: 130,
    angle: -9,
    path: 'M-43 -17 Q-13 -23 -12 -80 L9 -87 Q11 -50 48 -46 V76 Q1 79 -39 70 Q-31 34 -43 -17Z',
    notches: ['-18,-43', '48,67', '-8,75'],
  },
  {
    id: 'back-bodice',
    x: 258,
    y: 124,
    angle: 8,
    path: 'M-45 -71 Q-18 -70 -10 -85 L13 -77 Q12 -24 45 -16 Q34 29 42 73 Q0 80 -42 74Z',
    notches: ['18,-44', '20,-39', '8,77', '-42,66'],
  },
  {
    id: 'front-skirt',
    x: 416,
    y: 190,
    angle: 5,
    scale: 0.94,
    path: 'M-43 -139 Q-4 -128 33 -141 Q47 -119 49 -82 L91 123 Q34 149 -56 137Z',
    notches: ['-11,-134', '49,-82', '89,112', '-55,126'],
  },
  {
    id: 'back-skirt',
    x: 237,
    y: 277,
    angle: 3,
    scale: 0.76,
    path: 'M-129 40 Q-121 6 -128 -39 Q-90 -55 -54 -49 L120 -69 Q138 -10 122 66Z',
    notches: ['-125,7', '-54,-49', '-49,-49', '109,-68', '111,65'],
  },
  {
    id: 'neck-facing',
    x: 91,
    y: 275,
    angle: 8,
    path: 'M-17 -43 L14 -48 Q10 6 34 15 L27 43 Q-21 34 -17 -43Z',
    notches: ['14,-48', '27,43'],
  },
];

export const studies = [
  { name: 'Shirt', pieces: shirt },
  { name: 'Trousers', pieces: trousers },
  { name: 'Hoodie', pieces: hoodie },
  { name: 'Dress', pieces: dress },
].map(({ name, pieces }) => ({
  name,
  pieces: pieces.map((piece, index) => ({
    scale: 1,
    ...piece,
    number: String(index + 1).padStart(2, '0'),
  })),
}));

export type Study = (typeof studies)[number];

// SH–01 uses a short sleeve and a separate back yoke.
const [front, back, , collar] = studies[0].pieces;
export const shortShirt: Study = {
  name: 'Short-sleeve shirt',
  pieces: [
    front,
    back,
    {
      id: 'sleeve',
      number: '03',
      x: 441,
      y: 184,
      angle: 16,
      scale: 0.255,
      path: 'M-240 -36 C-146 -101 -111 -166 2 -166 C84 -166 127 -78 240 -36 L207 167 H-205Z',
      notches: ['-125,-124', '2,-165', '108,-119', '-207,150', '209,150'],
    },
    collar,
    {
      id: 'yoke',
      number: '05',
      x: 102,
      y: 299,
      angle: 12,
      scale: 0.204,
      path: 'M-248 -35 L-90 -84 Q0 -42 90 -84 L248 -35 Q238 22 260 78 H-260 Q-238 22 -248 -35Z',
      notches: ['-146,-66', '146,-66', '0,78'],
    },
  ],
};
