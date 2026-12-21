import { fabrics, pieces, type Expression } from './patterns';

export const expressions: Expression[] = [
  { eyes: 'oval', brows: 'none', mouth: 'tiny' },
  { eyes: 'squint', brows: 'focused', mouth: 'smirk' },
  { eyes: 'round', brows: 'arches', mouth: 'scoop' },
  { eyes: 'uneven', brows: 'skeptical', mouth: 'line' },
  { eyes: 'wide', brows: 'raised', mouth: 'surprise' },
  { eyes: 'wink', brows: 'one', mouth: 'side' },
  { eyes: 'doe', brows: 'worried', mouth: 'wavy' },
  { eyes: 'cat', brows: 'angry', mouth: 'cat' },
  { eyes: 'squint', brows: 'swoop', mouth: 'crescent' },
  { eyes: 'round', brows: 'flat', mouth: 'tooth' },
  { eyes: 'oval', brows: 'short', mouth: 'dimples' },
  { eyes: 'wink', brows: 'crooked', mouth: 'grin' },
  { eyes: 'cat', brows: 'wave', mouth: 'zigzag' },
  { eyes: 'uneven', brows: 'peak', mouth: 'whistle' },
  { eyes: 'wide', brows: 'chevron', mouth: 'laugh' },
  { eyes: 'doe', brows: 'sleepy', mouth: 'cheeky' },
];

export const monsterCount = pieces.length * expressions.length * fabrics.length;

export function monster(id: number) {
  const shape = Math.floor(id / fabrics.length);
  return {
    piece: pieces[Math.floor(shape / expressions.length)],
    color: fabrics[id % fabrics.length],
    ...expressions[shape % expressions.length],
    phase: (id * 1703) % 4813,
  };
}

function shuffledIndices(length: number) {
  const bag = Array.from({ length }, (_, i) => i);
  for (let i = length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag;
}

// Deal distinct cuts and expressions, with every fabric represented. Prefer unseen
// combinations even when the last few possible pairings have already been dealt.
export function dealMonsters(seen: number[] = []) {
  const used = new Set(seen);
  const cuts = shuffledIndices(pieces.length);
  const faces = shuffledIndices(expressions.length);
  const colors = shuffledIndices(fabrics.length);
  return cuts.slice(0, 7).map((cut, i) => {
    const color = colors[i % colors.length];
    const id = (face: number) => (cut * expressions.length + face) * fabrics.length + color;
    const index = faces.findIndex((face) => !used.has(id(face)));
    return id(faces.splice(Math.max(0, index), 1)[0]);
  });
}
