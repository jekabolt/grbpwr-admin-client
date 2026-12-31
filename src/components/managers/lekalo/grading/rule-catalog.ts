import { z } from 'zod';
import { gridLabel, heightGridSchema, samePosition } from './height-grid';

const label = z.string().trim().min(1).max(96);
const id = z.string().min(1);
const revision = z
  .object({
    base: id,
    heightGrid: heightGridSchema.optional(),
    offsets: z.array(z.object({ size: id, x: z.number().finite(), y: z.number().finite() })).min(1),
  })
  .refine(({ base, offsets, heightGrid }) => {
    const keys = new Set([base, ...offsets.map((r) => r.size)]);
    return (
      keys.size === offsets.length + 1 &&
      (!heightGrid || heightGrid.cells.every((c) => keys.has(c.size) && keys.has(c.key)))
    );
  }, 'Duplicate size or unknown height cell in grading rule.');

export const catalogRuleSchema = z.object({
  name: label,
  garment: label,
  versions: z.array(revision).min(1),
});

export const assignmentKey = (a: { pieceId: string; point: string }) =>
  JSON.stringify([a.pieceId, a.point]);
export const ruleKey = (r: { garment: string; name: string }) =>
  JSON.stringify([r.garment.trim().toLowerCase(), r.name.trim().toLowerCase()]);

// Versions are immutable, numbered from one. Keep the full history with the
// pattern so an offline project never has to resolve the latest version.
export const ruleCatalogSchema = z
  .object({
    rules: z.array(catalogRuleSchema),
    assignments: z.array(
      z.object({
        rule: id,
        version: z.number().int().positive(),
        pieceId: id,
        point: id,
        baseVertex: id,
        mode: z.enum(['link', 'copy']),
      }),
    ),
  })
  .refine(({ rules, assignments }) => {
    const available = new Map(rules.map((r) => [ruleKey(r), r.versions.length]));
    return (
      available.size === rules.length &&
      assignments.length === new Set(assignments.map(assignmentKey)).size &&
      assignments.every((a) => (available.get(a.rule) ?? 0) >= a.version)
    );
  }, 'Review rule names, versions and point assignments.');

export type CatalogRule = z.infer<typeof catalogRuleSchema>;
export type RuleCatalog = z.infer<typeof ruleCatalogSchema>;
export type RuleAssignment = RuleCatalog['assignments'][number];
export type CatalogVersion = CatalogRule['versions'][number];

// Compare the saved rules only. A point on the current pattern may have
// local overrides, or no assignment at all. Never subtract unlike bases.
export function compareSavedVersions(from: CatalogVersion, to: CatalogVersion) {
  const sameBase = from.base === to.base && samePosition(from, to, from.base);
  const before = new Map(from.offsets.map((p) => [p.size, p]));
  const after = new Map(to.offsets.map((p) => [p.size, p]));
  const keys = new Set([...after.keys(), ...before.keys()]);
  const rows = [...keys].map((size) => {
    const a = before.get(size);
    const b = after.get(size);
    const first = a && gridLabel(from, size);
    const second = b && gridLabel(to, size);
    const comparable = sameBase && samePosition(from, to, size);
    const unchanged = comparable && a && b && Math.hypot(b.x - a.x, b.y - a.y) <= 1e-6;
    return { size, a, b, first, second, comparable, unchanged };
  });
  return { sameBase, rows: rows.filter((r) => !r.unchanged) };
}

const bundleSchema = z
  .object({
    format: z.literal('lekalo.grading-rules'),
    version: z.literal(1),
    unit: z.literal('mm'),
    rules: z.array(catalogRuleSchema).min(1),
  })
  .strict();

// A garment bundle contains reusable offsets only, never point assignments,
// project geometry, identifiers of pieces, or local exceptions.
export function exportRuleSet(catalog: RuleCatalog, garment: string) {
  const rules = catalog.rules.filter((r) => r.garment.toLowerCase() === garment.toLowerCase());
  return JSON.stringify(
    bundleSchema.parse({ format: 'lekalo.grading-rules', version: 1, unit: 'mm', rules }),
    null,
    2,
  );
}

export function reviewRuleSet(current: RuleCatalog, raw: string) {
  const result = bundleSchema.safeParse(JSON.parse(raw));
  if (!result.success) throw Error('Choose a Lekalo grading rule set in millimetres.');
  const incoming = result.data.rules;
  if (
    new Set(incoming.map(ruleKey)).size !== incoming.length ||
    new Set(incoming.map((r) => r.garment.toLowerCase())).size !== 1
  )
    throw Error('Choose one garment type with distinct rule names.');
  const byName = new Map(current.rules.map((r) => [ruleKey(r), r]));
  const changes: { name: string; from: number; to: number }[] = [];
  for (const rule of incoming) {
    const key = ruleKey(rule);
    const prior = byName.get(key);
    const versions = prior?.versions ?? [];
    // A name match alone never authorizes replacing a saved version.
    for (let i = 0; i < Math.min(versions.length, rule.versions.length); i++) {
      if (JSON.stringify(versions[i]) !== JSON.stringify(rule.versions[i]))
        throw Error(
          'Different history for ' + rule.name + ' v' + (i + 1) + '. Existing versions kept.',
        );
    }
    if (versions.length >= rule.versions.length) continue;
    changes.push({ name: rule.name, from: versions.length, to: rule.versions.length });
    byName.set(key, prior ? { ...prior, versions: rule.versions } : rule);
  }
  return {
    garment: incoming[0].garment,
    changes,
    catalog: ruleCatalogSchema.parse({ ...current, rules: [...byName.values()] }),
  };
}
