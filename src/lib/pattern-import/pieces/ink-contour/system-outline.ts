import { fingerprint } from '../../fabrics/draft';
import { srcKey } from '../../clean';
import type {
  ChainSet,
  PieceCandidate,
  PieceEdit,
  PieceFamily,
  Seed,
  Sheet,
  SizeRun,
} from '../../types';
import {
  acceptableOutline,
  needsOutlineReview,
  outlineAcceptKey,
  shownBaseKind,
} from '../accept-outline';
import { bboxOf, pointInPoly, signedArea } from '../geom';
import { dist, growBox } from '../grade/vec';
import { bumpsOf } from '../gfit/notch-bumps';
import type { GuardPage } from '../guard/pdf-ink';
import { simpleOuterRing } from '../shared-outline';
import { cutOf } from '../operator-cut';
import { undone } from './auto-mend';
import { fragmentReview } from './fragment-review';
import { comparePrintedCycle } from './compare-printed-cycle';
import { otherPaintCheck } from './other-paint';
import { printedCycles } from './printed-cycles';
import { regionSpans } from './printed-spans';

export function offerSystemOutlines(
  families: PieceFamily[],
  seeds: Seed[],
  sheet: Sheet,
  set: ChainSet,
  run: SizeRun,
  pages: GuardPage[],
  edits: readonly PieceEdit[] = [],
) {
  const review = fragmentReview(set);
  const paths = new Map(sheet.paths.map((p) => [srcKey(p.src), p]));
  return families.map((f) => {
    const seed = seeds.find((s) => s.id === f.seed);
    if (!seed?.text || seed.origin !== 'text' || f.sharedOutline || sheet.holes?.length) return f;
    const sourcePages = pages.filter((pg) => pg.pose.file === seed.text!.src.file);
    if (
      !sourcePages.length ||
      sheet.poses.some(
        (p) => p.file === seed.text!.src.file && !sourcePages.some((pg) => pg.pose.page === p.page),
      )
    )
      return f;
    const candidates = f.candidates.map((c) => {
      if (
        !needsOutlineReview(c) ||
        c.liningCut ||
        c.operatorSection ||
        edits.some(
          (e) =>
            e.kind === 'mend-undo' &&
            e.seed === c.seed &&
            e.rank === c.rank &&
            undone(edits, c, { kind: e.fault, at: e.at }),
        ) ||
        c.repair ||
        c.derived?.length ||
        c.operatorAbsent
      )
        return c;
      const base = acceptableOutline(c, undefined),
        size = run.sizes.find((s) => s.rank === c.rank);
      if (
        !base ||
        !size ||
        !base.guard.issues.length ||
        base.guard.issues.some((fault) => fault.kind !== 'corner_miss')
      )
        return c;
      if (!pointInPoly(seed.at, base.points) || bumpsOf(base.points).length) return c;
      const layer = set.printedInk?.find((l) => l.classId === size.classId);
      if (!layer || run.sizes.filter((s) => s.classId === size.classId).length !== 1) return c;
      const label = layer.sourceLabel ?? size.label;
      try {
        const bounds = growBox(bboxOf(base.points), 0.5);
        const cycles = printedCycles(regionSpans(sourcePages, bounds, label)).filter((cycle) =>
          pointInPoly(seed.at, cycle.legs.flat()),
        );
        if (cycles.length !== 1) return c;
        const cycle = cycles[0],
          refs = [...new Map(cycle.sources.map((s) => [srcKey(s), s])).values()];
        const reference = cycle.legs
          .flat()
          .filter((p, i, all) => dist(p, all[(i + all.length - 1) % all.length]) > 1e-7);
        if (
          !simpleOuterRing(reference) ||
          bumpsOf(reference).length ||
          seeds.some((s) => s.id !== f.seed && pointInPoly(s.at, reference))
        )
          return c;
        for (const ref of refs) {
          const path = paths.get(srcKey(ref));
          if (
            !path ||
            path.background ||
            path.unknownPaint ||
            (path.printedSize && path.printedSize !== label)
          )
            return c;
          if (review.touched(path.id) || review.hasBinding(label, ref.file)) {
            for (let edge = 0; edge < path.pts.length - (path.closed ? 0 : 1); edge++)
              if (!review.targets(path.id, edge, label, ref.file).includes(size.label)) return c;
          }
        }
        const clear = otherPaintCheck(pages, refs, bounds, 0, {
          shown: base.points,
          printed: reference,
        });
        const intervals = clear && comparePrintedCycle(base.points, cycle.legs, clear);
        if (!intervals || intervals.some((i) => i.deviation > 0.5)) return c;
        const shownKey = outlineAcceptKey(c, base);
        const key = fingerprint(JSON.stringify([1, shownKey, refs, cycle.legs, label, base.guard]));
        return {
          ...c,
          systemOutline: {
            key,
            shownKey,
            sources: refs,
            deviation: Math.max(...intervals.map((i) => i.deviation)),
          },
        };
      } catch (error) {
        if (error instanceof Error && error.name === 'InputTooLarge') return c;
        throw error;
      }
    });
    return candidates.some((c, i) => c !== f.candidates[i]) ? { ...f, candidates } : f;
  });
}

/** Re-evaluate the offer before every application, including wizard replay. Hand edits take precedence. */
export function applySystemOutlines(
  families: PieceFamily[],
  edits: PieceEdit[],
  sheet: Sheet,
  set: ChainSet,
) {
  const accepts = edits.filter(
    (e): e is Extract<PieceEdit, { kind: 'system-outline' }> => e.kind === 'system-outline',
  );
  if (!accepts.length) return families;
  return families.map((f) => {
    const candidates = f.candidates.map((c) => {
      const offer = c.systemOutline,
        edit = accepts.findLast((e) => e.seed === f.seed && e.rank === c.rank);
      if (
        !offer ||
        edit?.key !== offer.key ||
        !needsOutlineReview(c) ||
        c.operatorAbsent ||
        c.operatorSection ||
        f.sharedOutline?.confirmed
      )
        return c;
      const base = acceptableOutline(c, undefined);
      if (!base || outlineAcceptKey(c, base) !== offer.shownKey) return c;
      const outer = base.points;
      const accepted: PieceCandidate = {
        ...c,
        outer,
        bbox: bboxOf(outer),
        areaMm2: Math.abs(signedArea(outer)),
        ringOrigin: shownBaseKind(c, undefined) === 'fill' ? 'fill' : 'ring',
        guard: { ...base.guard, status: 'ready' as const, issues: [] },
        systemAccepted: { ...offer, guard: base.guard },
      };
      return cutOf(accepted, { chains: set.chains, texts: sheet.texts })!;
    });
    return candidates.some((c, i) => c !== f.candidates[i]) ? { ...f, candidates } : f;
  });
}
