import { it, expect } from 'vitest';
import { readFileSync as read, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import {
  pairOptions,
  pairEdit,
  pairNotches,
} from '../../src/components/managers/lekalo/production-pair';
import {
  applyShirtPieceEdits,
  shirtPieceDimensions,
} from '../../src/components/managers/lekalo/piece-edits';
import { readShirtPatternSource } from '../../src/components/managers/lekalo/pattern-source';
import { closestOnPolyline } from '../../src/lib/pattern-import/write/geom';
import { dist } from '../../src/lib/grade-map/geom';
// A curved offset may move a notch farther than the nominal allowance.
// Verify the sewing station and the component along the edge, independently.
const report = process.env.LEKALO_PAIR_REPORT;
it.runIf(!!report)(
  'measures movement normal to sewing and along sewing separately on original DXF files',
  async () => {
    const manifest = JSON.parse(read(process.env.LEKALO_MANIFEST || 'test-results/20d/in.json'));
    const results = read(report + '/results.jsonl', 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    const out = [];
    for (const r of results) {
      if (!/dxf$/i.test(r.name)) continue;
      const rows = r.pairs?.filter((p) => p.trials.some((t) => t.valid && t.notches)) || [];
      if (!rows.length) continue;
      const m = manifest.find((c) => c.id === r.id);
      const file = new File([read(m.path)], m.name);
      const rul = m.rul ? new File([read(m.rul)], basename(m.rul)) : undefined;
      const { fixture: f } = await readShirtPatternSource({ file, rul });
      for (const { id } of rows) {
        const prev = {
          name: f.pieceDisplayNames.get(id) ?? id,
          ...shirtPieceDimensions(f.pieces.find((v) => v.pieceId === id)),
          moves: [],
        };
        const choice = { mode: 'outside', mm: 7.5 };
        const next = pairEdit(f, f, id, prev, choice);
        const preview = applyShirtPieceEdits(f, { [id]: next });
        const before = pairOptions(f, f, id, prev).layers;
        const after = pairOptions(f, preview, id, next).layers;
        const marks = pairNotches(after, before);
        marks.forEach((v, i) => {
          const n = before.features.notches[i];
          const { q, seg, d } = closestOnPolyline(n.at, after.seam, true);
          const a = after.seam[seg],
            b = after.seam[(seg + 1) % after.seam.length];
          expect(dist(a, b)).toBeGreaterThan(0);
          const tangent =
            Math.abs((b.x - a.x) * (v.at.x - q.x) + (b.y - a.y) * (v.at.y - q.y)) / dist(a, b);
          out.push({
            file: r.name,
            id,
            i,
            station: dist(v.station, q),
            tangent,
            startGap: d,
            travel: dist(v.at, n.at),
          });
        });
      }
    }
    expect(out.length).toBeGreaterThan(0);
    writeFileSync(report + '/travel.json', JSON.stringify(out));
    console.log(
      out.length,
      'notches',
      Math.max(...out.map((t) => t.station)),
      Math.max(...out.map((t) => t.tangent)),
    );
    expect(Math.max(...out.map((t) => t.station))).toBeLessThan(0.1);
    expect(Math.max(...out.map((t) => t.tangent))).toBeLessThan(0.1);
  },
  300000,
);
