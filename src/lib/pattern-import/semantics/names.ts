// Piece identity = CODE(_MOD)* (manifest/identity.ts is THE grammar; G11 runs the same function).
//
// Where a name comes from, strongest first:
//   1. `pieceOverrides[seed]` — the operator's or the AI's answer (code, mods, displayName,
//      nameOrigin incl. 'ai-auto', aiConfidence) — taken as given, only CHECKED;
//   2. the DXF block identity (F8 `dxf.identity`: block name minus size / AAMA PIECE NAME) — the
//      source spelling stays the display name; its internal identity is upper-cased, the author's
//      `UNI` token read as "ungraded" and removed, modifiers put in grammar order (R/L → F/B → n
//      → #), a trailing size token of the run removed;
//   3. printed text inside the piece (`dictionary/ readPieceText`: EN/DE/RU/FR/NL/PL/ES/DA) → code
//      + F/B; a lining label makes the code `LIN_<code>` (K1: lining names differ from the shell's);
//   4. the DXF block name nothing above reads (`#1`, `ФП`, `(1)`, `+`) as a canonical identity
//      (`canonicalDxfName`): a name never stops an upload. Distinct block names one identity would
//      merge are told apart by `separateMergedNames`.
// Size tokens are NEVER part of an identity: the card reads the last token as the size (FP_L vs L)
// unless it is the declared hand of a pair.

import { codeName, isKnownCode, readPieceText } from '../dictionary';
import {
  codeWordsOf,
  identityGrammarProblem,
  identityProblem,
  modStage,
} from '../manifest/identity';
import type { PairHand, PieceSpec } from '../types';

export type NameReading = {
  code: string;
  /** Modifiers WITHOUT the hand (the hand is `hand`). */
  mods: string[];
  /** L/R written in the name (`FP_L`): a drawn hand. */
  hand: PairHand | null;
  displayName: string;
  nameOrigin: PieceSpec['nameOrigin'];
  aiConfidence?: number;
  /** The source declared the piece ungraded (`PCK_L_UNI`). */
  uni: boolean;
  notes: string[];
  /**
   * D3: the code was read from sheet text that is NOT the piece's title label (a construction note:
   * «Tascheneingriff», «Besatz Umbruch», «rückwärtige Mitte») — a suggestion the operator confirms.
   * The quoted text; absent = the name is proven (title label, DXF block, operator, AI path).
   */
  fromNote?: string;
};

/**
 * Construction notes — text that NAMES a piece word but says where something goes on THIS piece:
 * an opening, a fold-over line, a centre line, a notch, a placement. A pocket opening printed on
 * the front is not the name of the front. "On fold" itself is a cut instruction a title may carry
 * («Спинка со сгибом»), so it makes no note. Matched anywhere in a word (Tascheneingriff).
 */
const NOTE =
  /eingriff|umbruch|knips|linie|markier|ansatz|ansetz|mitte\b|kante\b|naht|stepp|knopf|abnäher|abnaher|fadenlauf|zeichen|schlitz|öffnung|offnung|opening|\bnotch|\bline\b|\blines\b|\bmark|placement|\bplace\b|position|attach|stitch|\bcent(?:re|er)[\s-]+(?:back|front)\b|\bedge\b|\blevel\b|buttonhole|\bdart|\bpleat|\bgather|\bmatch|ouverture|repère|repere|\bligne|milieu|вход|лини|середин|надсеч|метк|отметк|уровен|петл|вытачк|складк|нитк|(?<!\p{L})край|(?<!\p{L})шов|строчк|разрез|притачив|настрач|wejści|\blinia|środek|srodek|abertura|línea|linea\b|centro\s+(?:espalda|delantero)/iu;

/** A title is short: a name, maybe a number and a quantity, not a sentence. */
const TITLE_MAX_WORDS = 6;

type LabelText = { text: string; fontSizeMm: number; bbox: BoxLike };

/** A word-carrying text: two letters at least (a lone «X» of "2 X" is a quantity mark). */
const lettered = (t: { text: string }) => (t.text.match(/\p{L}/gu)?.length ?? 0) >= 2;

/**
 * The lines one note is printed in: texts of the same size stacked within 1.6 line heights and
 * overlapping in x, joined transitively. «ЗАДНЯЯ» over «СЕРЕДИНА СГИБ» is ONE note (centre back
 * fold), not a title «back».
 */
export function textBlockOf<T extends LabelText>(t: T, inside: readonly T[]): T[] {
  const near = (a: T, b: T) => {
    const f = Math.max(a.fontSizeMm, b.fontSizeMm);
    if (Math.abs(a.fontSizeMm - b.fontSizeMm) > 0.15 * f) return false;
    const gapY = Math.max(
      0,
      Math.max(a.bbox.minY, b.bbox.minY) - Math.min(a.bbox.maxY, b.bbox.maxY),
    );
    const gapX = Math.max(
      0,
      Math.max(a.bbox.minX, b.bbox.minX) - Math.min(a.bbox.maxX, b.bbox.maxX),
    );
    return gapY <= 1.6 * f && gapX <= f;
  };
  const block = [t];
  for (let i = 0; i < block.length; i++)
    for (const x of inside) if (!block.includes(x) && near(block[i], x)) block.push(x);
  return block;
}

/** A facing word and a fold word on one label: the facing's fold-over line, not a facing piece. */
const FACING_FOLD =
  /(?:facing|besatz|beleg|parement|обтачк|подборт)[\s\S]*(?:fold|umbruch|bruch|сгиб|pliure|vouw|ombuk)/iu;

/**
 * Is `t` the piece's TITLE label (D3)? The most prominent text naming a piece, and no
 * construction note:
 *   · it names a piece (dictionary) and no line printed with it carries a note word;
 *   · it is short (≤ 6 words a line; a multilingual title stacks several short lines);
 *   · no other plain text of comparable size inside names ANOTHER piece (a front printed with
 *     «Besatz» and «Taschenbeutel» has no title among them);
 *   · among the texts that name a piece it is the largest (font within 85 %) or the most central.
 *     Text naming no piece (the pattern's own name, page numbers) does not compete.
 */
export function isTitleLabel<T extends LabelText>(
  t: T,
  inside: readonly T[],
  piece: BoxLike,
): boolean {
  const code = readPieceText(t.text).code;
  if (!code) return false;
  const noteFree = (x: T) => {
    const all = [...new Set(textBlockOf(x, inside).map((y) => y.text))].join(' ');
    return !NOTE.test(all) && !FACING_FOLD.test(all);
  };
  if (!noteFree(t)) return false;
  const words = t.text.split(/\s+/).filter((w) => /\p{L}/u.test(w));
  if (words.length > TITLE_MAX_WORDS) return false;
  const rivals = inside.filter(
    (x) =>
      x !== t && x.text !== t.text && lettered(x) && !!readPieceText(x.text).code && noteFree(x),
  );
  if (
    rivals.some((x) => readPieceText(x.text).code !== code && x.fontSizeMm >= 0.85 * t.fontSizeMm)
  )
    return false;
  if (!rivals.length) return true;
  const maxFont = Math.max(...rivals.map((x) => x.fontSizeMm));
  if (t.fontSizeMm >= 0.85 * maxFont) return true;
  const cx = (piece.minX + piece.maxX) / 2;
  const cy = (piece.minY + piece.maxY) / 2;
  const mid = (x: { bbox: BoxLike }) =>
    Math.hypot((x.bbox.minX + x.bbox.maxX) / 2 - cx, (x.bbox.minY + x.bbox.maxY) / 2 - cy);
  return rivals.every((x) => mid(t) <= mid(x));
}

type BoxLike = { minX: number; minY: number; maxX: number; maxY: number };

/** Split an identity-like string into code words + modifiers in grammar order. */
export function parseIdentity(
  raw: string,
  isSizeToken: (t: string) => boolean,
): { code: string; mods: string[]; hand: PairHand | null; uni: boolean; notes: string[] } | null {
  const notes: string[] = [];
  const toks = raw
    .trim()
    .toUpperCase()
    .replace(/[\s\-.]+/g, '_')
    .replace(/[<>()[\]]/g, '')
    .split('_')
    .filter(Boolean);
  let uni = false;
  const kept: string[] = [];
  for (const t of toks) {
    if (t === 'UNI') {
      uni = true;
      continue;
    }
    kept.push(t);
  }
  if (uni) notes.push('UNI in the name: ungraded');
  // a trailing size token (FP_M from a single-size export) is the size, not the identity
  while (
    kept.length > 1 &&
    isSizeToken(kept[kept.length - 1]) &&
    modStage(kept[kept.length - 1]) !== 0
  ) {
    notes.push(`size token ${kept[kept.length - 1]} removed from the name`);
    kept.pop();
  }
  if (!kept.length || modStage(kept[0]) >= 0) return null;
  // Vendor codes commonly put their hand before a final code word (P_L_MAIN, PCK_R_BTTM). Keep
  // every non-modifier as the code and canonicalise the modifiers after it, as the identity grammar
  // promises, instead of treating the later code word as an invalid modifier.
  const code = kept.filter((token) => modStage(token) < 0);
  const mods = kept.filter((token) => modStage(token) >= 0);
  const ordered = [...mods].sort((a, b) => modStage(a) - modStage(b));
  const canonical = [...code, ...ordered];
  if (canonical.join('_') !== kept.join('_'))
    notes.push(`code/modifiers reordered ${kept.join('_')} → ${canonical.join('_')}`);
  if (ordered.join('_') !== mods.join('_'))
    notes.push(`modifiers reordered ${mods.join('_')} → ${ordered.join('_')}`);
  const hands = ordered.filter((m) => m === 'L' || m === 'R');
  const hand = hands.length === 1 ? (hands[0] as PairHand) : null;
  return {
    code: code.join('_'),
    mods: ordered.filter((m) => !(hand && m === hand)),
    hand,
    uni,
    notes,
  };
}

/** A readable name for the names table when nobody gave one. */
export function defaultDisplayName(
  code: string,
  mods: readonly string[],
  hand: PairHand | null,
): string {
  const words = codeWordsOf([code, ...mods].join('_')).map((w) => codeName(w) || w.toLowerCase());
  const side = mods.includes('F') ? 'front ' : mods.includes('B') ? 'back ' : '';
  const num = mods.find((m) => /^\d+$/.test(m));
  const h = hand === 'L' ? ' left' : hand === 'R' ? ' right' : '';
  return `${side}${words.join(' ')}${num ? ` ${num}` : ''}${h}`.trim();
}

type ParsedName = NonNullable<ReturnType<typeof parseIdentity>>;

/** A DXF block identity read by the grammar: parsed, words → dictionary code, G11 structure. */
function readDxfName(dxfIdentity: string, isSizeToken: (t: string) => boolean): ParsedName | null {
  const p = parseIdentity(dxfIdentity, isSizeToken);
  // A block named in words (`pocket_l_1`, `FRONT`) gets the dictionary code for the words.
  if (p && !p.code.split('_').every(isKnownCode)) {
    const r = readPieceText(p.code.replace(/_/g, ' '));
    if (r.code) {
      p.notes.push(`"${p.code}" read as ${r.code}`);
      p.code = r.code;
      if (r.side && r.code !== 'FP' && r.code !== 'BP' && !p.mods.includes(r.side))
        p.mods = [...p.mods, r.side].sort((a, b) => modStage(a) - modStage(b));
    }
  }
  return p && !identityGrammarProblem([p.code, ...p.mods].join('_')) ? p : null;
}

// ── canonical identity: a block name the grammar refuses still names its piece ────────────────
// The owner's rule: an upload is never refused for the characters of a name. A name the grammar
// cannot read (`PCK_R_#1`, `ФП`, `(1)`, `FP+LIN`, `前片`) gets a canonical identity of A–Z 0–9 _
// only — the alphabet of every stable id downstream — and keeps its own spelling as the display
// name. The identity is the grammar's own reading of the canonical spelling, so a re-read of the
// written file (`Piece Name: <identity>`) names the piece the same again.

/** Cyrillic → Latin, letter by letter (upper case; NFKD has already split Й/Ё into И/Е + mark). */
const CYRILLIC_LATIN: Record<string, string> = {
  А: 'A',
  Б: 'B',
  В: 'V',
  Г: 'G',
  Ґ: 'G',
  Д: 'D',
  Е: 'E',
  Є: 'YE',
  Ж: 'ZH',
  З: 'Z',
  И: 'I',
  І: 'I',
  Ї: 'YI',
  Й: 'Y',
  К: 'K',
  Л: 'L',
  М: 'M',
  Н: 'N',
  О: 'O',
  П: 'P',
  Р: 'R',
  С: 'S',
  Т: 'T',
  У: 'U',
  Ф: 'F',
  Х: 'KH',
  Ц: 'TS',
  Ч: 'CH',
  Ш: 'SH',
  Щ: 'SHCH',
  Ъ: '',
  Ы: 'Y',
  Ь: '',
  Э: 'E',
  Ю: 'YU',
  Я: 'YA',
};

/** The code of a piece whose name has no word in Latin or Cyrillic letters (`(1)`, `前片`). */
export const CANONICAL_FALLBACK_CODE = 'PIECE';
/** The longest code a canonical identity gets (characters). */
export const CANONICAL_CODE_MAX = 32;

/** A name as grammar tokens: diacritics off, Cyrillic spelled in Latin, anything else a break. */
export function canonicalNameTokens(raw: string): string[] {
  return raw
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toUpperCase()
    .replace(/[\u0400-\u04FF]/g, (c) => CYRILLIC_LATIN[c] ?? ' ')
    .split(/[^A-Z0-9]+/)
    .flatMap((t) => t.match(/\d+|[A-Z][A-Z0-9]*/g) ?? []);
}

/** The identity string of a reading: code, hand, the other mods in grammar order. */
const identityOfReading = (r: Pick<ParsedName, 'code' | 'mods' | 'hand'>) =>
  [r.code, ...(r.hand ? [r.hand] : []), ...r.mods].join('_');

const sameReading = (a: ParsedName, b: ParsedName) =>
  a.code === b.code && a.hand === b.hand && a.mods.join('_') === b.mods.join('_');

/**
 * A DXF block name the grammar refuses, read as a canonical identity — null only for a blank name.
 * A name with no Latin or Cyrillic letter and no digit (`#`, `前片`) is a PIECE. The `#` main mark and a repeated modifier of one kind are dropped
 * (identitiesOf drops `#` everywhere); two names merged that way are told apart by
 * `separateMergedNames`.
 */
export function canonicalDxfName(
  raw: string,
  isSizeToken: (t: string) => boolean,
): ParsedName | null {
  const tokens = canonicalNameTokens(raw);
  const uni = tokens.includes('UNI');
  const kept = tokens.filter((t) => t !== 'UNI');
  while (
    kept.length > 1 &&
    isSizeToken(kept[kept.length - 1]) &&
    modStage(kept[kept.length - 1]) !== 0
  )
    kept.pop();
  if (!raw.trim()) return null;
  const words = kept.filter((t) => modStage(t) < 0);
  const stages = new Set<number>();
  const mods = kept
    .filter((t) => {
      const st = modStage(t);
      if (st < 0 || stages.has(st)) return false;
      stages.add(st);
      return true;
    })
    .sort((a, b) => modStage(a) - modStage(b));
  // a number that is a size of the run is the size, never the identity's last token
  while (mods.length && isSizeToken(mods[mods.length - 1]) && modStage(mods[mods.length - 1]) !== 0)
    mods.pop();
  // a long name gives a short code: stable ids downstream are bounded (the tag tells merges apart)
  while (words.length > 1 && words.join('_').length > CANONICAL_CODE_MAX) words.pop();
  if (words.length) words[0] = words[0].slice(0, CANONICAL_CODE_MAX);
  if (!words.length) words.push(CANONICAL_FALLBACK_CODE);
  else if (!mods.length && isSizeToken(words[words.length - 1]))
    words.push(CANONICAL_FALLBACK_CODE);
  const r = readDxfName([...words, ...mods].join('_'), isSizeToken);
  // the reading must be the grammar's fixed point: the written identity reads back as itself
  const again = r && readDxfName(identityOfReading(r), isSizeToken);
  if (!r || !again || !sameReading(r, again)) return null;
  return {
    ...r,
    uni: r.uni || uni,
    notes: [`canonical identity ${identityOfReading(r)} for the name «${raw.trim()}»`],
  };
}

/** A short decimal tag of a source name (FNV-1a, 4 digits): the same name, the same tag. */
export function nameTag(source: string, salt = 0): string {
  let h = (0x811c9dc5 ^ salt) >>> 0;
  for (const ch of source) h = Math.imul(h ^ ch.codePointAt(0)!, 0x01000193) >>> 0;
  return String(h % 10000).padStart(4, '0');
}

const fromDxfBlock = (n: Pick<NameReading, 'notes'>) =>
  n.notes.some((x) => x.startsWith('name from the DXF block'));

/** The family an identity counts in: code + mods without the hand and without the `#` mark. */
const familyOf = (n: Pick<NameReading, 'code' | 'mods'>) =>
  [n.code, ...n.mods.filter((m) => m !== '#')].join('_');

/**
 * A source name as spelled, its hand blanked: both hands of one name are one source (`ФП_L`,
 * `ФП_R`), while `(1)` and `1`, or `FP L` and `FP_L`, stay two.
 */
const sourceBaseOf = (raw: string) =>
  raw
    .normalize('NFKC')
    .toUpperCase()
    .trim()
    .replace(/(^|[^\p{L}\p{N}])[LR](?=$|[^\p{L}\p{N}])/gu, '$1\u00b7');

/**
 * How close a source is to the identity it is read as: 0 spelled exactly so (`FP_L` → FP,
 * `PCK_R_1` → PCK_1), 1 with other separators (`FP LIN` → FP_LIN), 2 otherwise.
 */
const spellingRank = (base: string, family: string) => {
  const words = (sep: RegExp) =>
    base
      .split(sep)
      .filter((t) => t && t !== '\u00b7')
      .join('_');
  if (words(/_/) === family) return 0;
  return words(/[^\p{L}\p{N}#]+/u) === family ? 1 : 2;
};

/**
 * Distinct DXF block names that one identity would merge (`FP_L` and `ФП_L`, `PCK_L_1` and
 * `PCK_L_#_1`) keep apart: the name spelled like the identity — else the first in code-point
 * order — keeps it, every other name gets the tag of its own spelling on the last code word
 * (`FP4821_L`). Deterministic: the same names give the same identities on every upload and on the
 * re-read of the written file (whose names no longer merge). Mutates the readings in place.
 */
export function separateMergedNames(
  items: readonly { name: NameReading; source: string | null }[],
  isSizeToken: (t: string) => boolean,
): void {
  const used = new Set(items.map((it) => familyOf(it.name)));
  const groups = new Map<string, Map<string, NameReading[]>>();
  for (const it of items) {
    if (!it.source?.trim() || !fromDxfBlock(it.name)) continue;
    const family = familyOf(it.name);
    const bySource = groups.get(family) ?? groups.set(family, new Map()).get(family)!;
    const base = sourceBaseOf(it.source);
    bySource.set(base, [...(bySource.get(base) ?? []), it.name]);
  }
  for (const [family, bySource] of groups) {
    if (bySource.size < 2) continue;
    const bases = [...bySource.keys()].sort(
      (a, b) => spellingRank(a, family) - spellingRank(b, family) || (a < b ? -1 : a > b ? 1 : 0),
    );
    const keep = bases[0];
    for (const base of bases) {
      if (base === keep) continue;
      const names = bySource.get(base)!;
      const first = names[0];
      const words = first.code.split('_');
      for (let salt = 0; salt < 8; salt++) {
        const code = [
          ...words.slice(0, -1),
          `${words[words.length - 1]}${nameTag(base, salt)}`,
        ].join('_');
        const tagged = { ...first, code };
        if (used.has(familyOf(tagged))) continue;
        const back = readDxfName(identityOfReading(tagged), isSizeToken);
        if (!back || !sameReading(back, tagged)) continue;
        used.add(familyOf(tagged));
        for (const n of names) {
          n.notes.push(`${n.code} is also the name of another block: written as ${code}`);
          n.code = code;
        }
        break;
      }
    }
  }
}

export function readName(opts: {
  override?: Partial<
    Pick<PieceSpec, 'code' | 'mods' | 'displayName' | 'nameOrigin' | 'aiConfidence' | 'pairHand'>
  >;
  dxfIdentity?: string | null;
  dxfDisplayName?: string;
  texts: string[];
  isSizeToken: (t: string) => boolean;
  /**
   * D3: which of `texts` are the piece's title label (`isTitleLabel`). Titles are read first; a
   * name read from any other text comes back with `fromNote`. Absent = every text counts as a title.
   */
  isTitle?: (text: string) => boolean;
  /**
   * A block name nothing else reads is still the piece's name, as a canonical identity
   * (`canonicalDxfName`). Off for the AI namer: such a block is the AI's to name first.
   */
  canonical?: boolean;
}): NameReading | null {
  const { override, dxfIdentity, isSizeToken, isTitle } = opts;
  if (override?.code) {
    const mods = override.mods ?? [];
    const hands = mods.filter((m) => m === 'L' || m === 'R');
    const hand = hands.length === 1 ? (hands[0] as PairHand) : null;
    return {
      code: override.code,
      mods: mods.filter((m) => !(hand && m === hand)),
      hand,
      displayName: override.displayName ?? defaultDisplayName(override.code, mods, hand),
      nameOrigin: override.nameOrigin ?? 'operator',
      ...(override.aiConfidence != null ? { aiConfidence: override.aiConfidence } : {}),
      uni: false,
      notes: [],
    };
  }
  const fromBlock = (p: ParsedName | null): NameReading | null =>
    p && dxfIdentity
      ? {
          ...p,
          displayName: override?.displayName ?? opts.dxfDisplayName ?? dxfIdentity.trim(),
          nameOrigin: 'text',
          notes: [`name from the DXF block ${dxfIdentity}`, ...p.notes],
        }
      : null;
  if (dxfIdentity) {
    const p = fromBlock(readDxfName(dxfIdentity, isSizeToken));
    if (p) return p;
  }
  // titles first (D3): a name read from a note only when no title names the piece
  const texts = isTitle
    ? [...opts.texts.filter((t) => isTitle(t)), ...opts.texts.filter((t) => !isTitle(t))]
    : opts.texts;
  for (const t of texts) {
    const r = readPieceText(t);
    if (!r.code) continue;
    const code = r.fabric === 'lining' && r.code !== 'LIN' ? `LIN_${r.code}` : r.code;
    const mods = r.side && r.code !== 'FP' && r.code !== 'BP' ? [r.side] : [];
    const note = !!isTitle && !isTitle(t);
    return {
      code,
      mods,
      hand: null,
      displayName: override?.displayName ?? t.trim().slice(0, 60),
      nameOrigin: 'text',
      uni: false,
      notes: [
        `name read from «${t.trim().slice(0, 40)}» (${r.matched})${note ? ' — a note on the piece, not its title: confirm' : ''}`,
      ],
      ...(note ? { fromNote: t.trim().slice(0, 80) } : {}),
    };
  }
  if (dxfIdentity && opts.canonical !== false)
    return fromBlock(canonicalDxfName(dxfIdentity, isSizeToken));
  return null;
}

/** G11 for one identity, with the dictionary only for AI names (F10: the operator's list is open). */
export function identityCheck(
  identity: string,
  origin: PieceSpec['nameOrigin'],
  pair: { hand: PairHand | null; of: string | null },
  isSizeToken: (t: string) => boolean,
): string | null {
  return identityProblem(identity, {
    isSizeToken,
    pair,
    isKnownCode: origin === 'ai' || origin === 'ai-auto' ? isKnownCode : undefined,
  });
}
