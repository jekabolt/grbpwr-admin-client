import { srcKey } from '../clean';
import type { ChainSet, PieceCandidate, PieceEdit, PieceFamily, Sheet, SizeRun } from '../types';
import { acceptableOutline, needsOutlineReview, waitsForOperator } from './accept-outline';
import { correctedDraftCorner } from './automatic-draft-corners';
import { prepareGuard } from './guard';
import { cutOf } from './operator-cut';
import { shapeFromPrediction } from './shape-from';
import { simpleOuterRing } from './shared-outline';
import { anchorOf, ladderPreview } from './size-ladder';
import { sizeShapeStretch } from './stretch';
import { waitsUnchecked } from './unchecked';

/** Once the system has accepted a bridge, keep it and the runs it connects. Only the
 * unresolved gaps take a shape from the neighbouring sizes in this draft. */
function draftAroundBridges(c: PieceCandidate) {
  const line = c.stretchLine;
  if (c.outcome === 'closed' || !line?.gaps.some((g) => g.closed?.by === 'system' && g.proof))
    return;
  const points: PieceCandidate['outer'] = [];
  const stretches: NonNullable<NonNullable<PieceCandidate['systemDraft']>['stretches']> = [];
  for (const gap of line.gaps) {
    for (const point of line.runs[gap.i]) points.push(point);
    const start = points.length - 1;
    const verified = gap.closed?.by === 'system' && gap.proof;
    const arc = gap.closed?.pts ?? gap.grade?.points ?? sizeShapeStretch(line, gap);
    for (let i = 1; i < arc.length - 1; i++) points.push(arc[i]);
    stretches.push({
      start,
      end: gap.i + 1 === line.runs.length ? 0 : points.length,
      method: verified ? 'verified-bridge' : gap.grade ? 'local-grade' : 'template',
      from:
        gap.grade?.from ??
        (line.template.rank == null ? c.gradeHint?.from ?? [] : [line.template.rank]),
      ...(verified ? { proofKey: verified.key } : {}),
    });
  }
  if (!simpleOuterRing(points)) return;
  return { points, stretches, from: [...new Set(stretches.flatMap((s) => s.from))] };
}

/** Fallback for an unattended draft. Existing manual choices and verified offers take priority.
 * All anchors come from the original family so guesses cannot propagate size by size. */
export function automaticDrafts(
  families: PieceFamily[],
  sheet: Sheet,
  set: ChainSet,
  edits: readonly PieceEdit[],
  run?: SizeRun,
) {
  const labels = new Map(run?.sizes.map((s) => [s.classId, s.label]));
  const layers = new Map(
    set.printedInk?.flatMap((layer) => {
      const label = labels.get(layer.classId);
      return label ? [[label, layer.lines] as const] : [];
    }),
  );
  let judge: ReturnType<typeof prepareGuard> | undefined;
  return families.map((f) => {
    const anchors = f.candidates.filter(
      (c) => !c.systemDraft && !c.operatorAbsent && !c.hole && anchorOf(c).ok,
    );
    const previews = new Map<string, ReturnType<typeof ladderPreview>>();
    const candidates = f.candidates.map((c) => {
      if (
        c.systemDraft ||
        c.systemAccepted ||
        c.systemOutline ||
        c.operatorAbsent ||
        c.operatorCorner ||
        c.operatorSection ||
        c.hole ||
        (!waitsForOperator(c, f) && !waitsUnchecked(c)) ||
        c.stretchLine?.gaps.some((g) => g.proof && !g.closed) ||
        edits.some(
          (e) =>
            'seed' in e &&
            e.seed === c.seed &&
            'rank' in e &&
            e.rank === c.rank &&
            e.kind !== 'system-stretch' &&
            e.kind !== 'system-outline',
        )
      )
        return c;
      const base = acceptableOutline(c, undefined);
      const shown = base?.points;
      let points = shown ?? (waitsUnchecked(c) ? c.outer : undefined);
      let method: NonNullable<PieceCandidate['systemDraft']>['method'] =
        shown && !needsOutlineReview(c) ? 'assembly' : 'shown';
      const size = run?.sizes.find((s) => s.rank === c.rank);
      if (
        base &&
        size &&
        run &&
        layers.has(size.label) &&
        needsOutlineReview(c) &&
        anchors.some((a) => a.rank !== c.rank && a.guard?.status === 'ready')
      ) {
        judge ??= prepareGuard(sheet, set, run, layers);
        const corrected = correctedDraftCorner(base, size.label, judge);
        if (corrected) {
          points = corrected;
          method = 'corrected-corner';
        }
      }
      let from: number[] = [];
      const local = draftAroundBridges(c);
      if (local) {
        points = local.points;
        method = 'local-stretches';
        from = local.from;
      }
      if (!points || !simpleOuterRing(points)) {
        points = shapeFromPrediction(c);
        method = 'prediction';
        from = c.gradeHint?.from ?? [];
      }
      if (!points || !simpleOuterRing(points)) {
        points = undefined;
        method = 'ladder';
        for (const allowHeld of [false, true]) {
          const pool = anchors
            .filter((v) => v.rank !== c.rank && (allowHeld || v.guard?.status === 'ready'))
            .sort(
              (a, b) => Math.abs(a.rank - c.rank) - Math.abs(b.rank - c.rank) || a.rank - b.rank,
            );
          const lo = pool.find((v) => v.rank < c.rank),
            hi = pool.find((v) => v.rank > c.rank);
          const pair = lo && hi ? [lo, hi] : pool.slice(0, 2);
          if (pair.length !== 2) continue;
          const ranks = pair.map((v) => v.rank).sort((a, b) => a - b),
            key = ranks.join(',');
          if (!previews.has(key)) previews.set(key, ladderPreview(f, ranks[0], ranks[1]));
          const row = previews.get(key)?.rows.find((v) => v.rank === c.rank);
          if (row?.state === 'built' && row.pts && simpleOuterRing(row.pts)) {
            points = row.pts;
            from = ranks;
            break;
          }
        }
      }
      if (!points) return c;
      let localGuard;
      if (local && size && run && layers.has(size.label)) {
        if (c.draftCornerSources?.length) {
          const sources = new Set(c.draftCornerSources.map(srcKey));
          const lines =
            c.printedFragmentSources
              ?.filter((r) => sources.has(srcKey(r.src)))
              .map((r) => r.line) ?? [];
          const ink = new Map(layers);
          ink.set(size.label, [...layers.get(size.label)!, ...lines]);
          localGuard = prepareGuard(sheet, set, run, ink)(local.points, size.label);
        } else {
          judge ??= prepareGuard(sheet, set, run, layers);
          localGuard = judge(local.points, size.label);
        }
      }
      const draft = {
        method,
        from,
        ...(local ? { stretches: local.stretches } : {}),
        ...(from.length && (method === 'prediction' || method === 'ladder')
          ? { extrapolated: c.rank < Math.min(...from) || c.rank > Math.max(...from) }
          : {}),
        guard: local
          ? localGuard
          : (method === 'shown' || method === 'assembly' || method === 'corrected-corner'
              ? c.cornerBase?.guard
              : undefined) ?? c.guard,
      };
      return (
        cutOf(
          {
            ...c,
            outer: points,
            ringOrigin: points === c.outer ? 'fill' : 'ring',
            systemDraft: draft,
          },
          { chains: set.chains, texts: sheet.texts },
        ) ?? c
      );
    });
    return { ...f, candidates };
  });
}
