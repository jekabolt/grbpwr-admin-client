import { WorkBudget } from '../adapters/budget';
import { PtGrid } from '../chains/geom';
import type { PtMm } from '../types';
import { dist } from '../pieces/geom';
import type { Glyph, Tile } from './printed-glyph';
type Slot = Tile['slots'][number];
function fits(g: Glyph, s: Slot) {
  const thin = (s.per * s.per) / Math.max(s.area, 0.05) > 30;
  return (
    g.type === s.type &&
    Math.abs(g.per / s.per - 1) < (thin ? 0.22 : 0.07) &&
    Math.abs(g.area / Math.max(s.area, 0.05) - 1) < (thin ? 0.35 : 0.15)
  );
}
function proportions(tile: Tile) {
  const groups: { slot: Slot; count: number }[] = [];
  for (const s of tile.slots) {
    const group = groups.find(
      (g) =>
        s.type === g.slot.type &&
        Math.abs(g.slot.per / s.per - 1) < 0.07 &&
        Math.abs(g.slot.area / Math.max(s.area, 0.05) - 1) < 0.15,
    );
    if (group) group.count++;
    else groups.push({ slot: s, count: 1 });
  }
  return groups;
}
function streamNames(
  glyphs: Glyph[],
  tiles: Tile[],
  named: (string | undefined)[],
  paintOrder: Map<number, number>,
) {
  const groups = tiles.map(proportions);
  function nameRun(start: number, end: number) {
    const count = end - start;
    if (count < 6) return;
    const votes = new Map<string, number>();
    let length = 0,
      namedCount = 0;
    for (let i = start; i < end; i++) {
      if (i > start) length += dist(glyphs[i].c, glyphs[i - 1].c);
      const size = named[i];
      if (size) {
        votes.set(size, (votes.get(size) ?? 0) + 1);
        namedCount++;
      }
    }
    const scores = tiles
      .map((t, idx) => {
        const group = groups[idx],
          counts = group.map(() => 0);
        let matched = 0;
        for (let i = start; i < end; i++) {
          const k = group.findIndex((g) => fits(glyphs[i], g.slot));
          if (k >= 0) {
            counts[k]++;
            matched++;
          }
        }
        const balance =
          1 -
          group.reduce(
            (sum, g, k) =>
              sum + Math.abs(counts[k] / Math.max(matched, 1) - g.count / t.slots.length),
            0,
          ) /
            2;
        const ratio = length / Math.max(matched / t.slots.length, 1e-6) / t.period;
        const score =
          matched < 4
            ? 0
            : (matched / count) *
              balance *
              Math.exp(-(Math.log(Math.max(ratio, 1e-6)) ** 2) / (2 * 0.2 ** 2));
        return { size: t.size, score };
      })
      .sort((a, b) => b.score - a.score);
    const top = scores[0],
      majority = [...votes].sort((a, b) => b[1] - a[1])[0];
    const size =
      top &&
      Math.round(top.score * 1000) / 1000 > 0.6 &&
      (!scores[1] || top.score - scores[1].score > 0.05)
        ? top.size
        : majority && majority[1] >= 0.65 * namedCount && namedCount >= 0.5 * count
          ? majority[0]
          : undefined;
    if (size) named.fill(size, start, end);
  }
  let start = 0,
    steps: number[] = [];
  for (let i = 1; i < glyphs.length; i++) {
    const a = glyphs[i - 1],
      b = glyphs[i],
      d = dist(a.c, b.c),
      recent = steps.slice(-12).sort((x, y) => x - y);
    if (
      d > 12 ||
      (recent.length >= 4 && d > Math.max(3.5 * recent[recent.length >> 1], 2.5)) ||
      paintOrder.get(b.path.src.op)! - paintOrder.get(a.path.src.op)! > 40
    ) {
      nameRun(start, i);
      start = i;
      steps = [];
    } else steps.push(d);
  }
  nameRun(start, glyphs.length);
}
function winningSize(votes: Map<string, number>) {
  const ordered = [...votes].sort((a, b) => b[1] - a[1]);
  return ordered.length && ordered[0][1] !== ordered[1]?.[1] ? ordered[0][0] : undefined;
}

export function nameGlyphs(glyphs: Glyph[], tiles: Tile[], paintOrder: Map<number, number>) {
  // Each vote asks for one glyph shape (and each continuation for one size).
  // Index only eligible marks; crowded neighbouring rows otherwise dominate every lookup.
  function near(grid: PtGrid, p: PtMm, r: number, budget: WorkBudget) {
    const ids: number[] = [];
    let visited = 0;
    grid.near(p, r, (i) => {
      visited++;
      const c = glyphs[i].c;
      if ((c.x - p.x) ** 2 + (c.y - p.y) ** 2 <= r * r) ids.push(i);
    });
    budget.spend(1 + visited, 'neighbouring printed marks');
    return ids;
  }
  const votes = glyphs.map(() => new Map<string, number>());
  const repeatVotes = glyphs.map(() => new Map<string, number>());
  let repeatsAvailable = true;
  for (const tile of tiles) {
    const P = tile.period,
      slots = tile.slots;
    const budget = new WorkBudget();
    const repeatBudget = new WorkBudget();
    const match = slots.map((s) => glyphs.map((g) => fits(g, s)));
    const shapeGrids = match.map((mask) => {
      const grid = new PtGrid(2);
      for (let i = 0; i < mask.length; i++) if (mask[i]) grid.add(i, glyphs[i].c);
      return grid;
    });
    for (let i = 0; i < glyphs.length; i++) {
      const c = glyphs[i].c;
      for (let j = 0; j < slots.length; j++) {
        if (!match[j][i]) continue;
        for (const p of near(shapeGrids[j], c, 1.08 * P, budget)) {
          const v = glyphs[p].c,
            d = dist(c, v);
          if (p === i || d < 1e-6 || Math.abs(d / P - 1) > 0.08 || !match[j][p]) continue;
          const ux = (v.x - c.x) / d,
            uy = (v.y - c.y) / d;
          for (const mirror of slots.every((s) => s.dy === slots[j].dy) ? [1] : [1, -1])
            for (const direction of slots.length === 1 ? [1] : [1, -1]) {
              const got = new Set([i, p]);
              function take(slot: number, q: PtMm, r: number) {
                let best = -1,
                  min = Infinity;
                for (const k of near(shapeGrids[slot], q, r, budget)) {
                  const distance = dist(q, glyphs[k].c);
                  if (match[slot][k] && !got.has(k) && distance < min) {
                    best = k;
                    min = distance;
                  }
                }
                if (best >= 0) got.add(best);
                return best >= 0;
              }
              if (slots.length === 1) {
                for (const m of [-1, 2, -2])
                  take(
                    j,
                    { x: c.x + ux * d * m, y: c.y + uy * d * m },
                    0.3 + 0.06 * Math.abs(m) * d,
                  );
                if (got.size !== 5) continue;
              } else {
                for (let k = 0; k < slots.length; k++) {
                  if (k === j) continue;
                  const along = ((direction * (slots[k].dx - slots[j].dx) * d) / P) % d,
                    across = mirror * (slots[k].dy - slots[j].dy);
                  for (const a of [along, along + (along > 0 ? -d : d)])
                    if (
                      take(k, { x: c.x + ux * a - uy * across, y: c.y + uy * a + ux * across }, 0.3)
                    )
                      break;
                }
                const need = slots.length <= 2 ? slots.length : Math.ceil(0.75 * slots.length);
                if (got.size - 2 < need - 1) continue;
              }
              for (const k of got)
                votes[k].set(tile.size, Math.max(votes[k].get(tile.size) ?? 0, got.size));
              if (!repeatsAvailable) continue;
              // A paint-order run can cross sizes. Override its label only when the
              // same axis carries two complete copies with separate objects in each slot.
              function completeRepeat() {
                if (slots.length === 1) return got;
                const members = new Set([i, p]);
                for (let k = 0; k < slots.length; k++) {
                  if (k === j) continue;
                  const shift = direction * (slots[k].dx - slots[j].dx);
                  const phase = ((((shift % P) + P) % P) * d) / P;
                  const across = mirror * (slots[k].dy - slots[j].dy);
                  for (const along of [phase, phase + d]) {
                    const q = {
                      x: c.x + ux * along - uy * across,
                      y: c.y + uy * along + ux * across,
                    };
                    const hits = near(shapeGrids[k], q, 0.3, repeatBudget).filter(
                      (id) => !members.has(id),
                    );
                    if (hits.length !== 1) return;
                    members.add(hits[0]);
                  }
                }
                return members;
              }
              try {
                for (const k of completeRepeat() ?? [])
                  repeatVotes[k].set(
                    tile.size,
                    Math.max(repeatVotes[k].get(tile.size) ?? 0, got.size),
                  );
              } catch (error) {
                if (!(error instanceof Error) || error.name !== 'InputTooLarge') throw error;
                repeatsAvailable = false;
              }
            }
        }
      }
    }
  }
  const named = votes.map(winningSize);
  // A corner glyph can inherit from compatible shapes on the same row.
  for (const corner of [false, true])
    for (let pass = 0; pass < 4; pass++) {
      const additions = new Map<number, string>();
      const budget = new WorkBudget();
      const sizeGrids = new Map(tiles.map((t) => [t.size, new PtGrid(2)]));
      named.forEach((size, i) => {
        if (size) sizeGrids.get(size)?.add(i, glyphs[i].c);
      });
      for (let i = 0; i < glyphs.length; i++) {
        if (named[i]) continue;
        const g = glyphs[i],
          options: { size: string; distance: number }[] = [];
        for (const t of tiles) {
          if (
            !t.slots.some(
              (s) =>
                s.type === g.type &&
                Math.abs(g.per / s.per - 1) < (corner ? 0.4 : 0.16) &&
                (corner || Math.abs(g.area / Math.max(s.area, 0.05) - 1) < 0.32),
            )
          )
            continue;
          const nb = near(sizeGrids.get(t.size)!, g.c, (corner ? 1.6 : 1.15) * t.period, budget)
            .map((k) => ({ p: glyphs[k].c, d: dist(g.c, glyphs[k].c) }))
            .sort((a, b) => a.d - b.d)
            .slice(0, 5);
          if (nb.length < 2 || (corner && nb[0].d > 0.7 * t.period)) continue;
          let off = Infinity;
          for (let a = 0; a < nb.length; a++)
            for (let b = a + 1; b < nb.length; b++) {
              const u = nb[a].p,
                v = nb[b].p,
                L = dist(u, v);
              if (L >= 0.3)
                off = Math.min(
                  off,
                  Math.abs((v.x - u.x) * (g.c.y - u.y) - (v.y - u.y) * (g.c.x - u.x)) / L,
                );
            }
          if (off < (corner ? 0.3 : 0.45)) options.push({ size: t.size, distance: nb[0].d });
        }
        options.sort((a, b) => a.distance - b.distance);
        if (
          options.length === 1 ||
          (!corner && options.length >= 2 && options[1].distance - options[0].distance > 0.6)
        ) {
          additions.set(i, options[0].size);
          if (corner) {
            named[i] = options[0].size;
            sizeGrids.get(options[0].size)!.add(i, g.c);
          }
        }
      }
      if (!additions.size) break;
      for (const [i, s] of additions) named[i] = s;
    }
  streamNames(glyphs, tiles, named, paintOrder);
  if (!repeatsAvailable) return named;
  const repeated = repeatVotes.map(winningSize);
  const supported = new Map(tiles.map((t) => [t.size, new PtGrid(2)]));
  for (const [i, size] of named.entries())
    if (size && repeated[i] === size) supported.get(size)?.add(i, glyphs[i].c);
  const budget = new WorkBudget();
  try {
    return named.map((size, i) => {
      const proposed = repeated[i];
      if (!size || !proposed || proposed === size) return size;
      // The repeat may already have its own object at this position on a shared edge.
      // Keep the other object's paint-run label when those marks are indistinguishable.
      const grid = supported.get(proposed);
      return grid && near(grid, glyphs[i].c, 0.3, budget).length ? size : proposed;
    });
  } catch (error) {
    if (!(error instanceof Error) || error.name !== 'InputTooLarge') throw error;
    return named;
  }
}
