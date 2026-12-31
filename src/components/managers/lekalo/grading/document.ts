import { z } from 'zod';
import { ruleCatalogSchema } from './rule-catalog';
import { seamMatchSchema } from './seam-registration';
import { heightGridSchema } from './height-grid';
import { facingRow } from './facing-params';
import { allowanceArtwork } from './allowance-stations';
import { heightArtwork, heightArtworkSchema } from './height-artwork';
import { allowanceRule, gradedSewing, resolveAllowance } from './allowance-rule';
import { dependencySchema, dependencyOrder, checkDependencyMembers } from './dependency-graph';
import type { ShirtFixture, ShirtPoint } from '../fixture';
import type { WorkspacePatternGeometry } from '../workspace-pieces';

const name = z.string().min(1);
const point = z.object({ x: z.number().finite(), y: z.number().finite() });
const outline = z.array(point).min(3);
const dartGrade = z.object({
  id: name,
  kind: z.enum(['edge', 'fish-eye']),
  width: z.number().finite().min(2),
  length: z.number().finite().min(10),
  angle: z.number().finite(),
  toward: z.enum(['start', 'end']),
  widest: z.number().min(0.1).max(0.9),
  profile: z.enum(['straight', 'rounded']),
});
const internalShape = z.object({
  allowance: z
    .object({
      variant: z.enum(['single-turn-hem', 'cut-on-facing']),
      cut: z.tuple([point, point]),
      sewing: z.tuple([point, point]),
    })
    .optional(),
  group: z
    .array(z.object({ index: z.number().int().nonnegative(), points: z.array(point).min(2) }))
    .min(3)
    .max(5)
    .optional(),
  points: z.array(point).min(2),
  closed: z.boolean(),
  label: z.string().optional(),
  quadratic: z.tuple([point, point, point]).optional(),
});
const shapeTransform = z.object({
  pivot: z.enum(['center', 'first', 'last']),
  angle: z.number().finite(),
  x: z.number().finite().positive(),
  y: z.number().finite().positive(),
});
const markRef = z.object({
  seamSourceAt: point.optional(),
  notchGroup: z
    .object({
      id: name,
      shape: z.enum(['v', 'double', 'triple']),
      strokes: z
        .array(
          z.object({
            index: z.number().int().nonnegative(),
            segment: z.tuple([point, point]),
            seamSourceAt: point.optional(),
            markId: name.optional(),
          }),
        )
        .min(2)
        .max(3),
    })
    .optional(),
  index: z.number().int().nonnegative(),
  at: point,
  segment: z.tuple([point, point]).optional(),
  markId: name.optional(),
  fixedMouth: z.literal(true).optional(),
  form: name.optional(),
  diameter: z.number().finite().nonnegative().optional(),
  line: internalShape.optional(),
});
const markRule = z.object({
  pleat: z
    .object({
      span: z.number().finite().positive(),
      angle: z.number().finite(),
      extend: z.boolean(),
    })
    .optional(),
  dart: dartGrade.optional(),
  kind: z.enum(['notches', 'drills', 'internal']),
  shape: shapeTransform.optional(),
  size: name,
  from: markRef,
  // Only an explicitly witnessed destination may replace an imported mark.
  replace: markRef.optional(),
  placement: z.discriminatedUnion('mode', [
    z.object({
      mode: z.literal('guides'),
      start: name,
      end: name,
      shoulder: name,
      origin: z.enum(['neck', 'tip']),
      across: z.number().finite().min(-1000).max(1000),
      down: z.number().finite().min(-10000).max(10000),
    }),
    z.object({ mode: z.literal('xy'), offset: point }),
    z.object({ mode: z.literal('point'), start: name, offset: point }),
    z.object({
      mode: z.literal('path'),
      start: name,
      end: name,
      clockwise: z.boolean(),
      measure: z.enum(['fraction', 'start', 'end']),
      value: z.number().finite().nonnegative(),
    }),
  ]),
});
export type MarkRule = z.infer<typeof markRule>;
const sideLimit = z.object({ fraction: z.number().min(0).max(1), pin: z.boolean() });
const curveInfluence = z.object({
  before: sideLimit,
  after: sideLimit,
  profile: z.enum(['smooth', 'linear', 'soft']),
  clockwise: z.boolean(),
});
export type CurveInfluence = z.infer<typeof curveInfluence>;
const unique = (values: string[]) => new Set(values).size === values.length;

// An index is local to ONE measured ring. The position is a witness against
// accidental reuse after a contour edit. Only an explicit copy has lineage.
const link = z.object({
  size: name,
  index: z.number().int().nonnegative(),
  at: point,
  vertexId: name.optional(),
  source: z.enum(['created', 'exact', 'derived', 'fitted', 'confirmed']),
  ruleId: name.optional(),
  exception: z.boolean().optional(),
});
export const gradeFusingRule = z
  .object({
    article: z.string().trim().min(1).max(80),
    stock: z.string().optional(),
    shape: z.enum(['whole', 'strip', 'zone']),
    insetMm: z.number().min(0).max(100),
    net: z.boolean(),
    widthMm: z.number().min(1).max(100).optional(),
  })
  .refine(
    (r) => (r.shape === 'strip') === (r.widthMm !== undefined) && (!r.net || r.insetMm === 0),
    'Review the fusing width and inset.',
  );
const row = z.object({
  size: name,
  facing: facingRow.optional(),
  allowance: allowanceRule.optional(),
  heightArtwork: heightArtworkSchema.optional(),
  fusing: gradeFusingRule.optional(),
  sourceSize: name.optional(),
  splits: z
    .array(z.object({ id: name, index: z.number().int().nonnegative(), t: z.number().gt(0).lt(1) }))
    .optional(),
  derived: z.object({ from: name, to: name, fraction: z.number().finite() }).optional(),
  lineage: z.array(name).min(3).refine(unique).optional(),
  original: outline.optional(),
  // Latest reviewed supplier coordinates, in desk order. Keep the first
  // original intact for fitting and the untouched DXF in the project.
  revision: z
    .object({
      file: name,
      digest: z.string().regex(/^[0-9a-f]{64}$/),
      source: z.enum(['rul', 'contour']),
      // Supplier numbers are version-specific. The imported anchor links
      // still describe the untouched DXF and RUL inside the project.
      reassignments: z.array(z.object({ point: name, original: name, incoming: name })).optional(),
      registration: z
        .object({
          block: name,
          size: z.string(),
          mmPerUnit: z.number().positive().finite(),
          offset: point,
          matches: z.array(
            z.object({
              index: z.number().int().nonnegative(),
              at: point,
              fileAt: point,
              manual: z.boolean(),
            }),
          ),
        })
        .optional(),
      fit: z
        .object({
          mm: z.number().nonnegative().finite(),
          peak: z.number().int().nonnegative(),
          vertices: z.number().int().min(3),
        })
        .optional(),
      outline,
    })
    .optional(),
  // Authored pieces use WorkspacePatternPiece.grades. Only imported pieces
  // require a workspace overlay so the original DXF remains untouched.
  override: outline.optional(),
});
const printPlacement = z.object({
  widthMm: z.number().positive().finite(),
  heightMm: z.number().positive().finite(),
  xMm: z.number().finite(),
  yMm: z.number().finite(),
  rotationDeg: z.number().finite(),
  flipX: z.boolean(),
  flipY: z.boolean(),
  repeat: z.boolean(),
});
export const gradePrintSchema = z.object({
  size: name,
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  original: printPlacement,
  placement: printPlacement,
  anchor: name.optional(),
});
export type GradePrint = z.infer<typeof gradePrintSchema>;

export const gradeSheetSchema = z
  .object({
    pieceId: name,
    base: name,
    // Grading zero can move independently of the size on the 2D desk.
    projectSize: name.optional(),
    sizes: z.array(name).min(1).refine(unique),
    heightGrid: heightGridSchema.optional(),
    locked: z.array(name).refine(unique),
    breaksBefore: z.array(name).refine(unique).optional(),
    heightBreaksBefore: z.array(name).refine(unique).optional(),
    group: z.string().trim().min(1).max(64).optional(),
    // Fixed components reference their physical outline, never an edited
    // copy. Empty group slots stay missing until a constructor fills them.
    constant: z.object({ missing: z.array(name).refine(unique) }).optional(),
    sharedCuts: z
      .array(z.object({ peer: name, size: name, proof: z.string().regex(/^[0-9a-f]{64}$/) }))
      .optional(),
    omitted: z.array(name).refine(unique).optional(),
    // Virtual stations subdivide straight segments in the grading view only.
    // The base pattern and its seam vertex identifiers stay untouched.
    stations: z
      .array(
        z.object({
          id: name,
          start: name,
          end: name,
          t: z.number().finite().gt(0).lt(1),
        }),
      )
      .optional(),
    anchors: z.array(
      z.object({ id: name, links: z.array(link).min(1), influence: curveInfluence.optional() }),
    ),
    marks: z.array(markRule).optional(),
    prints: z.array(gradePrintSchema).optional(),
    rows: z.array(row),
  })
  .superRefine((sheet, ctx) => {
    const { base, sizes, locked, anchors, rows } = sheet;
    const known = new Set(sizes);
    const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
    if (sheet.heightGrid?.cells.some((c) => !known.has(c.key) || !known.has(c.size)))
      invalid('Review missing size and height assignments.');
    const sources = rows.flatMap((r) => (r.sourceSize ? [r.sourceSize] : []));
    const marks = sheet.marks ?? [];
    const physical = sheet.projectSize ?? base;
    for (const { revision } of rows) {
      const bindings = revision?.reassignments;
      if (
        bindings &&
        (revision.source !== 'rul' ||
          !unique(bindings.map((a) => a.point)) ||
          bindings.some((a) => a.original === a.incoming))
      )
        invalid('Invalid supplier rule assignments.');
    }
    const prints = sheet.prints ?? [];
    if (!unique(prints.map((p) => p.size))) invalid('Repeated print assignment.');
    for (const p of prints) {
      if (sheet.constant || !known.has(p.size) || p.size === physical)
        invalid('Invalid graphic size.');
      if (
        p.anchor &&
        ![p.size, physical].every((s) =>
          anchors.find((a) => a.id === p.anchor)?.links.some((l) => l.size === s),
        )
      )
        invalid('Missing graphic anchor.');
    }
    if (
      !unique(marks.map((m) => JSON.stringify([m.size, m.kind, m.from.index]))) ||
      !unique(
        marks.flatMap((m) =>
          m.replace ? [JSON.stringify([m.size, m.kind, m.replace.index])] : [],
        ),
      )
    )
      invalid('Repeated mark assignment.');
    for (const m of marks) {
      for (const ref of [m.from, m.replace]) {
        if (!ref) continue;
        const bundle = ref.notchGroup;
        if ((bundle || ref.seamSourceAt) && m.kind !== 'notches') invalid('Invalid notch type.');
        if (
          bundle &&
          (bundle.strokes.length !== (bundle.shape === 'triple' ? 3 : 2) ||
            bundle.strokes.some((s, i) => s.index !== ref.index + i))
        )
          invalid('Invalid notch group.');
      }
      if (m.replace && m.from.notchGroup?.shape !== m.replace.notchGroup?.shape)
        invalid('Notch types must match.');
      if (
        !!m.from.line?.group !== !!m.pleat ||
        (m.pleat &&
          (m.dart ||
            m.shape ||
            m.placement.mode === 'path' ||
            m.from.line?.group?.[0]?.index !== m.from.index))
      )
        invalid('Invalid pleat assignment.');
      if (
        m.dart &&
        (m.kind !== 'internal' ||
          m.dart.id !== m.from.markId ||
          m.shape ||
          (m.dart.kind === 'edge') !== (m.placement.mode === 'path'))
      )
        invalid('Invalid dart assignment.');
      if (
        m.from.fixedMouth &&
        (m.dart?.kind !== 'edge' ||
          m.placement.mode !== 'path' ||
          m.placement.measure !== 'fraction' ||
          m.placement.value !== 0.5 ||
          m.from.line?.points.length !== 3)
      )
        invalid('Invalid fixed dart opening.');
      if (
        m.kind === 'internal'
          ? !m.from.line || (m.replace && !m.replace.line)
          : !!(m.from.line || m.shape || m.replace?.line)
      )
        invalid('Invalid internal line reference.');
      if (m.from.line?.closed && m.from.line.points.length < 3) invalid('Incomplete closed line.');
      if (sheet.constant || !known.has(m.size) || m.size === (sheet.projectSize ?? base))
        invalid('Invalid mark size.');
      const p = m.placement;
      if (m.from.line?.allowance || m.replace?.line?.allowance) {
        if (
          !m.from.line?.allowance ||
          m.from.line.closed ||
          m.from.line.quadratic ||
          m.dart ||
          m.pleat ||
          m.shape ||
          p.mode !== 'path' ||
          p.measure !== 'fraction' ||
          p.value !== 0.5 ||
          (m.replace && m.from.line.allowance.variant !== m.replace.line?.allowance?.variant)
        )
          invalid('Invalid turn allowance.');
      }
      if (p.mode === 'path' && (p.start === p.end || (p.measure === 'fraction' && p.value > 1)))
        invalid('Invalid mark interval.');
      if (p.mode === 'guides') {
        const ids = [p.start, p.end, p.shoulder];
        if (m.kind !== 'internal' || m.dart || m.pleat || !unique(ids))
          invalid('Invalid guide assignment.');
        for (const id of ids) {
          const anchor = anchors.find((a) => a.id === id);
          for (const size of [sheet.projectSize ?? base, m.size]) {
            if (!anchor?.links.some((l) => l.size === size && l.source !== 'fitted'))
              invalid('Match the front cut and shoulder in ' + size + '.');
          }
        }
        continue;
      }
      for (const id of p.mode === 'xy' ? [] : p.mode === 'point' ? [p.start] : [p.start, p.end]) {
        if (!anchors.find((a) => a.id === id)?.links.some((l) => l.size === m.size))
          invalid('Missing mark anchor.');
      }
    }
    if (
      sheet.constant &&
      (!sheet.group ||
        anchors.length ||
        rows.length ||
        locked.length ||
        sheet.stations?.length ||
        sheet.omitted?.length ||
        sheet.constant.missing.some(
          (s) => !known.has(s) || s === base || s === (sheet.projectSize ?? base),
        ))
    )
      invalid('Invalid fixed-size assignment.');
    if (sheet.breaksBefore?.some((s) => !known.has(s))) invalid('Unknown step break.');
    if (sheet.heightBreaksBefore?.some((s) => !sheet.heightGrid || !known.has(s)))
      invalid('Unknown height break.');
    if (
      !unique(sources) ||
      sources.some((s) => !sheet.omitted?.includes(s)) ||
      sheet.omitted?.some((s) => known.has(s))
    )
      invalid('Review renamed and removed sizes.');
    if (sheet.stations && !unique(sheet.stations.map((s) => s.id)))
      invalid('Duplicate grade station.');
    if (
      !known.has(base) ||
      !known.has(sheet.projectSize ?? base) ||
      locked.some((s) => !known.has(s) || s === base)
    )
      invalid('Invalid base or size protection.');
    if (!unique(anchors.map((a) => a.id)) || !unique(rows.map((r) => r.size)))
      invalid('Duplicate grade point or row.');
    for (const r of rows) {
      if (
        r.heightArtwork?.boundNotches &&
        (!r.allowance?.notchOrigins ||
          r.allowance.notchOrigins.length !== r.allowance.notchCuts?.length)
      )
        invalid('Review the notches copied with the height allowance.');
      if (
        !known.has(r.size) ||
        (r.heightArtwork && !sheet.heightGrid?.cells.some((cell) => cell.key === r.size)) ||
        (r.size === (sheet.projectSize ?? base) &&
          (r.override || r.sourceSize || r.lineage || r.facing || r.fusing || r.allowance)) ||
        (r.facing && r.allowance)
      )
        invalid('Invalid size overlay.');
      if (r.lineage && r.override && r.lineage.length !== r.override.length)
        invalid('Invalid vertex lineage.');
    }
    const occupied = new Map<string, Set<number>>();
    for (const a of anchors) {
      if (!unique(a.links.map((b) => b.size)) || !a.links.some((b) => b.size === base))
        invalid('Invalid point bindings.');
      for (const binding of a.links) {
        const used = occupied.get(binding.size) ?? new Set<number>();
        if (!known.has(binding.size) || used.has(binding.index))
          invalid('Ambiguous grade station.');
        used.add(binding.index);
        occupied.set(binding.size, used);
      }
    }
  });

const hardwareStation = z.object({
  pieceId: name,
  size: name,
  origin: point,
  offset: point,
  match: z
    .object({
      index: z.number().int().nonnegative(),
      at: point,
      diameter: z.number().finite().optional(),
      form: name.optional(),
    })
    .optional(),
});
const hardwareShape = z.object({
  diameter: z.number().min(3).max(60),
  length: z.number().min(1).max(100),
  angle: z.number().min(-360).max(360),
  hole: z.enum(['straight', 'keyhole', 'round-end', 'bound']),
});
export const gradeFastenerSchema = z
  .object({
    id: name,
    a: hardwareStation,
    b: hardwareStation,
    original: hardwareShape.extend({ under: z.number().nonnegative().finite() }),
    shape: hardwareShape,
  })
  .refine(
    (r) =>
      r.shape.length >= r.shape.diameter && (r.a.pieceId !== r.b.pieceId || r.a.size === r.b.size),
  );
export type GradeFastener = z.infer<typeof gradeFastenerSchema>;
export const gradingSchema = z
  .object({
    version: z.literal(1),
    sheets: z.array(gradeSheetSchema).refine((sheets) => unique(sheets.map((s) => s.pieceId))),
    library: ruleCatalogSchema.optional(),
    fasteners: z.array(gradeFastenerSchema).optional(),
    seamMatches: z
      .array(seamMatchSchema)
      .refine((entries) => unique(entries.map((r) => JSON.stringify([r.size, r.seam]))))
      .optional(),
    dependencies: z.array(dependencySchema).optional(),
  })
  .superRefine(({ sheets, fasteners, dependencies }, ctx) => {
    if (dependencies?.length || sheets.some((s) => s.rows.some((r) => r.facing))) {
      try {
        dependencyOrder(dependencies ?? [], [], [], sheets);
        checkDependencyMembers(sheets, dependencies ?? []);
      } catch (error) {
        ctx.addIssue({
          code: 'custom',
          message: error instanceof Error ? error.message : 'Invalid grade connection.',
        });
      }
    }
    const used = new Set<string>(),
      matches = new Set<string>();
    for (const f of fasteners ?? [])
      for (const side of ['a', 'b'] as const) {
        const { size, pieceId, match } = f[side];
        const member = sheets.find((s) => s.pieceId === pieceId);
        const key = JSON.stringify([f.id, side, pieceId, size]);
        const index = JSON.stringify([pieceId, size, match?.index]);
        if (
          !member ||
          member.constant ||
          !member.sizes.includes(size) ||
          size === (member.projectSize ?? member.base) ||
          used.has(key) ||
          (match &&
            (matches.has(index) ||
              member.marks?.some(
                (m) => m.size === size && m.kind === 'drills' && m.replace?.index === match.index,
              )))
        )
          ctx.addIssue({
            code: 'custom',
            message: 'Review the grade and the matching marks of both fastener sides.',
          });
        used.add(key);
        if (match) matches.add(index);
      }
  });
export type GradeSheet = z.infer<typeof gradeSheetSchema>;
export type GradeLink = z.infer<typeof link>;
export type GradeRow = z.infer<typeof row>;
export type GradingDocument = z.infer<typeof gradingSchema>;

// The working schemas also normalise transient editor objects. At the file
// boundary, silently stripping an unfamiliar rule would be irreversible.
function missingField(raw: unknown, saved: unknown): (number | string)[] | undefined {
  if (!raw || typeof raw !== 'object' || raw === saved) return;
  if (Array.isArray(raw) && Array.isArray(saved)) {
    for (let i = 0; i < raw.length; i++) {
      if (i >= saved.length) return [i];
      const path = missingField(raw[i], saved[i]);
      if (path) return [i, ...path];
    }
    return;
  }
  for (const key of Object.keys(raw)) {
    const child = (raw as Record<string, unknown>)[key];
    if (child === undefined) continue;
    if (!saved || typeof saved !== 'object' || !Object.hasOwn(saved, key)) return [key];
    const path = missingField(child, (saved as Record<string, unknown>)[key]);
    if (path) return [key, ...path];
  }
}

export const storedGradingSchema = z.unknown().transform((raw, ctx) => {
  const parsed = gradingSchema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues)
      ctx.addIssue({ code: 'custom', path: issue.path, message: issue.message });
    return z.NEVER;
  }
  const path = missingField(raw, parsed.data);
  if (path) {
    ctx.addIssue({
      code: 'custom',
      path,
      message: 'Unsupported grading data. Open this project in the version that saved it.',
    });
    return z.NEVER;
  }
  return parsed.data;
});

// Shared by the inline contour tools and by a multi-size contour session.
export function protectedContourSize(sheet: GradeSheet, size: string) {
  return !!(
    sheet.locked.includes(size) ||
    sheet.omitted?.includes(size) ||
    sheet.constant ||
    sheet.rows.some((r) => r.size !== size && r.sourceSize === size) ||
    sheet.heightGrid?.cells.some((c) => c.key === size)
  );
}

export function savedGradeSheet(state: WorkspacePatternGeometry, pieceId: string) {
  return state.grading?.sheets.find((sheet) => sheet.pieceId === pieceId);
}

export function saveGradeSheet(
  state: WorkspacePatternGeometry,
  sheet: GradeSheet,
): WorkspacePatternGeometry {
  const prior = state.grading?.sheets ?? [];
  const sheets = prior.some((s) => s.pieceId === sheet.pieceId)
    ? prior.map((s) => (s.pieceId === sheet.pieceId ? sheet : s))
    : [...prior, sheet];
  return { ...state, grading: { ...state.grading, version: 1, sheets } };
}

export function gradeSheetFor(
  fixture: ShirtFixture,
  state: WorkspacePatternGeometry,
  pieceId: string,
): GradeSheet {
  const base = fixture.projection.sizeToken;
  const saved = savedGradeSheet(state, pieceId) ?? fixture.importedGrading?.get(pieceId);
  if (saved) {
    if ((saved.projectSize ?? saved.base) !== base)
      throw new Error('Review grading against the current base size.');
    const additional = [...(fixture.gradeContours.get(pieceId)?.keys() ?? [])].filter(
      (size) => !saved.sizes.includes(size) && !saved.omitted?.includes(size),
    );
    return additional.length ? { ...saved, sizes: [...saved.sizes, ...additional] } : saved;
  }
  const available = fixture.gradeContours.get(pieceId);
  const sizes = [...new Set([...fixture.sizeOptions, base, ...(available?.keys() ?? [])])];
  return { pieceId, base, sizes, locked: [], anchors: [], rows: [] };
}

export function gradeRow(
  sheet: GradeSheet,
  size: string,
  patch: Partial<Omit<GradeRow, 'size'>>,
): GradeSheet {
  const existing = sheet.rows.find((row) => row.size === size);
  const value = { ...existing, ...patch, size };
  return {
    ...sheet,
    rows: existing
      ? sheet.rows.map((row) => (row === existing ? value : row))
      : [...sheet.rows, value],
  };
}

export function saveGradeOutlines(
  state: WorkspacePatternGeometry,
  sheet: GradeSheet,
  changes: ReadonlyMap<string, readonly ShirtPoint[]>,
  splitBase = false,
) {
  const authored = state.pieces.find((p) => p.id === sheet.pieceId);
  for (const [size, outline] of changes) {
    if (
      (size === sheet.base && !(splitBase && sheet.projectSize)) ||
      sheet.locked.includes(size) ||
      !sheet.sizes.includes(size)
    )
      throw new Error('Cannot change size ' + size);
    const rule = sheet.rows.find((r) => r.size === size)?.allowance;
    if (rule) gradedSewing(rule, outline);
    if (!authored) sheet = gradeRow(sheet, size, { override: [...outline] });
  }
  const saved = saveGradeSheet(state, gradeSheetSchema.parse(sheet));
  if (!authored || !changes.size) return saved;
  const grades = { ...authored.grades, ...Object.fromEntries(changes) };
  return { ...saved, pieces: saved.pieces.map((p) => (p === authored ? { ...p, grades } : p)) };
}

export function gradeDimensionsOf(points: readonly ShirtPoint[]) {
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  for (const p of points) {
    x0 = Math.min(x0, p.x);
    x1 = Math.max(x1, p.x);
    y0 = Math.min(y0, p.y);
    y1 = Math.max(y1, p.y);
  }
  return { widthMm: x1 - x0, heightMm: y1 - y0 };
}

export function remapGradeSizes<T>(input: ReadonlyMap<string, T> | undefined, sheet: GradeSheet) {
  const result = new Map(input);
  for (const key of sheet.omitted ?? []) result.delete(key);
  for (const row of sheet.rows) {
    if (!row.sourceSize) continue;
    const value = input?.get(row.sourceSize);
    if (value !== undefined) result.set(row.size, value);
  }
  return result;
}

export function applyGradeOverlays(
  fixture: ShirtFixture,
  state: WorkspacePatternGeometry,
): ShirtFixture {
  if (state.grading?.seamMatches || fixture.gradeSeamMatches)
    fixture = { ...fixture, gradeSeamMatches: state.grading?.seamMatches };
  if (
    !state.grading?.sheets.some(
      (s) =>
        s.constant ||
        s.omitted?.length ||
        s.rows.some((r) => r.override || r.facing || r.allowance || r.heightArtwork),
    )
  )
    return fixture;
  const gradeContours = new Map(fixture.gradeContours);
  const gradeDimensions = new Map(fixture.gradeDimensions);
  const gradeArtwork = new Map(fixture.gradeArtwork);
  const gradedFusingSources = new Map(fixture.gradedFusingSources);
  for (const sheet of state.grading.sheets) {
    const piece = fixture.pieces.find((p) => p.pieceId === sheet.pieceId);
    if (piece && sheet.rows.some((r) => r.facing)) {
      const art = new Map(gradeArtwork.get(sheet.pieceId));
      const sources = new Map(gradedFusingSources.get(sheet.pieceId));
      for (const row of sheet.rows)
        if (row.facing) {
          art.set(row.size, { ...art.get(row.size), sewing: row.facing.sewing });
          sources.set(row.size, { ...sources.get(row.size), sewing: row.facing.sewing });
        }
      gradeArtwork.set(sheet.pieceId, art);
      gradedFusingSources.set(sheet.pieceId, sources);
    }
    if (
      sheet.constant &&
      piece &&
      (sheet.projectSize ?? sheet.base) === fixture.projection.sizeToken
    ) {
      const points = piece.contours[0].vertices.map((v) => v.pointMm);
      const dimensions = gradeDimensionsOf(points);
      const sizes = sheet.sizes.filter((size) => !sheet.constant!.missing.includes(size));
      gradeContours.set(sheet.pieceId, new Map(sizes.map((size) => [size, points])));
      gradeDimensions.set(sheet.pieceId, new Map(sizes.map((size) => [size, dimensions])));
      continue;
    }
    if (
      !piece ||
      (sheet.projectSize ?? sheet.base) !== fixture.projection.sizeToken ||
      state.pieces.some((p) => p.id === sheet.pieceId)
    )
      continue;
    const contours = remapGradeSizes(gradeContours.get(sheet.pieceId), sheet);
    const dimensions = remapGradeSizes(gradeDimensions.get(sheet.pieceId), sheet);
    if (sheet.omitted?.length) {
      if (gradeArtwork.has(sheet.pieceId))
        gradeArtwork.set(sheet.pieceId, remapGradeSizes(gradeArtwork.get(sheet.pieceId), sheet));
      if (gradedFusingSources.has(sheet.pieceId))
        gradedFusingSources.set(
          sheet.pieceId,
          remapGradeSizes(gradedFusingSources.get(sheet.pieceId), sheet),
        );
    }
    for (const row of sheet.rows) {
      if (!row.override) continue;
      contours.set(row.size, row.override);
      dimensions.set(row.size, gradeDimensionsOf(row.override));
    }
    const projectSize = sheet.projectSize ?? sheet.base;
    if (!contours.has(projectSize)) {
      const points = piece.contours[0].vertices.map((v) => v.pointMm);
      contours.set(projectSize, points);
      dimensions.set(projectSize, gradeDimensionsOf(points));
    }
    gradeContours.set(sheet.pieceId, contours);
    gradeDimensions.set(sheet.pieceId, dimensions);
  }
  // Apply local sewing only after imported size names have been resolved.
  for (const sheet of state.grading.sheets) {
    const id = sheet.pieceId;
    if (
      !sheet.rows.some((r) => r.allowance || r.heightArtwork) ||
      (sheet.projectSize ?? sheet.base) !== fixture.projection.sizeToken ||
      state.removed.includes(id)
    )
      continue;
    const art = new Map(gradeArtwork.get(id));
    const sources = new Map(gradedFusingSources.get(id));
    for (const { size, allowance, heightArtwork: copy } of sheet.rows) {
      if (copy && !art.get(size)?.features)
        art.set(size, { ...art.get(size), ...heightArtwork(copy, allowance) });
      if (!allowance) continue;
      const cut = gradeContours.get(id)?.get(size);
      if (!cut) throw new Error(id + ' / ' + size + ' · Missing cut for the allowance.');
      const { sewing, stations } = resolveAllowance(allowance, cut);
      art.set(
        size,
        allowanceArtwork(
          art.get(size),
          sewing,
          cut,
          allowance.notchCuts,
          stations,
          allowance.notchOrigins,
        ),
      );
      sources.set(size, { ...sources.get(size), sewing });
    }
    gradeArtwork.set(id, art);
    gradedFusingSources.set(id, sources);
  }
  return { ...fixture, gradeContours, gradeDimensions, gradeArtwork, gradedFusingSources };
}

export function sameGradeOutline(
  a: readonly ShirtPoint[] | undefined,
  b: readonly ShirtPoint[] | undefined,
) {
  return (
    a === b ||
    !!(a && b && a.length === b.length && a.every((p, i) => p.x === b[i].x && p.y === b[i].y))
  );
}

// Protect legacy free edits and both directions of a mirror link, too.
export function assertGradeLocks(
  previous: ShirtFixture,
  updated: ShirtFixture,
  prior: WorkspacePatternGeometry,
  next: WorkspacePatternGeometry,
) {
  for (const sheet of next.grading?.sheets ?? []) {
    if (!sheet.group || next.removed.includes(sheet.pieceId)) continue;
    const grades = next.pieces.find((p) => p.id === sheet.pieceId)?.grades;
    if (sheet.constant && grades && Object.keys(grades).length)
      throw new Error('Detach the fixed piece before creating grades.');
    if (grades && Object.keys(grades).some((size) => !sheet.sizes.includes(size)))
      throw new Error('Add the size to the group in Grading → Sizes.');
    if (
      sheet.constant &&
      next.symmetryLinks?.some((p) => p.a === sheet.pieceId || p.b === sheet.pieceId)
    )
      throw new Error('Detach the fixed piece before linking a mirror.');
  }
  for (const sheet of prior.grading?.sheets ?? []) {
    if (!sheet.locked.length || next.removed.includes(sheet.pieceId)) continue;
    const pair = next.symmetryLinks?.find(
      (link) =>
        (link.a === sheet.pieceId || link.b === sheet.pieceId) &&
        prior.symmetryLinks?.some((p) => p.a === link.a && p.b === link.b),
    );
    const ids = pair ? [pair.a, pair.b] : [sheet.pieceId];
    for (const size of sheet.locked) {
      const points = (fixture: ShirtFixture, id: string) =>
        size === fixture.projection.sizeToken
          ? fixture.pieces.find((p) => p.pieceId === id)?.contours[0].vertices.map((v) => v.pointMm)
          : fixture.gradeContours.get(id)?.get(size);
      if (ids.some((id) => !sameGradeOutline(points(previous, id), points(updated, id)))) {
        throw new Error('Locked grade: ' + sheet.pieceId + ' / ' + size + '.');
      }
    }
  }
}
