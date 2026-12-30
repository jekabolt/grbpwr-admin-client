import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { stageLekaloDone, takeLekaloDone } from './entry-handoff';
import { createLekaloDoneSave } from './tech-card-done-save';
import { makeShirtCardPatternDxf, shirtPatternWriteJob } from './export-pattern';
import { readShirtPatternSource } from './pattern-source';
import { applyShirtPieceEdits, shirtPieceDimensions } from './piece-edits';
import { sameCut } from './studio-check';
import type { ShirtPoint } from './fixture';
import { importReview } from './import-review';
import type { PatternProject } from 'api/proto-http/admin';

const paths = [
  'public/lekalo/sample/allsizes-l-m-s-xl-xs.dxf',
  ...(process.env.LEKALO_CARD_DXF_SET?.split(':').filter(Boolean) ?? []),
];

it.each(paths)(
  'edits grain, resumes Done once and re-reads the isolated card file · %s',
  async (path) => {
    const name = path.split('/').pop()!;
    const file = new File([Uint8Array.from(await readFile(path))], name);
    const { fixture, source } = await readShirtPatternSource({ file });
    expect(fixture.sizeOptions).toContain(fixture.projection.sizeToken);
    const first = fixture.pieces[0]!;
    const id = first.pieceId;
    const edited = applyShirtPieceEdits(fixture, {
      [id]: { ...shirtPieceDimensions(first), name: id, moves: [], grainAngleDeg: 75 },
    });
    expect(importReview(edited, id).stamp).not.toBe(importReview(fixture, id).stamp);
    const expected = shirtPatternWriteJob(edited, source);
    const result = await makeShirtCardPatternDxf(edited, source, {
      fileName: name,
      techCardId: 271,
      scope: expected.scope,
      explainIncomplete: true,
    });
    if (!result) throw Error('Missing production file');
    const token = stageLekaloDone({
      techCardId: 271,
      scopeKey: expected.scope.scopeKey,
      file: new File([result.blob], result.fileName),
      project: { id: 'qa-release', lockVersion: 7, currentRevision: 4 } as PatternProject,
      seamSync: { upsert: [], delete: [], operations: [] },
      foldSync: { upsert: [], delete: [], links: [] },
    });
    expect(takeLekaloDone(token, 272)).toBeUndefined();
    const done = takeLekaloDone(token, 271)!;
    expect(takeLekaloDone(token)).toBeUndefined();
    const revisions: Array<{ bytes: ArrayBuffer; revision: number }> = [];
    let offline = true;
    const save = createLekaloDoneSave({
      saveCurrentCard: async () => {
        revisions.push({
          bytes: await done.file.arrayBuffer(),
          revision: done.project.currentRevision!,
        });
      },
      bindProject: async () => {
        if (offline) throw Error('connection lost');
      },
    });
    expect(await save.run()).toMatchObject({ ok: false, stage: 'binding' });
    offline = false;
    await Promise.all([save.run(), save.run()]);
    expect(revisions).toHaveLength(1);
    const saved = structuredClone(revisions[0]!);
    expect(saved.revision).toBe(4);
    const restored = await readShirtPatternSource(
      { file: new File([saved.bytes], name) },
      fixture.projection.sizeToken,
    );
    const actual = shirtPatternWriteJob(restored.fixture, restored.source);
    expect(actual.pieces.length).toBe(expected.pieces.length);
    for (const p of expected.pieces) {
      const from = p.sizes[0]!;
      const to = actual.pieces.find((v) => v.identity === p.identity)?.sizes[0];
      if (!to)
        throw Error(
          'Missing ' + p.identity + ' in ' + actual.pieces.map((q) => q.identity).join(','),
        );
      const dx = Math.min(...from.cut.map((v) => v.x)) - Math.min(...to.cut.map((v) => v.x));
      const dy = Math.min(...from.cut.map((v) => v.y)) - Math.min(...to.cut.map((v) => v.y));
      const align = ({ x, y }: ShirtPoint) => ({ x: x + dx, y: y + dy });
      expect(sameCut(from.cut, to.cut.map(align)), p.identity + ' cut').toBe(true);
      expect(!!to.seam).toBe(!!from.seam);
      if (from.seam && to.seam)
        expect(sameCut(from.seam, to.seam.map(align)), p.identity + ' stitch').toBe(true);
      for (const layer of ['notches', 'drills'] as const) {
        const points = to[layer].map((v) => align(v.at));
        for (const { at } of from[layer]) {
          const index = points.findIndex((q) => Math.hypot(q.x - at.x, q.y - at.y) < 0.1);
          expect(index, p.identity + ' ' + layer + ' ' + JSON.stringify(at)).toBeGreaterThanOrEqual(
            0,
          );
          points.splice(index, 1);
        }
        expect(points).toHaveLength(0);
      }
      expect(!!to.grain).toBe(!!from.grain);
      if (from.grain && to.grain) {
        const angle = (g: typeof from.grain) => Math.atan2(g!.b.y - g!.a.y, g!.b.x - g!.a.x);
        expect(
          Math.abs(Math.sin(angle(from.grain) - angle(to.grain))),
          p.identity + ' grain',
        ).toBeLessThan(0.001);
      }
    }
  },
  120000,
);
