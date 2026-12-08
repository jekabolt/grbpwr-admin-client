// 6f, 8 Dec: the operator reads a piece and its size, never a written block name (SK_F_6-8) nor
// the fabric scope's key (main). The closed diagnostics table keeps the raw names.

/** «SK_F_6-8» → «Skirt front size 6-8», each piece once, in the order given. */
export function blocksInWords(
  blocks: readonly string[],
  wordOf: (block: string) => string,
): string {
  return [...new Set(blocks.map(wordOf))].join(', ');
}

/**
 * A check's note with the block names in it said in words, and a leading «main » (the scope key)
 * dropped. Longer names first: «SK_F_6-8» is not eaten by «SK_F_6».
 */
export function noteInWords(
  note: string,
  blocks: readonly string[],
  wordOf: (block: string) => string,
  scopeKey?: string,
): string {
  let out = note;
  for (const b of [...blocks].sort((x, y) => y.length - x.length))
    out = out.split(b).join(wordOf(b));
  if (scopeKey) out = out.replace(new RegExp(`(^|[;,]\\s*)${scopeKey}\\s+`, 'g'), '$1');
  return out;
}
