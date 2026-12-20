// Each piece is drawn on the same 100-unit square. Set the face in the widest
// usable area, so neither the eyes nor the brows fall into a neckline or dart.
export const pieces = [
  {
    key: 'front',
    cut: 'M20 92L16 38Q30 36 25 9L40 5Q42 23 62 25L75 24L81 92Z',
    x: 49,
    y: 55,
    tilt: -10,
    scale: 1,
  },
  {
    key: 'back',
    cut: 'M8 37Q21 36 17 12L36 7Q50 20 64 7L83 12Q79 36 92 37L87 91H13Z',
    x: 50,
    y: 48,
    tilt: 4,
    scale: 1.16,
  },
  {
    key: 'sleeve',
    cut: 'M7 30C23 29 24 5 49 5S76 25 93 30L76 91H24Z',
    x: 50,
    y: 48,
    tilt: 12,
    scale: 1.1,
  },
  {
    key: 'collar',
    cut: 'M3 47Q47 -6 97 41L85 80Q51 49 16 84Z',
    x: 49,
    y: 41,
    tilt: -7,
    scale: 0.9,
  },
  {
    key: 'pocket',
    cut: 'M11 12H89L85 77L50 94L15 77Z',
    x: 50,
    y: 49,
    tilt: -5,
    scale: 1.13,
  },
  {
    key: 'hood',
    cut: 'M9 75L15 36Q21 4 54 6C82 8 95 33 90 60L77 61Q60 64 78 88L35 94Z',
    x: 49,
    y: 41,
    tilt: 7,
    scale: 1.1,
  },
  {
    key: 'skirt',
    cut: 'M25 7Q50 16 75 7L95 81Q50 102 5 81Z',
    x: 50,
    y: 49,
    tilt: -6,
    scale: 1.05,
  },
  {
    key: 'raglan',
    cut: 'M5 45L33 6Q50 11 67 6L95 45Q83 51 77 91H23Q17 51 5 45Z',
    x: 50,
    y: 50,
    tilt: 9,
    scale: 1.07,
  },
  {
    key: 'bib',
    cut: 'M9 91L14 56Q30 49 26 9H74Q70 49 86 56L91 91Z',
    x: 50,
    y: 55,
    tilt: -6,
    scale: 1,
  },
  {
    key: 'cuff',
    cut: 'M5 22H81Q95 22 95 36V65Q95 79 81 79H5Z',
    x: 51,
    y: 51,
    tilt: 10,
    scale: 1,
  },
  {
    key: 'leg',
    cut: 'M13 8Q34 10 60 4L65 23Q68 35 87 36L73 56L69 94H28L20 54Z',
    x: 46,
    y: 43,
    tilt: -8,
    scale: 0.92,
  },
  {
    key: 'lapel',
    cut: 'M6 17L80 8L67 29L94 26L45 95Z',
    x: 47,
    y: 39,
    tilt: 9,
    scale: 0.86,
  },
  {
    key: 'yoke',
    cut: 'M5 32L34 16Q50 32 66 16L95 32L88 65Q65 62 50 86Q35 62 12 65Z',
    x: 50,
    y: 46,
    tilt: -4,
    scale: 1.04,
  },
  {
    key: 'bag',
    cut: 'M15 7H56C53 24 68 39 88 39V61Q87 93 51 93Q11 93 12 63Z',
    x: 46,
    y: 56,
    tilt: 10,
    scale: 1.02,
  },
  {
    key: 'cap',
    cut: 'M5 75C20 66 12 14 49 4C81 12 76 56 95 75Q52 97 5 75Z',
    x: 50,
    y: 52,
    tilt: -10,
    scale: 1,
  },
  {
    key: 'flounce',
    cut: 'M4 54L39 10Q50 19 61 10L96 54C90 84 68 71 60 82Q50 95 39 82C32 72 9 84 4 54Z',
    x: 50,
    y: 52,
    tilt: 6,
    scale: 1.06,
  },
];

// Body fills from Dev Sethi's Character Facial Animation, in sRGB.
// The exported PNG uses the same opaque inks as the on-screen artwork.
export const patternInks = { ink: '#191917', paper: '#fffdf7' };
export const fabrics = ['#59d8d1', '#5f96d8', '#a4ed35', '#4934dc', '#e34e0e', '#6500d8'];

export const features = {
  eyes: ['oval', 'round', 'wide', 'squint', 'wink', 'uneven', 'doe', 'cat'],
  brows: [
    'none',
    'focused',
    'arches',
    'raised',
    'one',
    'worried',
    'angry',
    'skeptical',
    'flat',
    'swoop',
    'short',
    'chevron',
    'wave',
    'crooked',
    'peak',
    'sleepy',
  ],
  mouth: [
    'none',
    'smile',
    'grin',
    'cat',
    'smirk',
    'tiny',
    'tooth',
    'side',
    'laugh',
    'dimples',
    'scoop',
    'crescent',
    'whistle',
    'cheeky',
    'line',
    'pout',
    'frown',
    'wavy',
    'surprise',
    'zigzag',
  ],
} as const;
export type Expression = { [K in keyof typeof features]: (typeof features)[K][number] };

// A stable assignment without storage or a request to an avatar service.
export function patternFor(identity: string) {
  const key = identity.trim().replace(/^@/, '').normalize('NFC').toLowerCase();
  let hash = 2166136261;
  for (const char of key) hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619);
  // Mix the last few letters too, so numbered handles get different expressions.
  hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d);
  hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b);
  hash = (hash ^ (hash >>> 16)) >>> 0;
  return {
    piece: pieces[hash % pieces.length],
    color: fabrics[(hash >>> 8) % fabrics.length],
    eyes: features.eyes[(hash >>> 20) % features.eyes.length],
    brows: features.brows[(hash >>> 16) % features.brows.length],
    mouth: features.mouth[(hash >>> 23) % features.mouth.length],
    phase: hash % 4871,
  };
}
