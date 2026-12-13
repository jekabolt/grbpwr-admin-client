import { describe, expect, it, vi } from 'vitest';
import {
  goldenShirt,
  manualClock,
  movePoint,
  stubTransport,
  withPanel,
} from './garment-edit.test-fixture';
import { createGarmentEditLink, type GarmentEditLinkOptions } from './link';
import {
  fitScreenState,
  garmentKey,
  isFullResend,
  type FitStatus,
  type GarmentEdit,
} from './protocol';
import { diffGarmentSnapshots, mergeGarmentEdits, type GarmentSnapshot } from './snapshot';

const GARMENT = garmentKey('shirt-golden', 'M');

function setup(options: Partial<GarmentEditLinkOptions> = {}) {
  const clock = manualClock();
  const transport = stubTransport(GARMENT);
  const shirt = goldenShirt();
  const link = createGarmentEditLink({
    garment: GARMENT,
    transport,
    initial: shirt,
    clock,
    ...options,
  });
  const heard: string[] = [];
  link.onStatus((status) => heard.push(`${status.state} r${status.revision}`));
  return { clock, transport, shirt, link, heard };
}

const summary = (edit: GarmentEdit) => `${edit.phase} r${edit.revision} b${edit.base}`;

const changed = (edit: GarmentEdit) =>
  edit.changes.map((change) => {
    if (change.kind === 'structure') return `structure:${change.reason}`;
    if (change.kind === 'seam-params') return `seam-params:${change.seam}`;
    return `${change.kind}:${change.panel}`;
  });

function outlineOf(edit: GarmentEdit, panel: string) {
  const change = edit.changes.find((item) => item.kind === 'outline' && item.panel === panel);
  if (change?.kind !== 'outline') throw new Error(`no outline for ${panel}`);
  return change.outline;
}

/** A fit side that applies one message on top of what it holds, every waiting one skipped. */
function applyEdit(snapshot: GarmentSnapshot, edit: GarmentEdit): GarmentSnapshot {
  return {
    ...snapshot,
    panels: snapshot.panels.map((panel) =>
      edit.changes.reduce((next, change) => {
        if (change.kind === 'outline' && change.panel === panel.id)
          return { ...next, outline: change.outline };
        if (change.kind === 'fabric' && (change.panel === '*' || change.panel === panel.id))
          return { ...next, fabric: change.fabric };
        return next;
      }, panel),
    ),
  };
}

function pointX(snapshot: GarmentSnapshot, panel: string, index: number) {
  const found = snapshot.panels.find(({ id }) => id === panel);
  if (!found) throw new Error(`no panel ${panel}`);
  return found.outline[index][0];
}

describe('createGarmentEditLink: the golden shirt drag', () => {
  it('collapses a 20-move drag into previews every 100 ms, newest state, then the commit', () => {
    const { clock, transport, shirt, link } = setup();
    const x0 = pointX(shirt, 'SL_R', 10);
    let state = shirt;
    // A pointer move every 16 ms, 1 mm to the right each time, for 320 ms.
    for (let move = 0; move < 20; move++) {
      state = movePoint(state, 'SL_R', 10, 0.001, 0);
      link.preview(state);
      clock.advance(16);
    }
    link.commit(state);

    expect(transport.sent.map(summary)).toEqual([
      'preview r1 b0',
      'preview r2 b1',
      'preview r3 b2',
      'preview r4 b3',
      'commit r5 b4',
    ]);
    // Moves 1, 7, 13, 19 left at 0, 100, 200, 300 ms; the release carries move 20.
    const xs = transport.sent.map((edit) => outlineOf(edit, 'SL_R')[10][0] - x0);
    [0.001, 0.007, 0.013, 0.019, 0.02].forEach((dx, index) => expect(xs[index]).toBeCloseTo(dx, 9));
    for (const edit of transport.sent) {
      expect(changed(edit)).toEqual(['outline:SL_R']);
      const outline = outlineOf(edit, 'SL_R');
      const original = shirt.panels[2].outline;
      expect(outline).toHaveLength(original.length);
      outline.forEach((point, index) => {
        if (index !== 10) expect(point).toEqual(original[index]);
      });
    }
    expect(link.revision()).toBe(5);
    expect(clock.pending()).toBe(0);
  });

  it('lets the fit side drop previews it has not started without breaking the base chain', () => {
    const { clock, transport, link, shirt } = setup();
    let state = shirt;
    for (let move = 0; move < 20; move++) {
      state = movePoint(state, 'SL_R', 10, 0.001, 0);
      link.preview(state);
      clock.advance(16);
    }
    link.commit(state);
    const [first, ...queued] = transport.sent;
    let waiting: GarmentEdit = queued[0];
    for (const next of queued.slice(1)) {
      const merged = mergeGarmentEdits(waiting, next);
      expect(merged).not.toBeNull();
      waiting = merged as GarmentEdit;
    }
    expect(summary(waiting)).toBe('commit r5 b1');
    expect(waiting.base).toBe(first.revision);
    expect(outlineOf(waiting, 'SL_R')).toEqual(outlineOf(transport.sent[4], 'SL_R'));
  });
});

describe('createGarmentEditLink: what leaves and when', () => {
  it('closes a preview series with a commit that repeats what the previews set', () => {
    const { transport, link, shirt } = setup();
    const moved = movePoint(shirt, 'BP', 3, 0.004, -0.002);
    link.preview(moved);
    link.commit(moved);
    expect(transport.sent.map(summary)).toEqual(['preview r1 b0', 'commit r2 b1']);
    expect(transport.sent[1].changes).toEqual(transport.sent[0].changes);
    link.commit(moved);
    expect(transport.sent).toHaveLength(2);
  });

  it('lets the fit side skip any waiting preview: each message alone gets it there (rule 13)', () => {
    const { clock, transport, link, shirt } = setup();
    const a = movePoint(shirt, 'BP', 3, 0.004, -0.002);
    link.preview(a);
    clock.advance(100);
    const b = withPanel(movePoint(a, 'FP_R', 7, 0.003, 0), 'CLR_3', (panel) => ({
      ...panel,
      fabric: 'denim-12oz',
    }));
    link.preview(b);
    clock.advance(100);
    // Released with the back panel put back where it started.
    const c = withPanel(b, 'BP', () => shirt.panels[0]);
    link.commit(c);

    expect(transport.sent.map(summary)).toEqual(['preview r1 b0', 'preview r2 b1', 'commit r3 b2']);
    expect(changed(transport.sent[0])).toEqual(['outline:BP']);
    expect(changed(transport.sent[1])).toEqual(['outline:BP', 'outline:FP_R', 'fabric:CLR_3']);
    expect(changed(transport.sent[2])).toEqual(['outline:BP', 'outline:FP_R', 'fabric:CLR_3']);
    [a, b, c].forEach((state, index) =>
      expect(diffGarmentSnapshots(applyEdit(shirt, transport.sent[index]), state)).toEqual([]),
    );

    // The commit is the new ground: the next drag carries only what moved after it.
    const d = movePoint(c, 'SL_R', 10, 0.01, 0);
    link.preview(d);
    expect(transport.sent.map(summary).slice(3)).toEqual(['preview r4 b3']);
    expect(changed(transport.sent[3])).toEqual(['outline:SL_R']);
    expect(diffGarmentSnapshots(applyEdit(c, transport.sent[3]), d)).toEqual([]);
  });

  it('sends nothing for an edit that leaves every contour where it was', () => {
    const { clock, transport, link, shirt } = setup();
    link.preview(goldenShirt());
    link.preview(movePoint(shirt, 'BP', 3, 2e-7, -3e-7));
    link.commit(goldenShirt());
    clock.advance(1000);
    expect(transport.sent).toEqual([]);
    expect(link.revision()).toBe(0);
    expect(clock.pending()).toBe(0);
  });

  it('sends a fabric change of one panel', () => {
    const { transport, link, shirt } = setup();
    link.commit(withPanel(shirt, 'CLR_3', (panel) => ({ ...panel, fabric: 'denim-12oz' })));
    expect(transport.sent).toHaveLength(1);
    expect(transport.sent[0].changes).toEqual([
      { kind: 'fabric', panel: 'CLR_3', fabric: 'denim-12oz' },
    ]);
  });

  it('sends only structure when a panel is added, and passes needs-rebuild on', () => {
    const { transport, link, shirt, heard } = setup();
    const pocket = {
      id: 'POCKET',
      fabric: 'cotton',
      outline: [
        [0, 0],
        [0.12, 0],
        [0.12, 0.14],
        [0, 0.14],
      ] as const,
    };
    const next = movePoint({ ...shirt, panels: [...shirt.panels, pocket] }, 'SL_R', 10, 0.01, 0);
    link.commit(next);
    expect(transport.sent.map(summary)).toEqual(['commit r1 b0']);
    expect(transport.sent[0].changes).toEqual([{ kind: 'structure', reason: 'panel' }]);
    transport.answer({ revision: 1, state: 'needs-rebuild', path: 'rebuild' });
    expect(heard).toEqual(['needs-rebuild r1']);
  });

  it('starts revisions after the initial one', () => {
    const { transport, link, shirt } = setup({ initialRevision: 41 });
    link.commit(movePoint(shirt, 'FP_L', 0, 0.001, 0));
    expect(transport.sent.map(summary)).toEqual(['commit r42 b41']);
  });

  it('refuses a snapshot the fit side could not read, and sends nothing', () => {
    const { transport, link, shirt } = setup();
    expect(() => link.commit({ ...shirt, panels: [...shirt.panels, shirt.panels[0]] })).toThrow(
      TypeError,
    );
    expect(transport.sent).toEqual([]);
  });

  it('refuses bad options', () => {
    const transport = stubTransport(GARMENT);
    const initial = goldenShirt();
    expect(() => createGarmentEditLink({ garment: '', transport, initial })).toThrow(TypeError);
    expect(() =>
      createGarmentEditLink({ garment: GARMENT, transport, initial, previewIntervalMs: -1 }),
    ).toThrow(TypeError);
    expect(() =>
      createGarmentEditLink({ garment: GARMENT, transport, initial, initialRevision: 1.5 }),
    ).toThrow(TypeError);
  });
});

describe('createGarmentEditLink: a commit is never lost', () => {
  it('sends a commit again after a failed send', () => {
    const { clock, transport, link, shirt } = setup();
    transport.failNext();
    link.commit(movePoint(shirt, 'SL_R', 10, 0.01, 0));
    expect(transport.sent).toEqual([]);
    expect(link.revision()).toBe(0);
    clock.advance(249);
    expect(transport.sent).toEqual([]);
    clock.advance(1);
    expect(transport.sent.map(summary)).toEqual(['commit r1 b0']);
    expect(changed(transport.sent[0])).toEqual(['outline:SL_R']);
  });

  it('keeps the failed commit apart from a drag that started after it', () => {
    const { clock, transport, link, shirt } = setup();
    const x0 = pointX(shirt, 'SL_R', 10);
    const released = movePoint(shirt, 'SL_R', 10, 0.01, 0);
    transport.failNext();
    link.commit(released);
    clock.advance(50);
    link.preview(movePoint(released, 'SL_R', 10, 0.01, 0));
    link.cancel();

    expect(transport.sent.map(summary)).toEqual(['commit r1 b0', 'preview r2 b1', 'commit r3 b2']);
    const xs = transport.sent.map((edit) => outlineOf(edit, 'SL_R')[10][0] - x0);
    [0.01, 0.02, 0.01].forEach((dx, index) => expect(xs[index]).toBeCloseTo(dx, 9));
    expect(clock.pending()).toBe(0);
  });

  it('carries the change of a failed preview in the next message', () => {
    const { clock, transport, link, shirt } = setup();
    const first = movePoint(shirt, 'SL_R', 10, 0.01, 0);
    transport.failNext();
    link.preview(first);
    expect(transport.sent).toEqual([]);
    clock.advance(250);
    expect(transport.sent.map(summary)).toEqual(['preview r1 b0']);

    const second = movePoint(first, 'BP', 5, 0, 0.01);
    transport.failNext();
    link.preview(second);
    clock.advance(100);
    expect(transport.sent).toHaveLength(1);
    link.commit(movePoint(second, 'FP_R', 7, 0.002, 0));
    expect(transport.sent.map(summary)).toEqual(['preview r1 b0', 'commit r2 b1']);
    expect(changed(transport.sent[1])).toEqual(['outline:BP', 'outline:FP_R', 'outline:SL_R']);
  });

  it('flushes a pending commit on dispose, then stays silent', () => {
    const { clock, transport, link, shirt, heard } = setup();
    transport.failNext();
    link.commit(movePoint(shirt, 'SL_R', 10, 0.01, 0));
    link.dispose();
    expect(transport.sent.map(summary)).toEqual(['commit r1 b0']);
    expect(transport.listeners()).toBe(0);
    expect(clock.pending()).toBe(0);

    link.preview(movePoint(shirt, 'SL_R', 10, 0.02, 0));
    link.commit(movePoint(shirt, 'SL_R', 10, 0.03, 0));
    link.resend();
    clock.advance(1000);
    transport.answer({ revision: 1, state: 'failed' });
    expect(transport.sent).toHaveLength(1);
    expect(heard).toEqual([]);
  });

  it('drops a waiting preview on dispose', () => {
    const { clock, transport, link, shirt } = setup();
    link.preview(movePoint(shirt, 'SL_R', 10, 0.01, 0));
    clock.advance(10);
    link.preview(movePoint(shirt, 'SL_R', 10, 0.02, 0));
    link.dispose();
    clock.advance(1000);
    expect(transport.sent.map(summary)).toEqual(['preview r1 b0']);
  });
});

const CHECK = { seamGapMaxMm: 0.4, edgeLengthErrorPct: 0.8, lastMotionMm: 0.01 };

describe('createGarmentEditLink: statuses', () => {
  it('answers needs-sync with the whole garment, once per resend', () => {
    const { clock, transport, link, shirt, heard } = setup();
    const released = movePoint(shirt, 'SL_R', 10, 0.01, 0);
    link.commit(released);
    transport.answer({ revision: 1, state: 'needs-sync' });

    expect(transport.sent.map(summary)).toEqual(['commit r1 b0', 'commit r2 b2']);
    const resend = transport.sent[1];
    expect(isFullResend(resend)).toBe(true);
    expect(changed(resend)).toEqual([
      ...shirt.panels.map(({ id }) => `outline:${id}`),
      ...shirt.panels.map(({ id }) => `fabric:${id}`),
      ...shirt.seams.map(({ key }) => `seam-params:${key}`),
    ]);
    expect(outlineOf(resend, 'SL_R')).toEqual(outlineOf(transport.sent[0], 'SL_R'));
    expect(heard).toEqual(['needs-sync r1']);

    // Older answers are covered by the resend already on its way.
    transport.answer({ revision: 1, state: 'needs-sync' });
    transport.answer({ revision: 2, state: 'needs-sync' });
    expect(transport.sent).toHaveLength(2);

    // Lost again during a drag: the committed state goes whole, the dragged state follows it.
    const dragged = movePoint(released, 'SL_R', 10, 0.01, 0);
    link.preview(dragged);
    transport.answer({ revision: 3, state: 'needs-sync' });
    expect(transport.sent.map(summary).slice(2)).toEqual(['preview r3 b2', 'commit r4 b4']);
    expect(outlineOf(transport.sent[3], 'SL_R')).toEqual(outlineOf(resend, 'SL_R'));
    clock.advance(100);
    expect(transport.sent.map(summary).slice(4)).toEqual(['preview r5 b4']);
    expect(changed(transport.sent[4])).toEqual(['outline:SL_R']);
    expect(outlineOf(transport.sent[4], 'SL_R')).toEqual(outlineOf(transport.sent[2], 'SL_R'));
  });

  it('takes a needs-sync answered inside send', () => {
    const { transport, link, shirt } = setup();
    transport.onSend = (edit) => {
      if (edit.revision === 1) transport.answer({ revision: 1, state: 'needs-sync' });
    };
    link.commit(movePoint(shirt, 'SL_R', 10, 0.01, 0));
    expect(transport.sent.map(summary)).toEqual(['commit r1 b0', 'commit r2 b2']);
    expect(link.revision()).toBe(2);
  });

  it('answers needs-sync r0, a restarted fit side, with the whole garment every time', () => {
    const { transport, link, shirt, heard } = setup();
    link.commit(movePoint(shirt, 'SL_R', 10, 0.01, 0));
    transport.answer({ revision: 0, state: 'needs-sync' });
    transport.answer({ revision: 0, state: 'needs-sync' });
    expect(transport.sent.map(summary)).toEqual(['commit r1 b0', 'commit r2 b2', 'commit r3 b3']);
    expect(heard).toEqual(['needs-sync r0', 'needs-sync r0']);
    expect(fitScreenState(link.status() ?? { state: 'settled' })).toBe('needs-sync');
    transport.answer({ revision: 3, state: 'settled', check: CHECK });
    expect(fitScreenState(link.status() ?? { state: 'needs-sync' })).toBe('settled');
  });

  it('answers a needs-sync above its own revision by numbering past it: this link restarted', () => {
    const { transport, link, shirt, heard } = setup();
    transport.answer({ revision: 7, state: 'settled', check: CHECK });
    expect(heard).toEqual([]);
    transport.answer({ revision: 7, state: 'needs-sync' });
    expect(transport.sent.map(summary)).toEqual(['commit r8 b8']);
    expect(heard).toEqual(['needs-sync r7']);
    link.commit(movePoint(shirt, 'SL_R', 10, 0.01, 0));
    expect(transport.sent.map(summary)).toEqual(['commit r8 b8', 'commit r9 b8']);
  });

  it('hears nothing from another size of the same garment', () => {
    const { transport, link, shirt, heard } = setup();
    link.commit(movePoint(shirt, 'SL_R', 10, 0.01, 0));
    transport.answer({
      garment: garmentKey('shirt-golden', 'L'),
      revision: 0,
      state: 'needs-sync',
    });
    transport.answer({ garment: 'shirt-golden', revision: 1, state: 'needs-sync' });
    expect(transport.sent).toHaveLength(1);
    expect(heard).toEqual([]);
  });

  it('resends the whole garment on demand', () => {
    const { transport, link } = setup();
    link.resend();
    expect(transport.sent.map(summary)).toEqual(['commit r1 b1']);
    expect(transport.sent[0].changes).toHaveLength(9 + 9 + 20);
  });

  it('keeps the newest status; a late needs-rebuild still reaches subscribers, a late failed not', () => {
    const { transport, link, shirt, heard } = setup();
    link.commit(movePoint(shirt, 'SL_R', 10, 0.01, 0));
    link.commit(movePoint(shirt, 'SL_R', 10, 0.02, 0));
    link.commit(movePoint(shirt, 'SL_R', 10, 0.03, 0));
    const settled: Omit<FitStatus, 'type' | 'garment'> = {
      revision: 3,
      state: 'settled',
      path: 'same-mesh',
      ms: 12,
      check: { seamGapMaxMm: 0.4, edgeLengthErrorPct: 0.8, lastMotionMm: 0.01 },
    };

    transport.answer({ revision: 1, state: 'queued' });
    transport.answer({ revision: 3, state: 'settling', path: 'same-mesh' });
    transport.answer({ revision: 2, state: 'settled' });
    transport.answer({ revision: 2, state: 'needs-rebuild' });
    transport.answer({ revision: 1, state: 'failed' });
    transport.answer(settled);
    // Not this link's: unknown state, another garment, a revision it never sent, not a status.
    transport.emit({ type: 'fit-status', garment: GARMENT, revision: 3, state: 'done' });
    transport.answer({ garment: 'other', revision: 3, state: 'failed' });
    transport.answer({ revision: 9, state: 'settled' });
    transport.emit(null);
    transport.emit('settled');

    expect(heard).toEqual(['queued r1', 'settling r3', 'needs-rebuild r2', 'settled r3']);
    expect(link.status()).toEqual({ type: 'fit-status', garment: GARMENT, ...settled });
    expect(link.statusOf(2)?.state).toBe('needs-rebuild');
    expect(link.statusOf(9)).toBeUndefined();
  });

  it('takes settling at the step limit as live: the next edit builds on it', () => {
    const { transport, link, shirt, heard } = setup();
    const released = movePoint(shirt, 'SL_R', 10, 0.01, 0);
    link.commit(released);
    transport.answer({
      revision: 1,
      state: 'settling',
      reason: 'step-limit',
      path: 'same-mesh',
      check: { seamGapMaxMm: 0.6, edgeLengthErrorPct: 0.9, lastMotionMm: 0.03 },
    });
    expect(heard).toEqual(['settling r1']);
    expect(fitScreenState(link.status() ?? { state: 'needs-sync' })).toBe('settling');

    link.commit(movePoint(released, 'FP_R', 5, 0.01, 0));
    expect(transport.sent.map(summary)).toEqual(['commit r1 b0', 'commit r2 b1']);
    expect(changed(transport.sent[1])).toEqual(['outline:FP_R']);
  });

  it('passes on needs-rebuild for a plain outline edit; the next edit builds on it (rules 20, 25)', () => {
    const { transport, link, shirt, heard } = setup();
    const released = movePoint(shirt, 'SL_R', 10, 0.01, 0);
    link.commit(released);
    expect(changed(transport.sent[0])).toEqual(['outline:SL_R']);
    transport.answer({ revision: 1, state: 'needs-rebuild', path: 'rebuild' });
    expect(heard).toEqual(['needs-rebuild r1']);
    expect(fitScreenState(link.status() ?? { state: 'needs-sync' })).toBe('needs-rebuild');

    link.commit(movePoint(released, 'FP_R', 5, 0.01, 0));
    expect(transport.sent.map(summary)).toEqual(['commit r1 b0', 'commit r2 b1']);
    expect(changed(transport.sent[1])).toEqual(['outline:FP_R']);
  });

  it('after a failed edit the fit side stays behind, so the next edit goes whole', () => {
    const { clock, transport, link, shirt, heard } = setup();
    const released = movePoint(shirt, 'SL_R', 10, 0.01, 0);
    link.commit(released);
    transport.answer({ revision: 1, state: 'failed', reason: 'diverged' });
    expect(heard).toEqual(['failed r1']);
    expect(fitScreenState(link.status() ?? { state: 'needs-sync' })).toBe('needs-rebuild');
    // The failed edit is not sent again on its own: it would fail the same way.
    clock.advance(1000);
    expect(transport.sent.map(summary)).toEqual(['commit r1 b0']);

    // A drag after it: the committed state goes whole first, then the dragged state on top.
    const dragged = movePoint(released, 'SL_R', 10, 0.01, 0);
    link.preview(dragged);
    expect(transport.sent.map(summary).slice(1)).toEqual(['commit r2 b2', 'preview r3 b2']);
    expect(outlineOf(transport.sent[1], 'SL_R')).toEqual(outlineOf(transport.sent[0], 'SL_R'));
    expect(changed(transport.sent[2])).toEqual(['outline:SL_R']);

    // A failed preview is lost the same way: the release after it goes whole.
    transport.answer({ revision: 3, state: 'failed', reason: 'seam-gap-grew' });
    link.commit(dragged);
    expect(transport.sent.map(summary).slice(3)).toEqual(['commit r4 b4']);
    expect(outlineOf(transport.sent[3], 'SL_R')).toEqual(outlineOf(transport.sent[2], 'SL_R'));

    // Back on track: a diff again.
    link.commit(movePoint(dragged, 'SL_R', 10, 0.01, 0));
    expect(transport.sent.map(summary).slice(4)).toEqual(['commit r5 b4']);
  });

  it('stops calling a subscriber after it unsubscribes, and survives one that throws', () => {
    const { transport, link, shirt, heard } = setup();
    link.commit(movePoint(shirt, 'SL_R', 10, 0.01, 0));
    const late: string[] = [];
    const off = link.onStatus((status) => late.push(status.state));
    link.onStatus(() => {
      throw new Error('subscriber bug');
    });
    const rethrown: unknown[] = [];
    const spy = vi.spyOn(globalThis, 'queueMicrotask').mockImplementation((task) => {
      try {
        task();
      } catch (error) {
        rethrown.push(error);
      }
    });
    try {
      transport.answer({ revision: 1, state: 'settling' });
      off();
      transport.answer({ revision: 1, state: 'settled' });
    } finally {
      spy.mockRestore();
    }
    expect(heard).toEqual(['settling r1', 'settled r1']);
    expect(late).toEqual(['settling']);
    expect(rethrown).toHaveLength(2);
  });
});
