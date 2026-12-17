import type { FashionCraftAttachment } from './fashioncraft-attachment';
import type { FashionCraftInput } from './fashioncraft-input';
import { SELF_GAP } from './gpu-fit/gpu-fit-shared';
import { PATIMPORT } from 'lib/pattern-import/types';
import type { ShirtFixture } from './fixture';
import type { LayerCard } from './sheet-layers';
import { checkFoldedEdges } from './sheet-fold-plies';
import { seamChains } from './seam-chain';

// A step orders its input blocks from bottom to top. Relations are
// local to that step: don't assign simulation levels to a whole outfit.
export function stepOrder(card: Pick<LayerCard, 'operations' | 'pieces'>) {
  const members = new Map(card.pieces.map((p) => [p.lineKey, new Set([p.lineKey])]));
  const orders: Set<string>[][] = [];
  for (const step of [...card.operations].sort((a, b) => a.operationNumber - b.operationNumber)) {
    const keys = step.inputKeys?.length ? step.inputKeys : step.pieceLineKeys;
    const out = step.outputUnitKey;
    if (!keys?.length || keys.some((k) => !members.has(k))) {
      if (out) members.delete(out);
      continue;
    }
    const order = step.layerOrder;
    if (
      order &&
      order.length === keys.length &&
      new Set(order).size === keys.length &&
      order.every((k) => keys.includes(k))
    )
      orders.push(order.map((k) => members.get(k)!));
    if (out) members.set(out, new Set(keys.flatMap((k) => [...members.get(k)!])));
  }
  return (a: string, b: string) => {
    let found = false;
    for (const group of orders) {
      const row = (key: string) => group.flatMap((m, i) => (m.has(key) ? [i] : []));
      const x = row(a),
        y = row(b);
      if (!x.length || !y.length) continue;
      if (x.length !== 1 || y.length !== 1 || x[0]! > y[0]!) return false;
      if (x[0]! < y[0]!) found = true;
    }
    return found;
  };
}

export function coveredRow(
  f: ShirtFixture,
  buttons: NonNullable<ShirtFixture['authoredFasteners']>,
) {
  const sheets = f.sheetLayers,
    card = sheets?.card;
  const first = buttons[0];
  if (
    !sheets ||
    !card ||
    !first ||
    buttons.length < 2 ||
    !card.operations.some((o) => o.layerOrder?.length)
  )
    return;
  const head = first.a.pieceId,
    eye = first.b.pieceId;
  // The sewn stack stays the same when one button starts undone. The
  // active closure list decides which individual heads can bear load.
  if (buttons.some((b) => b.a.pieceId !== head || b.b.pieceId !== eye)) return;
  const joins = sheets.foldedEdges?.filter((s) => s.pieceId === eye);
  if (!joins || joins.length !== 1) return;
  const shared = checkFoldedEdges(f, joins[0]!.seamId);
  if (
    shared?.status !== 'matched' ||
    shared.sharedGuides.length !== 1 ||
    shared.toward !== 'inside'
  )
    return;
  const facing = shared.mate;
  const guide = f.layerGuides?.find((g) => g.id === shared.sharedGuides[0]);
  if (!guide || guide.a.pieceId !== facing) return;
  const cover = guide.b.pieceId;
  const through = new Set(
    card.seams
      .filter((r) => r.throughFold && r.status === 'confirmed' && !r.review && !r.stale)
      .map((r) => r.seam_key),
  );
  const bases = f.seams.flatMap((s) => {
    if (!through.has(s.id)) return [];
    const sides = seamChains(s)
      .flat()
      .map((x) => x.pieceId);
    return sides.length === 2 && sides.includes(head) ? sides.filter((p) => p !== head) : [];
  });
  const base = bases[0];
  if (!base || bases.length !== 1) return;
  const stack = [base, head, eye, facing, cover];
  if (new Set(stack).size !== stack.length) return;
  const below = stepOrder(card);
  for (let i = 1; i < stack.length; i++) {
    const a = sheets.lineByPiece.get(stack[i - 1]!),
      b = sheets.lineByPiece.get(stack[i]!);
    if (!a || !b || !below(a, b)) return;
  }
  return { base, head, eye, facing, cover, stack, guideId: guide.id };
}

// The front stack starts in parallel XY planes. A displaced or reversed
// attachment anywhere on the run must keep the entire scheduled step.
export function registeredCover(
  mesh: Pick<FashionCraftInput, 'vertices'>,
  stitches: readonly { a: FashionCraftAttachment; b: FashionCraftAttachment }[],
) {
  function coordinate(p: FashionCraftAttachment, axis: 0 | 1 | 2) {
    return p.vertices.reduce((s, v, i) => s + p.weights[i]! * mesh.vertices[v]!.world[axis], 0);
  }
  return (
    stitches.length > 0 &&
    stitches.every(({ a, b }) => {
      const delta = (axis: 0 | 1 | 2) => coordinate(b, axis) - coordinate(a, axis);
      return (
        Math.hypot(delta(0), delta(1)) < SELF_GAP &&
        Math.abs(delta(2) - 2 * SELF_GAP) * 1000 <= PATIMPORT.snapMm
      );
    })
  );
}
