import { sha256HexSync } from 'lib/features/sha256';
import { wsSession } from 'lib/workspace/storage';
import type { TechCardAnalysisFinding } from 'api/proto-http/admin';

// IDENTITY OF A FINDING ACROSS RUNS, plus the session mirror of the last run.
//
// WHY THIS EXISTS AT ALL. A card's findings are answered by editing the card, and every edit
// changes what the next run says. If a re-run wiped the triage, the tool would punish the only
// person who acts on it, and the button would stop being pressed. So a finding needs a name that
// survives the model rephrasing it: `uid = sha256(category ‖ 0x00 ‖ sorted(refs))[:16]`.
//
// THE TITLE IS NOT IN THE MATERIAL. It is the one part of a finding the model rewrites between two
// runs about the same defect, and hashing it would break dismissals exactly where they matter. It
// is mixed in ONLY to separate two findings of the SAME run that collide on (category, refs) —
// see `assignUids`.

// Finding IDs are needed synchronously during render, including on HTTP origins.
export function sha256Hex(input: string): string {
  return sha256HexSync(new TextEncoder().encode(input));
}

// ─── UID ───────────────────────────────────────────────────────────────────────────────────────

/** 16 hex characters = 64 bits. A run holds tens of findings; this is not a namespace under load. */
const UID_LEN = 16;
/** NUL, per the design's §10 formula. A separator that cannot occur inside a category or an
 *  anchor is the whole point: with a printable one, («op», [«a:b»]) and («op:a», [«b»]) would
 *  hash the very same material. Written as an escape — a raw NUL byte in a source file makes
 *  grep call it binary and quietly return nothing. */
const SEP = '\u0000';

/** The bare uid: category and the anchors, sorted so anchor order cannot rename a finding. */
export function findingUid(category: string, refs: string[], titleSalt?: string): string {
  const sorted = [...refs]
    .map((r) => r.trim())
    .filter(Boolean)
    .sort();
  const material =
    category.trim() + SEP + sorted.join(SEP) + (titleSalt ? SEP + sha256Hex(titleSalt) : '');
  return sha256Hex(material).slice(0, UID_LEN);
}

/**
 * Uids for one run, positionally aligned with `findings`.
 *
 * COLLISIONS ARE RESOLVED FOR EVERY MEMBER OF THE COLLIDING GROUP, not for the second one onwards.
 * Salting only the later ones would make «which finding keeps the plain uid» depend on the order
 * the model happened to emit them in — that is precisely the instability the uid exists to remove.
 * Salting all of them is order-independent: the same set of findings yields the same set of uids.
 */
export function assignUids(findings: TechCardAnalysisFinding[]): string[] {
  const plain = findings.map((f) =>
    findingUid(
      (f.category ?? '').trim(),
      (f.refs ?? []).filter((r): r is string => !!r?.trim()),
    ),
  );
  const seen = new Map<string, number>();
  for (const u of plain) seen.set(u, (seen.get(u) ?? 0) + 1);
  return plain.map((u, i) =>
    (seen.get(u) ?? 0) > 1
      ? findingUid(
          (findings[i].category ?? '').trim(),
          (findings[i].refs ?? []).filter((r): r is string => !!r?.trim()),
          (findings[i].title ?? '').trim(),
        )
      : u,
  );
}

// ─── THE SESSION MIRROR ────────────────────────────────────────────────────────────────────────
//
// A run costs money and forty seconds; F5 must not burn one. It must equally not outlive the
// session: a finding is ephemeral by design, and one that was ACCEPTED is already an issue row on
// the card. `sessionStorage` is exactly that lifetime, and nothing here is a source of truth —
// every read is defensive, and any failure degrades to «no stored run», never to a crash.

export type StoredRun = {
  findings: TechCardAnalysisFinding[];
  /** Positionally aligned with `findings`. Stored, not recomputed, so a restore cannot drift. */
  uids: string[];
  model: string;
  aiStatus: string;
  droppedBadRef: number;
  droppedContradiction: number;
  notChecked: string[];
  summary: string;
  /** Fingerprints AT THE MOMENT OF THE RUN (§10). Kept for the per-finding staleness that is not
   *  built yet — storing them now costs nothing and is the only moment they exist. */
  fingerprints: Record<string, string>;
  /** Epoch ms. The «when» half of the model · when stamp. */
  at: number;
};

export type StoredAnalysis = {
  v: 1;
  run: StoredRun | null;
  /** Uids of the run BEFORE `run` — the material the new/still-open delta is computed from. */
  previousUids: string[];
  dismissed: string[];
};

const KEY = (cardId: number) => `tc-analysis:${cardId}`;

export const EMPTY_ANALYSIS: StoredAnalysis = {
  v: 1,
  run: null,
  previousUids: [],
  dismissed: [],
};

export function loadAnalysis(cardId: number | undefined): StoredAnalysis {
  if (!cardId) return EMPTY_ANALYSIS;
  try {
    const raw = wsSession.getItem(KEY(cardId));
    if (!raw) return EMPTY_ANALYSIS;
    const parsed = JSON.parse(raw) as Partial<StoredAnalysis>;
    if (parsed?.v !== 1) return EMPTY_ANALYSIS;
    const run = parsed.run ?? null;
    // A run whose uids do not line up with its findings is not a run: dropping it costs one
    // re-analyse, while trusting it would mislabel every finding in the delta.
    const ok =
      !run ||
      (Array.isArray(run.findings) &&
        Array.isArray(run.uids) &&
        run.findings.length === run.uids.length);
    return {
      v: 1,
      run: ok ? run : null,
      previousUids: Array.isArray(parsed.previousUids) ? parsed.previousUids : [],
      dismissed: Array.isArray(parsed.dismissed) ? parsed.dismissed : [],
    };
  } catch {
    return EMPTY_ANALYSIS;
  }
}

export function saveAnalysis(cardId: number | undefined, value: StoredAnalysis): void {
  if (!cardId) return;
  try {
    wsSession.setItem(KEY(cardId), JSON.stringify(value));
  } catch {
    // A full quota must not take the panel down with it: the run is already on screen, and
    // losing only its mirror costs one re-analyse after a reload.
  }
}
