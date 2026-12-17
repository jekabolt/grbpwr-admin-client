import { describe, expect, it } from 'vitest';
import { goldenShirt, movePoint, withPanel } from './garment-edit.test-fixture';
import {
  fitScreenState,
  garmentKey,
  isFitStatus,
  isFullResend,
  type Change,
  type FitState,
  type GarmentEdit,
} from './protocol';
import {
  NO_CHANGED_KEYS,
  changedKeys,
  changesSince,
  classifySeamChanges,
  diffGarmentSnapshots,
  fullResendChanges,
  garmentSnapshotProblem,
  mergeGarmentEdits,
  type GarmentSeamSnapshot,
  type GarmentSnapshot,
} from './snapshot';

function signedArea(outline: readonly (readonly [number, number])[]) {
  let twice = 0;
  outline.forEach(([x0, y0], index) => {
    const [x1, y1] = outline[(index + 1) % outline.length];
    twice += x0 * y1 - x1 * y0;
  });
  return twice / 2;
}

describe('golden shirt fixture', () => {
  const shirt = goldenShirt();

  it('is the 9-panel M shirt, valid, in metres, counter-clockwise, loop not closed twice', () => {
    expect(shirt.panels.map(({ id }) => id)).toEqual([
      'BP',
      'FP_R',
      'SL_R',
      'SL_L',
      'BP_1',
      'CLR_3',
      'FP_L',
      'BP_2',
      'CLR_4',
    ]);
    expect(shirt.seams).toHaveLength(20);
    expect(shirt.closures).toHaveLength(6);
    expect(garmentSnapshotProblem(shirt)).toBeNull();
    for (const panel of shirt.panels) {
      expect(signedArea(panel.outline)).toBeGreaterThan(0);
      for (const [x, y] of panel.outline) {
        expect(Math.abs(x)).toBeLessThan(2);
        expect(Math.abs(y)).toBeLessThan(2);
      }
    }
    // Sleeve area 0.128 m² — a millimetre-scaled outline would be a million times larger.
    const sleeve = shirt.panels.find(({ id }) => id === 'SL_R');
    expect(signedArea(sleeve!.outline)).toBeCloseTo(0.128, 3);
  });
});

describe('diffGarmentSnapshots', () => {
  const shirt = goldenShirt();

  it('moving one sleeve point gives one outline change of that panel only, same order', () => {
    const next = movePoint(shirt, 'SL_R', 10, 0.004, -0.0025);
    const changes = diffGarmentSnapshots(shirt, next);
    expect(changes).toHaveLength(1);
    const [change] = changes;
    expect(change.kind).toBe('outline');
    if (change.kind !== 'outline') return;
    expect(change.panel).toBe('SL_R');
    const sleeve = next.panels.find(({ id }) => id === 'SL_R')!;
    expect(change.outline).toEqual(sleeve.outline.map(([x, y]) => [x, y]));
    expect(change.outline[0]).toEqual([...sleeve.outline[0]]);
    expect(change.outline[10][0] - shirt.panels[2].outline[10][0]).toBeCloseTo(0.004, 9);
  });

  it('sends nothing when no contour, fabric or structure changed', () => {
    expect(diffGarmentSnapshots(shirt, goldenShirt())).toEqual([]);
    // Noise far below a micron (a re-read of the same millimetres) is not a change.
    expect(diffGarmentSnapshots(shirt, movePoint(shirt, 'BP', 3, 2e-7, 0))).toEqual([]);
    // Neither is a different listing order of seams.
    expect(diffGarmentSnapshots(shirt, { ...shirt, seams: [...shirt.seams].reverse() })).toEqual(
      [],
    );
  });

  it('a new point on the outline is an outline change, not structure', () => {
    const next = withPanel(shirt, 'BP_1', (panel) => ({
      ...panel,
      outline: [...panel.outline.slice(0, 5), [0.01, -0.36], ...panel.outline.slice(5)],
    }));
    expect(diffGarmentSnapshots(shirt, next).map((change) => change.kind)).toEqual(['outline']);
  });

  it('fabric of one panel', () => {
    const next = withPanel(shirt, 'CLR_3', (panel) => ({ ...panel, fabric: 'cotton-poplin' }));
    expect(diffGarmentSnapshots(shirt, next)).toEqual([
      { kind: 'fabric', panel: 'CLR_3', fabric: 'cotton-poplin' },
    ]);
  });

  it('the whole garment into one fabric is a single * change', () => {
    const next = { ...shirt, panels: shirt.panels.map((panel) => ({ ...panel, fabric: 'denim' })) };
    expect(diffGarmentSnapshots(shirt, next)).toEqual([
      { kind: 'fabric', panel: '*', fabric: 'denim' },
    ]);
  });

  it('outline and fabric of the same panel give both changes, outline first', () => {
    const next = withPanel(movePoint(shirt, 'FP_L', 0, 0.001, 0), 'FP_L', (panel) => ({
      ...panel,
      fabric: 'linen',
    }));
    expect(diffGarmentSnapshots(shirt, next).map((change) => change.kind)).toEqual([
      'outline',
      'fabric',
    ]);
  });

  it('an added panel is structure: panel, and nothing else is sent', () => {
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
    const next = movePoint({ ...shirt, panels: [...shirt.panels, pocket] }, 'SL_R', 0, 0.01, 0);
    expect(diffGarmentSnapshots(shirt, next)).toEqual([{ kind: 'structure', reason: 'panel' }]);
  });

  it('a removed panel, a new seam, a dart and a closure, in a fixed order', () => {
    const next: GarmentSnapshot = {
      panels: shirt.panels.filter(({ id }) => id !== 'CLR_4'),
      seams: [...shirt.seams, { key: 'pocket-seam' }],
      darts: ['back-dart'],
      closures: shirt.closures.slice(1),
    };
    expect(diffGarmentSnapshots(shirt, next)).toEqual([
      { kind: 'structure', reason: 'panel' },
      { kind: 'structure', reason: 'seam' },
      { kind: 'structure', reason: 'dart' },
      { kind: 'structure', reason: 'closure' },
    ]);
  });

  it('returns fresh arrays: mutating a change does not touch the snapshot', () => {
    const next = movePoint(shirt, 'SL_L', 1, 0.002, 0);
    const [change] = diffGarmentSnapshots(shirt, next);
    if (change.kind !== 'outline') throw new Error('expected outline');
    change.outline[1][0] = 99;
    expect(next.panels[3].outline[1][0]).not.toBe(99);
  });
});

describe('classifySeamChanges: what a seam change costs the live solver', () => {
  const shirt = goldenShirt();
  const [first, second, third] = shirt.seams;
  const none = { added: [], removed: [], restitched: [], retuned: [] };
  const withSeam = (key: string, change: Partial<GarmentSeamSnapshot>): GarmentSnapshot => ({
    ...shirt,
    seams: shirt.seams.map((seam) => (seam.key === key ? { ...seam, ...change } : seam)),
  });

  it('gives every golden seam its own stitch fingerprint', () => {
    expect(new Set(shirt.seams.map(({ stitch }) => stitch)).size).toBe(20);
  });

  it('weight or stiffness only: re-tuned, nothing re-stitched', () => {
    expect(classifySeamChanges(shirt, withSeam(first.key, { tuning: 'stiffness-2x' }))).toEqual({
      ...none,
      retuned: [first.key],
    });
  });

  it('other points sewn together: re-stitched, also when re-tuned at once', () => {
    const next = withSeam(second.key, { stitch: 'other-pairs', tuning: 'weight-0.5' });
    expect(classifySeamChanges(shirt, next)).toEqual({ ...none, restitched: [second.key] });
  });

  it('added and removed seams; listing order does not count', () => {
    const next: GarmentSnapshot = {
      ...shirt,
      seams: [
        ...shirt.seams.filter(({ key }) => key !== third.key),
        { key: 'pocket-seam', stitch: 'p' },
      ].reverse(),
    };
    expect(classifySeamChanges(shirt, next)).toEqual({
      ...none,
      added: ['pocket-seam'],
      removed: [third.key],
    });
    expect(classifySeamChanges(shirt, { ...shirt, seams: [...shirt.seams].reverse() })).toEqual(
      none,
    );
  });

  it('section 4 v2: a re-tune goes as seam-params, re-stitching as structure', () => {
    expect(diffGarmentSnapshots(shirt, withSeam(first.key, { tuning: 'stiffness-2x' }))).toEqual([
      { kind: 'seam-params', seam: first.key },
    ]);
    expect(diffGarmentSnapshots(shirt, withSeam(first.key, { stitch: 'other-pairs' }))).toEqual([
      { kind: 'structure', reason: 'seam' },
    ]);
  });

  it('seam-params come after outlines; any re-stitch in the same edit makes it structure only', () => {
    const retuned = withSeam(first.key, { tuning: 'weight-0.5' });
    expect(diffGarmentSnapshots(shirt, movePoint(retuned, 'SL_R', 10, 0.01, 0))).toEqual([
      expect.objectContaining({ kind: 'outline', panel: 'SL_R' }),
      { kind: 'seam-params', seam: first.key },
    ]);
    const both: GarmentSnapshot = {
      ...retuned,
      seams: retuned.seams.map((seam) =>
        seam.key === second.key ? { ...seam, stitch: 'other-pairs' } : seam,
      ),
    };
    expect(diffGarmentSnapshots(shirt, both)).toEqual([{ kind: 'structure', reason: 'seam' }]);
  });
});

describe('changesSince: what a message carries after previews (rule 13)', () => {
  const shirt = goldenShirt();
  const kinds = (changes: Change[]) =>
    changes.map((change) =>
      change.kind === 'structure'
        ? `structure:${change.reason}`
        : change.kind === 'seam-params'
          ? `seam-params:${change.seam}`
          : `${change.kind}:${change.panel}`,
    );

  it('with nothing touched is the plain diff', () => {
    const next = movePoint(shirt, 'SL_R', 10, 0.01, 0);
    expect(changesSince(shirt, next, NO_CHANGED_KEYS)).toEqual(diffGarmentSnapshots(shirt, next));
  });

  it('repeats every touched key at its newest value, also one back where it started', () => {
    const touched = changedKeys(
      [
        { kind: 'outline', panel: 'BP', outline: [] },
        { kind: 'fabric', panel: '*', fabric: 'denim-12oz' },
        { kind: 'seam-params', seam: shirt.seams[3].key },
      ],
      shirt,
    );
    expect(touched.fabrics.size).toBe(9);
    const next = movePoint(shirt, 'FP_R', 7, 0.003, 0);
    const changes = changesSince(shirt, next, touched);
    expect(kinds(changes)).toEqual([
      'outline:BP',
      'outline:FP_R',
      ...shirt.panels.map(({ id }) => `fabric:${id}`),
      `seam-params:${shirt.seams[3].key}`,
    ]);
    const bp = changes[0];
    expect(bp.kind === 'outline' && bp.outline).toEqual(shirt.panels[0].outline);
  });

  it('keeps a * fabric whole and lets structure stand alone', () => {
    const touched = changedKeys([{ kind: 'outline', panel: 'BP', outline: [] }], shirt);
    const denim = {
      ...shirt,
      panels: shirt.panels.map((panel) => ({ ...panel, fabric: 'denim-12oz' })),
    };
    expect(kinds(changesSince(shirt, denim, touched))).toEqual(['outline:BP', 'fabric:*']);
    const added = { ...shirt, panels: [...shirt.panels, { ...shirt.panels[0], id: 'POCKET' }] };
    expect(kinds(changesSince(shirt, added, touched))).toEqual(['structure:panel']);
  });
});

describe('garmentKey and full resend (rules 12, 14)', () => {
  it('puts the size into the garment key', () => {
    expect(garmentKey('shirt-golden', 'M')).toBe('shirt-golden@M');
    expect(garmentKey('shirt-golden', 'L')).not.toBe(garmentKey('shirt-golden', 'M'));
    expect(() => garmentKey('', 'M')).toThrow(TypeError);
    expect(() => garmentKey('shirt-golden', '')).toThrow(TypeError);
  });

  it('a full resend is base === revision at the commit phase', () => {
    expect(isFullResend({ revision: 4, base: 4, phase: 'commit' })).toBe(true);
    expect(isFullResend({ revision: 4, base: 4, phase: 'preview' })).toBe(false);
    expect(isFullResend({ revision: 4, base: 3, phase: 'commit' })).toBe(false);
  });
});

describe('fullResendChanges', () => {
  it('is every panel outline, then every panel fabric, then every seam', () => {
    const shirt = goldenShirt();
    const changes = fullResendChanges(shirt);
    expect(changes).toHaveLength(9 + 9 + 20);
    expect(changes.slice(0, 9).map((change) => change.kind === 'outline' && change.panel)).toEqual(
      shirt.panels.map(({ id }) => id),
    );
    expect(changes.slice(9, 18).every((change) => change.kind === 'fabric')).toBe(true);
    expect(changes.slice(18)).toEqual(
      shirt.seams.map(({ key }) => ({ kind: 'seam-params', seam: key })),
    );
  });
});

describe('garmentSnapshotProblem', () => {
  const shirt = goldenShirt();
  it.each([
    ['twice', { ...shirt, panels: [...shirt.panels, shirt.panels[0]] }],
    [
      'repeats its first point',
      withPanel(shirt, 'BP', (panel) => ({
        ...panel,
        outline: [...panel.outline, panel.outline[0]],
      })),
    ],
    ['non-finite', movePoint(shirt, 'BP', 3, Number.NaN, 0)],
    ['other than "*"', withPanel(shirt, 'BP', (panel) => ({ ...panel, id: '*' }))],
    ['no fabric', withPanel(shirt, 'BP', (panel) => ({ ...panel, fabric: '' }))],
    ['fewer than 3', withPanel(shirt, 'BP', (panel) => ({ ...panel, outline: [[0, 0]] }))],
    ['seam key', { ...shirt, seams: [{ key: '' }] }],
    ['appears twice', { ...shirt, seams: [shirt.seams[0], { ...shirt.seams[0], tuning: 'x' }] }],
  ])('rejects: %s', (fragment, snapshot: GarmentSnapshot) => {
    expect(garmentSnapshotProblem(snapshot)).toContain(fragment);
  });
});

describe('mergeGarmentEdits (fit side, rule 1 + rule 2)', () => {
  const base = { type: 'garment-edit', garment: 'shirt-m' } as const;
  const outline = (panel: string, x: number): Change => ({
    kind: 'outline',
    panel,
    outline: [
      [x, 0],
      [1, 0],
      [1, 1],
    ],
  });
  const older: GarmentEdit = {
    ...base,
    revision: 5,
    base: 4,
    phase: 'preview',
    changes: [
      outline('SL_R', 0.1),
      outline('SL_L', 0.2),
      { kind: 'fabric', panel: '*', fabric: 'a' },
    ],
  };

  it('folds a waiting preview into the next edit; newer outline wins, base is the older one', () => {
    const newer: GarmentEdit = {
      ...base,
      revision: 6,
      base: 5,
      phase: 'commit',
      changes: [outline('SL_R', 0.3), { kind: 'fabric', panel: 'BP', fabric: 'b' }],
    };
    expect(mergeGarmentEdits(older, newer)).toEqual({
      ...base,
      revision: 6,
      base: 4,
      phase: 'commit',
      changes: [
        outline('SL_R', 0.3),
        outline('SL_L', 0.2),
        { kind: 'fabric', panel: '*', fabric: 'a' },
        { kind: 'fabric', panel: 'BP', fabric: 'b' },
      ],
    });
  });

  it('a later * fabric replaces earlier fabric changes', () => {
    const newer: GarmentEdit = {
      ...base,
      revision: 6,
      base: 5,
      phase: 'preview',
      changes: [{ kind: 'fabric', panel: '*', fabric: 'c' }],
    };
    expect(mergeGarmentEdits(older, newer)?.changes.filter((c) => c.kind === 'fabric')).toEqual([
      { kind: 'fabric', panel: '*', fabric: 'c' },
    ]);
  });

  it('names a re-tuned seam once', () => {
    const tuned = (seam: string): Change => ({ kind: 'seam-params', seam });
    const first: GarmentEdit = { ...older, changes: [tuned('s1'), tuned('s2')] };
    const newer: GarmentEdit = {
      ...base,
      revision: 6,
      base: 5,
      phase: 'commit',
      changes: [outline('SL_R', 0.3), tuned('s2'), tuned('s3')],
    };
    expect(mergeGarmentEdits(first, newer)?.changes).toEqual([
      outline('SL_R', 0.3),
      tuned('s1'),
      tuned('s2'),
      tuned('s3'),
    ]);
  });

  it('structure in either keeps only structure', () => {
    const newer: GarmentEdit = {
      ...base,
      revision: 6,
      base: 5,
      phase: 'commit',
      changes: [{ kind: 'structure', reason: 'seam' }],
    };
    expect(mergeGarmentEdits(older, newer)?.changes).toEqual([
      { kind: 'structure', reason: 'seam' },
    ]);
  });

  it('refuses an older commit, a broken chain and another garment; a full resend wins alone', () => {
    const newer: GarmentEdit = { ...base, revision: 6, base: 5, phase: 'preview', changes: [] };
    expect(mergeGarmentEdits({ ...older, phase: 'commit' }, newer)).toBeNull();
    expect(mergeGarmentEdits(older, { ...newer, base: 3 })).toBeNull();
    expect(mergeGarmentEdits(older, { ...newer, garment: 'other' })).toBeNull();
    const resend: GarmentEdit = { ...newer, base: 6, phase: 'commit' };
    expect(mergeGarmentEdits(older, resend)).toBe(resend);
  });
});

describe('isFitStatus (section 4 v2)', () => {
  const check = {
    seamGapMaxMm: 1.4,
    edgeLengthErrorPct: 0.6,
    lastMotionMm: 0.02,
    easedSeams: [{ seam: 'sleeve-cap', easeMm: 12 }],
    baseline: { seamGapMaxMm: 1.1, edgeLengthErrorPct: 0.5 },
  };
  const ok = {
    type: 'fit-status',
    garment: 'shirt-m',
    revision: 3,
    state: 'settled',
    path: 'same-mesh',
    ms: 812,
    check,
  };

  it('accepts the section 4 shape and rejects anything else', () => {
    expect(isFitStatus(ok)).toBe(true);
    expect(isFitStatus({ ...ok, check: { ...check, easedSeams: [], baseline: undefined } })).toBe(
      true,
    );
    expect(isFitStatus({ ...ok, state: 'done' })).toBe(false);
    expect(isFitStatus({ ...ok, path: 'gpu' })).toBe(false);
    expect(isFitStatus({ ...ok, revision: -1 })).toBe(false);
    expect(isFitStatus({ ...ok, revision: 1.5 })).toBe(false);
    expect(isFitStatus({ ...ok, check: { ...check, seamGapMaxMm: 'x' } })).toBe(false);
    expect(isFitStatus({ ...ok, type: 'garment-edit' })).toBe(false);
    expect(isFitStatus(null)).toBe(false);
  });

  it('checks the v2 measures: last motion, eased seams, baseline', () => {
    expect(isFitStatus({ ...ok, check: { ...check, lastMotionMm: undefined } })).toBe(false);
    expect(isFitStatus({ ...ok, check: { ...check, easedSeams: [{ seam: '', easeMm: 1 }] } })).toBe(
      false,
    );
    expect(isFitStatus({ ...ok, check: { ...check, easedSeams: {} } })).toBe(false);
    expect(isFitStatus({ ...ok, check: { ...check, baseline: { seamGapMaxMm: 1 } } })).toBe(false);
  });

  it('takes a reason only with its state: step limit while settling, unhealthy with failed', () => {
    const settling = { ...ok, state: 'settling', reason: 'step-limit' };
    expect(isFitStatus(settling)).toBe(true);
    for (const reason of ['diverged', 'non-finite', 'seam-gap-grew']) {
      expect(isFitStatus({ ...ok, state: 'failed', reason, check: undefined })).toBe(true);
      expect(isFitStatus({ ...settling, reason })).toBe(false);
    }
    expect(isFitStatus({ ...settling, state: 'failed' })).toBe(false);
    expect(isFitStatus({ ...settling, state: 'settled' })).toBe(false);
    expect(isFitStatus({ ...settling, reason: 'slow' })).toBe(false);
  });
});

describe('fitScreenState', () => {
  it('folds seven states into the four the screen shows', () => {
    const states: FitState[] = [
      'queued',
      'remeshing',
      'settling',
      'settled',
      'needs-sync',
      'needs-rebuild',
      'failed',
    ];
    expect(states.map((state) => fitScreenState({ state }))).toEqual([
      'settling',
      'settling',
      'settling',
      'settled',
      'needs-sync',
      'needs-rebuild',
      'needs-rebuild',
    ]);
  });
});
