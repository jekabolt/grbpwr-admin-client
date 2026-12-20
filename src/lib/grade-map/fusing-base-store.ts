// The current base contours of a card's pieces, as the last parse of its main pattern file saw them.
//
// Published by the patterns panel (it parses the card's DXFs for the nesting / fusing screens) and
// read by (1) the save, which sends the fusing markup key of a piece whose markup changed, and
// (2) any screen that wants the «markup is stale» flag. Data only — no UI here.
//
// Fusing re-check (owner 19.12) keeps three more things per card here, all in memory:
//   pending — keys a screen asked the next save to write with no markup change: the OLD geometry's
//             key a re-upload leaves on a fused piece (so the flag survives a reload once saved), or
//             the current key an «ok» writes. The form's own key is the stored one, read only.
//   was     — the old contours of the pieces flagged by a re-upload in this session (the dashed
//             «was» on the canvas; after a reload only the key remains, so no «was» is drawn).
//   rechecks — the pieces each re-upload flagged, by the new sheet url (the result under the row).

import { useMemo, useSyncExternalStore } from 'react';

import type { common_TechCardPiece } from 'api/proto-http/admin';

import {
  fusingBaseFromWire,
  fusingBaseKeyOf,
  fusingMarkupStale,
  sameFusingBase,
  type FusingBaseKey,
  type FusingGradeSize,
  type FusingBaseResolve,
  type FusingMarkupPiece,
  type FusingMarkupStale,
} from './fusing-base';
import type { SigPt } from './signature';

/** One piece's current base: the size, its cut contour (mm) and the key it makes. */
export type CurrentFusingBase = { baseSizeId: number; contour: SigPt[]; key: FusingBaseKey };

/** Piece line key (lower-cased) → its current base. */
export type CurrentFusingBases = ReadonlyMap<string, CurrentFusingBase>;

/** Old contours of a flagged piece: bare size token → contour in the parse's cm. */
export type FusingRecheckWas = ReadonlyMap<string, readonly SigPt[]>;

type CardFusingState = {
  bases: CurrentFusingBases;
  pending: ReadonlyMap<string, FusingBaseKey>;
  was: ReadonlyMap<string, FusingRecheckWas>;
  rechecks: ReadonlyMap<string, readonly string[]>;
};

const EMPTY_BASES: CurrentFusingBases = new Map();
const EMPTY: CardFusingState = {
  bases: EMPTY_BASES,
  pending: new Map(),
  was: new Map(),
  rechecks: new Map(),
};
const byCard = new Map<number, CardFusingState>();
const listeners = new Set<() => void>();

const cardKey = (techCardId: number | null | undefined) => techCardId || 0;
const pieceKey = (lineKey: string) => lineKey.trim().toLowerCase();

const stateOf = (techCardId: number | null | undefined) => byCard.get(cardKey(techCardId)) ?? EMPTY;
function update(techCardId: number | null | undefined, next: Partial<CardFusingState>): void {
  const id = cardKey(techCardId);
  byCard.set(id, { ...stateOf(id), ...next });
  for (const l of [...listeners]) l();
}

/** Build the map from (line key, base size, contour[, grade]) rows; rows with no usable key are left out. */
export function currentFusingBases(
  rows: Iterable<{
    pieceLineKey: string;
    baseSizeId: number;
    contour: SigPt[];
    grade?: { sizes: FusingGradeSize[]; baseSizeKey: string };
  }>,
): CurrentFusingBases {
  const out = new Map<string, CurrentFusingBase>();
  for (const row of rows) {
    const k = pieceKey(row.pieceLineKey);
    if (!k || out.has(k)) continue;
    const key = fusingBaseKeyOf(row.baseSizeId, row.contour, row.grade);
    if (key) out.set(k, { baseSizeId: row.baseSizeId, contour: row.contour, key });
  }
  return out;
}

function sameBases(a: CurrentFusingBases, b: CurrentFusingBases): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) {
    const w = b.get(k);
    if (!w || w.key.baseSizeId !== v.key.baseSizeId) return false;
    if (w.key.contourSignature !== v.key.contourSignature) return false;
  }
  return true;
}

/** Publish a card's current bases (a re-publish of the same keys notifies nobody). */
export function publishFusingBases(
  techCardId: number | null | undefined,
  bases: CurrentFusingBases,
): void {
  if (sameBases(stateOf(techCardId).bases, bases)) return;
  update(techCardId, { bases });
}

/** A card's current bases (empty until a parse published them). */
export function getFusingBases(techCardId: number | null | undefined): CurrentFusingBases {
  return stateOf(techCardId).bases;
}

export function subscribeFusingBases(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Ask the next save to write these keys (line key → key), with no markup change. */
export function setPendingFusingKeys(
  techCardId: number | null | undefined,
  keys: Iterable<readonly [string, FusingBaseKey]>,
): void {
  const pending = new Map(stateOf(techCardId).pending);
  for (const [k, key] of keys) pending.set(pieceKey(k), { ...key });
  update(techCardId, { pending });
}

export function pendingFusingKey(
  techCardId: number | null | undefined,
  lineKey: string,
): FusingBaseKey | null {
  return stateOf(techCardId).pending.get(pieceKey(lineKey)) ?? null;
}

/**
 * Keys still to be written are body work: a re-upload's old key or an «ok» changes no form field,
 * so without this the autosave sees a clean form and the save never carries them. A pending key the
 * stored card already holds is done (the form does not take the key back from the server, so the
 * pending one stays and keeps standing for it in the stale selector).
 */
export function hasUnsavedFusingKeys(
  techCardId: number | null | undefined,
  stored: readonly Pick<Partial<common_TechCardPiece>, 'lineKey' | 'fusingBase'>[] | undefined,
): boolean {
  const pending = stateOf(techCardId).pending;
  if (pending.size === 0) return false;
  const storedByKey = new Map((stored ?? []).map((p) => [pieceKey(p.lineKey ?? ''), p] as const));
  for (const [k, key] of pending) {
    const piece = storedByKey.get(k);
    if (piece && !sameFusingBase(key, fusingBaseFromWire(piece.fusingBase))) return true;
  }
  return false;
}

export function dropPendingFusingKey(techCardId: number | null | undefined, lineKey: string): void {
  const state = stateOf(techCardId);
  if (!state.pending.has(pieceKey(lineKey))) return;
  const pending = new Map(state.pending);
  pending.delete(pieceKey(lineKey));
  update(techCardId, { pending });
}

/** A re-upload flagged these pieces: their old contours, and the list under the new sheet url. */
export function recordFusingRecheck(
  techCardId: number | null | undefined,
  sheetUrls: readonly string[],
  was: ReadonlyMap<string, FusingRecheckWas>,
): void {
  const state = stateOf(techCardId);
  const nextWas = new Map(state.was);
  for (const [k, w] of was) nextWas.set(pieceKey(k), w);
  const rechecks = new Map(state.rechecks);
  const keys = [...was.keys()].map(pieceKey);
  for (const url of sheetUrls) if (url) rechecks.set(url, keys);
  update(techCardId, { was: nextWas, rechecks });
}

/** The card's re-check memory, for a screen (stable until it changes). */
export function getFusingRecheck(techCardId: number | null | undefined): {
  was: ReadonlyMap<string, FusingRecheckWas>;
  rechecks: ReadonlyMap<string, readonly string[]>;
} {
  return stateOf(techCardId);
}

/** The save's resolver: piece line key → the key to send, or null when the contour is not known. */
export function fusingBaseResolver(techCardId: number | null | undefined): FusingBaseResolve {
  const bases = getFusingBases(techCardId);
  const resolve: FusingBaseResolve = (lineKey) => bases.get(pieceKey(lineKey))?.key ?? null;
  resolve.pending = (lineKey) => pendingFusingKey(techCardId, lineKey);
  resolve.settle = (lineKey) => dropPendingFusingKey(techCardId, lineKey);
  return resolve;
}

/**
 * SELECTOR — the stale flag of every piece with a line key: line key (lower-cased) → result.
 * A pending key stands for the stored one. A piece the current file does not show reads «not
 * stale» unless it has no key at all.
 */
export function fusingMarkupStaleByPiece(
  pieces: ReadonlyArray<FusingMarkupPiece & { lineKey?: string }>,
  bases: CurrentFusingBases,
  pending?: ReadonlyMap<string, FusingBaseKey>,
): Map<string, FusingMarkupStale> {
  const out = new Map<string, FusingMarkupStale>();
  for (const p of pieces) {
    const k = pieceKey(p.lineKey ?? '');
    if (!k) continue;
    const base = bases.get(k);
    const own = pending?.get(k);
    out.set(
      k,
      fusingMarkupStale(
        own ? { ...p, fusingBase: own } : p,
        base?.contour ?? null,
        base?.baseSizeId ?? null,
        base?.key ?? null,
      ),
    );
  }
  return out;
}

/** Hook form of the selector for a screen that holds the card's pieces. */
export function useFusingMarkupStale(
  techCardId: number | null | undefined,
  pieces: ReadonlyArray<FusingMarkupPiece & { lineKey?: string }>,
): Map<string, FusingMarkupStale> {
  const read = () => stateOf(techCardId);
  const state = useSyncExternalStore(subscribeFusingBases, read, read);
  return useMemo(
    () => fusingMarkupStaleByPiece(pieces, state.bases, state.pending),
    [pieces, state.bases, state.pending],
  );
}

/** Hook form of the re-check memory. */
export function useFusingRecheck(techCardId: number | null | undefined) {
  const read = () => stateOf(techCardId);
  return useSyncExternalStore(subscribeFusingBases, read, read);
}

/** A stale reason the re-check shows (no_key is not a re-check: 69 of 71 prod pieces have none). */
export const isRecheckStale = (s: FusingMarkupStale | undefined): boolean =>
  !!s?.stale && s.reason !== 'no_key';

/** A card's pending keys (line key lower-cased → key). */
export function getFusingRecheckPending(
  techCardId: number | null | undefined,
): ReadonlyMap<string, FusingBaseKey> {
  return stateOf(techCardId).pending;
}
