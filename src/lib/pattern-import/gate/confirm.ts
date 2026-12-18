// STAGE 5 (operator-closing plan): the soft checks — G3 coverage, G4 distance, G22 identity, the
// G5 one-shape hold and G28 internals left behind — fail as "to confirm", not as a dead end: the
// operator looks at one piece's places and confirms them once for that piece. The unconditional
// checks (G1, G2, sizes kept, a simple closed cut) and a geometric fact (no written line, a spike, a
// notch or grain off the cut, a fold cut, a self-crossing) are never confirmable. A confirmation rides in the manifest with the
// fingerprint of each block's written cut (for G6, the cut and the seam); a changed cut is asked
// again.
import type { CheckConfirmation, GateCheck, GateCheckId, GatePlace, PtMm } from '../types';

export const SOFT_CHECKS: readonly GateCheckId[] = [
  'G3-coverage',
  'G4-hausdorff',
  'G22-identity',
  'G5-features',
  'G28-internals-carried',
  // stage 2 item 4: only a seam written off its parallel (seamUnverified) — every other G6 failure
  // is a fact (`facts`), and a G6 confirmation is of the cut AND the seam (`writtenPairPrint`)
  'G6-offset',
];

/** The blocks of a failed check the operator may confirm; [] for a check that is not soft. */
export function confirmableBlocks(c: GateCheck): string[] {
  if (c.ok || c.severity !== 'block' || !SOFT_CHECKS.includes(c.id)) return [];
  // G5: only the one-shape hold; the per-block features (notch, drill, grain) are facts
  if (c.id === 'G5-features' && !c.shapeIssues) return [];
  const facts = new Set(c.facts ?? []);
  return c.blocks.filter((b) => b !== '*' && !facts.has(b));
}

/** The written cut's fingerprint: every vertex at 0.01 mm, FNV-1a over the text, hex. */
export function cutPrint(rings: readonly (readonly PtMm[])[]): string {
  let h = 0x811c9dc5;
  const s = rings
    .map((r) => r.map((p) => `${Math.round(p.x * 100)},${Math.round(p.y * 100)}`).join(';'))
    .join('|');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${h.toString(16).padStart(8, '0')}:${s.length}`;
}

/**
 * The checks with the manifest's confirmations laid on: a soft check whose every failing block is
 * confirmed on its present cut passes as a warning (`confirmed`); otherwise it keeps blocking and
 * lists what is left to confirm (`toConfirm`, with each block's cut print). `printOf` = the
 * fingerprint of a block's written cut (null = no cut: nothing to confirm on).
 */
export function applyConfirmations(
  checks: readonly GateCheck[],
  confirmations: readonly CheckConfirmation[] | undefined,
  printOf: (block: string, check: GateCheckId) => string | null,
): GateCheck[] {
  return checks.map((c) => {
    const soft = confirmableBlocks(c);
    if (!soft.length) return c;
    const done = new Set(
      (confirmations ?? []).flatMap((k) =>
        k.checks.includes(c.id)
          ? k.blocks.filter((b) => b.cut === printOf(b.block, c.id)).map((b) => b.block)
          : [],
      ),
    );
    const confirmed = soft.filter((b) => done.has(b));
    const left = soft
      .filter((b) => !done.has(b))
      .flatMap((block) => {
        const cut = printOf(block, c.id);
        return cut ? [{ block, cut }] : [];
      });
    if (confirmed.length === c.blocks.length)
      return {
        ...c,
        severity: 'warn' as const,
        confirmed,
        note: `${c.note}; confirmed by the operator on the piece (${confirmed.join(', ')})`,
      };
    return {
      ...c,
      ...(confirmed.length ? { confirmed } : {}),
      ...(left.length ? { toConfirm: left } : {}),
    };
  });
}

/** One piece's open confirmation on the check step: what its one button confirms. */
export type PieceToConfirm = {
  identity: string;
  checks: GateCheckId[];
  blocks: { block: string; cut: string }[];
  /** Every place to look at: a check's named place, or the block itself where it names none. */
  items: { check: GateCheckId; block: string; place: GatePlace | null }[];
};

/**
 * The pieces with something left to confirm, in first-named order: one row per piece across every
 * check of the report (`identityOf` = the piece a block is cut for). Only a check's `toConfirm`
 * counts: a fact or an unconditional check never lands here.
 */
export function piecesToConfirm(
  checks: readonly GateCheck[],
  identityOf: (block: string) => string,
): PieceToConfirm[] {
  const out = new Map<string, PieceToConfirm>();
  for (const c of checks)
    for (const b of c.toConfirm ?? []) {
      const id = identityOf(b.block);
      const row = out.get(id) ?? { identity: id, checks: [], blocks: [], items: [] };
      if (!row.checks.includes(c.id)) row.checks.push(c.id);
      // one entry per print: G6 confirms the cut and the seam, the others the cut alone
      if (!row.blocks.some((x) => x.block === b.block && x.cut === b.cut)) row.blocks.push(b);
      const places = (c.places ?? []).filter((p) => p.block === b.block);
      if (places.length)
        for (const place of places) row.items.push({ check: c.id, block: b.block, place });
      else row.items.push({ check: c.id, block: b.block, place: null });
      out.set(id, row);
    }
  // (iii) the stretches held to a line the operator declared shared: never asked on their own,
  // but a piece confirmed for something else confirms them too (they are in what the row shows)
  for (const c of checks)
    if (c.id === 'G4-shared')
      for (const place of c.places ?? []) {
        const row = out.get(identityOf(place.block));
        if (!row) continue;
        if (!row.checks.includes(c.id)) row.checks.push(c.id);
        row.items.push({ check: c.id, block: place.block, place });
      }
  return [...out.values()];
}

/**
 * The confirmation one piece's button records: every item the row showed, nothing more. `seen`
 * says which places the operator opened before confirming; without it every place is recorded as
 * not opened (seen: false).
 */
export function confirmationOf(
  p: PieceToConfirm,
  at: Date,
  seen: (place: GatePlace) => boolean = () => false,
): CheckConfirmation {
  return {
    identity: p.identity,
    checks: [...p.checks],
    blocks: p.blocks.map((b) => ({ ...b })),
    places: p.items.flatMap((x) => (x.place ? [{ ...x.place, seen: seen(x.place) }] : [])),
    blockItems: p.items.flatMap((x) => (x.place ? [] : [{ check: x.check, block: x.block }])),
    at: at.toISOString(),
  };
}

type RowItem = PieceToConfirm['items'][number];

/** How far off an item is, for ordering: a place's mm; nothing within reach = Infinity; a block
 * item (no place) = -1, after every place. */
const howFar = (x: RowItem) => (x.place ? x.place.mm ?? Infinity : -1);

/**
 * The row's items for the eye, the worst first: 36 mm among items of 1–3 mm leads the list. Only
 * the order on screen — the confirmation records the items as `piecesToConfirm` listed them.
 */
export function worstFirst(items: readonly RowItem[]): RowItem[] {
  // (iii) a G4-shared stretch's mm is the distance to the size's own print, not to the walls: its
  // rows come after the other checks' items, ordered worst first among themselves (b9, 6 Dec)
  const shared = (x: RowItem) => (x.check === 'G4-shared' ? 1 : 0);
  return items
    .map((x, i) => ({ x, i }))
    .sort((a, b) => shared(a.x) - shared(b.x) || howFar(b.x) - howFar(a.x) || a.i - b.i)
    .map((o) => o.x);
}

/** The row's largest distance: «worst 36.1 mm», «worst: nothing within reach»; '' without one.
 * G4-shared stretches are left out — `sharedLabel` names theirs. */
export function worstLabel(p: PieceToConfirm): string {
  const far = Math.max(-1, ...p.items.filter((x) => x.check !== 'G4-shared').map(howFar));
  if (far < 0) return '';
  return far === Infinity ? 'worst: nothing within reach' : `worst ${far} mm`;
}

/**
 * (iii) The worst of the piece's stretches on a declared shared line, for the row's header next to
 * G4's worst: «shared line: own print up to 1.1 mm», «shared line: no own print»; '' without any.
 * Only shown — the declared line explains, it never sets a threshold.
 */
export function sharedLabel(p: PieceToConfirm): string {
  const far = Math.max(-1, ...p.items.filter((x) => x.check === 'G4-shared').map(howFar));
  if (far < 0) return '';
  return far === Infinity ? 'shared line: no own print' : `shared line: own print up to ${far} mm`;
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * What a piece row lists, said the same way on the screen and in the journal: «5 places, 3 blocks»
 * — a place has a point, a block item is a check on the whole block. The confirmation is a
 * signature under exactly this.
 */
export function itemsLabel(n: { places: number; blocks: number }): string {
  return (
    [
      ...(n.places ? [count(n.places, 'place')] : []),
      ...(n.blocks ? [count(n.blocks, 'block')] : []),
    ].join(', ') || 'nothing'
  );
}

export const rowCounts = (p: PieceToConfirm) => ({
  places: p.items.filter((x) => x.place).length,
  blocks: p.items.filter((x) => !x.place).length,
});

export const confirmationCounts = (c: CheckConfirmation) => ({
  places: c.places.length,
  blocks: c.blockItems?.length ?? 0,
});
