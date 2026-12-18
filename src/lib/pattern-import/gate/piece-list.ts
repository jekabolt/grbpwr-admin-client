import type { BoxMm, IRText, SeedId } from '../types';

type Text = Pick<IRText, 'text' | 'anchor' | 'fontSizeMm' | 'rotationDeg' | 'background'>;
const quantity = /\bcut\s+\d+\b/i;

/** A single illustrated list. PDF text order can separate the letters, names and quantities.
 * Require one column of consecutive labels, each beside a name and a cutting instruction.
 * All alignment distances are relative to the printed type size. */
export function readPieceList(
  pages: readonly (readonly Text[])[],
): Map<string, string> | undefined {
  const lists = pages.filter((page) => page.some((t) => /^pattern\s+pieces$/i.test(t.text.trim())));
  if (lists.length !== 1) return;
  const items = lists[0].filter((t) => !t.background && t.rotationDeg === 0 && t.fontSizeMm > 0);
  const labels = items.filter((t) => /^[A-Z]$/.test(t.text.trim()));
  // Reject dense diagrams before searching for column alignments.
  if (labels.length > 2 * 26) return;
  const matches: Map<string, string>[] = [];
  for (const a of labels.filter((t) => t.text.trim() === 'A')) {
    const column = labels
      .filter((t) => Math.abs(t.anchor.x - a.anchor.x) < a.fontSizeMm && t.anchor.y <= a.anchor.y)
      .sort((l, r) => r.anchor.y - l.anchor.y);
    if (column.length < 2 || column.some((t, i) => t.text.trim() !== String.fromCharCode(65 + i)))
      continue;
    const entries = new Map<string, string>();
    const matched = new Set<Text>();
    const complete = column.every((label) => {
      const row = items.filter(
        (t) =>
          t.anchor.x > label.anchor.x && Math.abs(t.anchor.y - label.anchor.y) <= label.fontSizeMm,
      );
      const cuts = row.filter((t) => quantity.test(t.text));
      if (!cuts.length || cuts.some((c) => matched.has(c))) return false;
      for (const c of cuts) matched.add(c);
      const cut = cuts.sort((l, r) => r.anchor.y - l.anchor.y)[0];
      const names = row.filter(
        (t) =>
          t.anchor.y > cut.anchor.y &&
          Math.abs(t.anchor.x - cut.anchor.x) < cut.fontSizeMm &&
          /[a-z]{2}/i.test(t.text) &&
          !quantity.test(t.text),
      );
      if (names.length !== 1) return false;
      entries.set(label.text.trim(), normalize(names[0].text));
      return true;
    });
    if (complete) matches.push(entries);
  }
  return matches.length === 1 ? matches[0] : undefined;
}

/** A lower bound only. Equal counts cannot prove the identity of each piece. */
export function pieceShortfall(
  expected: number | undefined,
  scopes: readonly (readonly SeedId[])[],
) {
  if (expected === undefined) return;
  const exported = new Set(scopes.flat()).size;
  return exported < expected ? { expected, exported } : undefined;
}

function normalize(name: string) {
  return name
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .replace(/\s*\/\s*/g, '/');
}

type PrintedText = Text & Pick<IRText, 'src'>;
type HeldLabel = { reason: string; box: BoxMm; seed?: { id: number; text?: PrintedText } };

/** Graded strips can form a grid. Require a separate cutting instruction inside
 * the same region on the same page before retrying a table rejection. */
function hasCutInstruction({ box, seed }: HeldLabel, texts: readonly PrintedText[]) {
  const label = seed?.text;
  if (!label) return false;
  let count = 0;
  for (const t of texts) {
    if (
      t.background ||
      t.src.file !== label.src.file ||
      t.src.page !== label.src.page ||
      // Match the text direction tolerance used for nearby variant labels.
      Math.abs(((t.rotationDeg - label.rotationDeg + 540) % 360) - 180) >= 2 ||
      t.anchor.x < box.minX ||
      t.anchor.x > box.maxX ||
      t.anchor.y < box.minY ||
      t.anchor.y > box.maxY
    )
      continue;
    if (/^cut\s+[1-9]\d*\b/i.test(t.text.trim()) && ++count > 1) return false;
  }
  return count === 1;
}

/** Only re-seed the printed label. A sheet-sized region itself is never used as a cut. */
export function listedSheetLabels(
  list: ReadonlyMap<string, string> | undefined,
  labels: readonly { id: number; text?: { text: string } }[],
  asides: readonly HeldLabel[],
  texts: readonly PrintedText[],
) {
  const found = new Set<number>();
  if (!list || !asides.length) return found;
  const unique = uniqueListedLabels(list, labels);
  for (const a of asides) {
    if (!a.seed || !unique.has(a.seed.id)) continue;
    if (a.reason === 'sheet' || (a.reason === 'table' && hasCutInstruction(a, texts)))
      found.add(a.seed.id);
  }
  return found;
}

export function uniqueListedLabels(
  list: ReadonlyMap<string, string>,
  labels: readonly { id: number; text?: { text: string } }[],
) {
  const byLetter = new Map<string, number[]>();
  for (const t of labels) {
    const m = t.text?.text.trim().match(/^([A-Z])\s*[-–—:]\s+(.+)$/);
    if (!m || !list.has(m[1])) continue;
    const ids = byLetter.get(m[1]) ?? [];
    ids.push(list.get(m[1]) === normalize(m[2]) ? t.id : -1);
    byLetter.set(m[1], ids);
  }
  return new Set(
    [...byLetter.values()].flatMap((ids) => (ids.length === 1 && ids[0] >= 0 ? ids : [])),
  );
}
