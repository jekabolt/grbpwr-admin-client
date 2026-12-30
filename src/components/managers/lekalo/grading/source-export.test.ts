import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { readShirtPatternSource } from '../pattern-source';
import { makeShirtGradedDxf } from '../export-pattern';
import { checkGradedCuts } from './cut-check';
import { dist } from 'lib/grade-map/geom';
import { closestOnPolyline } from 'lib/pattern-import/write/geom';
const path = process.env.LEKALO_SHIRT_TEST_DXF;
const rules = path?.replace(/\.dxf$/i, '.rul');
it.skipIf(!path || !rules || !existsSync(rules))(
  'reopens graded shirt cuts, stitching and the actual notch strokes on all sizes',
  async () => {
    const files = {
      file: new File([Uint8Array.from(await readFile(path!))], 'allsizes-l-m-s-xl-xs.dxf'),
      rul: new File([Uint8Array.from(await readFile(rules!))], 'allsizes-l-m-s-xl-xs.rul'),
    };
    const { fixture, source } = await readShirtPatternSource(files, 'M');
    const file = makeShirtGradedDxf(fixture, source, fixture.sizeOptions, {
      pieces: [],
      removed: [],
    })!;
    const proof = await checkGradedCuts(file);
    expect(proof.outlines).toHaveLength(45);
    let count = 0,
      maxBase = 0,
      maxTip = 0;
    for (const row of proof.outlines!) {
      const piece = file.pieces.find((p) => p.identity === row.piece)!;
      const { dx, dy } = file.offsets[row.piece];
      const place = (p: { x: number; y: number }) => ({ x: p.x + dx, y: p.y + dy });
      const expected = piece.sizes.find((s) => s.sizeToken === row.size)!;
      const actual = row.artwork?.features?.notches ?? [];
      expect(actual).toHaveLength(expected.notches.length);
      for (const n of expected.notches) {
        const start = place(n.at),
          end = place(n.seg[1]);
        const next = actual.slice().sort((a, b) => dist(start, a.at) - dist(start, b.at))[0];
        const base = dist(start, next.at),
          tip = dist(end, next.seg[1]);
        maxBase = Math.max(maxBase, base);
        maxTip = Math.max(maxTip, tip);
        count++;
        if (base > 0.05 || tip > 0.05)
          console.log(
            row.piece,
            row.size,
            'base/tip/off-cut/depth',
            ...[
              base,
              tip,
              closestOnPolyline(start, row.cut.project, true).d,
              n.depthMm,
              next.depthMm,
            ].map((v) => v.toFixed(5)),
          );
      }
    }
    console.log(
      'Reopened',
      proof.outlines!.length,
      'cuts,',
      count,
      'notches. Peak base and tip error (mm)',
      maxBase,
      maxTip,
    );
    expect(proof.checks.filter((c) => c.state === 'required').map((c) => c.label)).toEqual([]);
    expect(maxBase).toBeLessThanOrEqual(0.05);
    expect(maxTip).toBeLessThanOrEqual(0.05);
  },
  180000,
);
