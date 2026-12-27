import { fabrics, pieces, type Expression } from 'components/people/patterns';

export const stampSize = 52;
export const stampDefaults = () => ({ width: stampSize, height: stampSize });

// Keys are saved independently of the order of the picker or avatar library.
// The emoji doubles as a fallback for older clients and plain-text paste.
function reaction(
  id: string,
  emoji: string,
  cut: string,
  fabric: number,
  scale: number,
  expression?: Expression,
) {
  const piece = pieces.find((p) => p.key === cut)!;
  return { id, emoji, piece, color: fabrics[fabric], scale, expression };
}

export const faces = [
  reaction('laugh', '😂', 'sleeve', 2, 1.36),
  reaction('love', '😍', 'pocket', 4, 1.38),
  reaction('wink', '😉', 'back', 0, 1.42, { eyes: 'wink', brows: 'one', mouth: 'cheeky' }),
  reaction('surprise', '😮', 'skirt', 1, 1.34, {
    eyes: 'wide',
    brows: 'raised',
    mouth: 'surprise',
  }),
  reaction('skeptical', '🤨', 'cuff', 2, 1.12, {
    eyes: 'uneven',
    brows: 'skeptical',
    mouth: 'line',
  }),
  reaction('sleepy', '😴', 'cap', 0, 1.34),
  reaction('sad', '😢', 'hood', 0, 1.23, { eyes: 'doe', brows: 'worried', mouth: 'frown' }),
  reaction('angry', '😡', 'front', 4, 1.18, { eyes: 'squint', brows: 'angry', mouth: 'zigzag' }),
  reaction('dizzy', '😵', 'flounce', 1, 1.24),
];

export const signs = [
  { id: 'thumbs-up', emoji: '👍', label: 'Thumbs up' },
  { id: 'thumbs-down', emoji: '👎', label: 'Thumbs down' },
  { id: 'plus-one', emoji: '+1', label: 'Plus one' },
  { id: 'heart', emoji: '❤️', label: 'Heart' },
  { id: 'broken-heart', emoji: '💔', label: 'Broken heart' },
  { id: 'question', emoji: '❓', label: 'Question' },
  { id: 'dot', emoji: '•', label: 'Dot' },
  { id: 'profile', emoji: '@', label: 'Profile' },
] as const;

export type FaceStamp = (typeof faces)[number];
export type SignStamp = (typeof signs)[number];
export type MonsterStamp = FaceStamp | SignStamp;
const monsters: MonsterStamp[] = [...faces, ...signs];
export const monsterStamp = (id?: string) => monsters.find((stamp) => stamp.id === id);

export function stampContent(choice: string) {
  if (choice.startsWith('profile:@')) {
    return { monsterStamp: 'profile', text: choice.slice('profile:'.length) };
  }
  const monster = monsterStamp(choice);
  return monster ? { monsterStamp: monster.id, text: monster.emoji } : { text: choice };
}
