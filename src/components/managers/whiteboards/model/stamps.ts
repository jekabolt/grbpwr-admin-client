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
  { id: 'star', emoji: '⭐', label: 'Star' },
  { id: 'seen', emoji: '👀', label: 'Seen' },
  { id: 'fire', emoji: '🔥', label: 'Fire' },
  { id: 'ok', emoji: '👌', label: 'OK' },
  { id: 'please', emoji: '🙏', label: 'Please' },
] as const;

export type FaceStamp = (typeof faces)[number];
export type SignStamp = (typeof signs)[number];
export type MonsterStamp = FaceStamp | SignStamp;
const monsters: MonsterStamp[] = [...faces, ...signs];
export const monsterStamp = (id?: string) => monsters.find((stamp) => stamp.id === id);

// The menu can change without retiring drawings used by existing boards.
export const stickers = monsters.filter(
  (s) => !['sleepy', 'profile', 'heart', 'broken-heart'].includes(s.id),
);
export type StampLook = { color: string; cut?: string };
export type StampChoice = { id: string; look?: StampLook };
export type StampLooks = Partial<Record<string, StampLook>>;

export function stampContent(choice: string | StampChoice) {
  const { id, look } = typeof choice === 'string' ? { id: choice, look: undefined } : choice;
  if (id.startsWith('profile:@'))
    return { monsterStamp: 'profile', text: id.slice('profile:'.length) };
  const monster = monsterStamp(id);
  return monster
    ? { monsterStamp: monster.id, text: monster.emoji, ...(look && { stampLook: look }) }
    : { text: id };
}

// The wider cuts leave room for accessories and for the more expressive brows.
const broad = ['back', 'pocket', 'skirt', 'sleeve', 'bib'];
const cuts = [...broad, 'hood', 'cap', 'flounce', 'front'];
const palette = [fabrics[0], fabrics[1], fabrics[2], fabrics[4], '#ff35ac', '#ffb82a'];
const defaults: Record<string, string> = {
  'thumbs-up': 'back',
  'thumbs-down': 'back',
  question: 'skirt',
  seen: 'skirt',
  ok: 'pocket',
  please: 'back',
};
export const signColors: Record<string, string> = {
  fire: '#fa4312',
  'thumbs-up': fabrics[2],
  'thumbs-down': fabrics[4],
  'plus-one': fabrics[3],
  question: fabrics[2],
  seen: fabrics[0],
  please: fabrics[1],
  ok: fabrics[3],
};
function different(values: string[], current?: string) {
  const choices = values.filter((v) => v !== current);
  return choices[Math.floor(Math.random() * choices.length)];
}

export function shuffleStickers(previous: StampLooks): StampLooks {
  const result: StampLooks = {};
  for (const sticker of stickers) {
    const { id } = sticker;
    const old = previous[id];
    const base = 'piece' in sticker ? sticker.piece.key : defaults[id];
    const choices = ['laugh', 'wink', 'skeptical'].includes(id) ? cuts : broad;
    const cut = base && different(choices, old?.cut ?? base);
    const colors =
      id === 'fire'
        ? ['#d93915', '#ff6915', '#fb304f']
        : id === 'plus-one'
          ? [fabrics[3], fabrics[5], fabrics[4], '#2275bb']
          : palette;
    const original = 'piece' in sticker ? sticker.color : signColors[id];
    result[id] = { color: different(colors, old?.color ?? original), ...(cut && { cut }) };
  }
  return result;
}
