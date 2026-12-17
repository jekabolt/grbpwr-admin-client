import type { ShirtMeasurementSpec, ShirtPom, PomGradeRule } from './points-of-measure';

export type ShirtBodyRow = NonNullable<ShirtMeasurementSpec['bodyRows']>[number];
type ModelMeasurement = Readonly<{ name?: string; valueMm?: number }>;

export function shirtBodyRows(
  model: readonly ModelMeasurement[],
  fitSize: string,
  authored: readonly ShirtBodyRow[] = [],
) {
  const rows = new Map<string, ShirtBodyRow>();
  for (const { name, valueMm } of model) {
    if (!name || valueMm === undefined || !Number.isFinite(valueMm) || valueMm < 0) continue;
    const label = name.replace('BODY_MEASUREMENT_NAME_', '').replaceAll('_', ' ').toLowerCase();
    rows.set(name, {
      key: name,
      label: label.slice(0, 1).toUpperCase() + label.slice(1),
      valuesMm: { [fitSize]: valueMm },
    });
  }
  for (const row of authored) {
    const current = rows.get(row.key);
    rows.set(row.key, { ...row, valuesMm: { ...current?.valuesMm, ...row.valuesMm } });
  }
  return [...rows.values()];
}

const bodyLinkRules = [
  { measurement: /\b(chest|bust)\b/, body: /^(chest|bust)$/, circumference: true },
  { measurement: /\bwaist\b/, body: /^waist$/, circumference: true },
  { measurement: /\bhips?\b/, body: /^hips?$/, circumference: true },
  { measurement: /\b(sleeve|arm) length\b/, body: /^(sleeve|arm) length$/ },
  {
    measurement: /\bacross (the )?shoulders?\b|\bshoulder width\b/,
    body: /^(across shoulders?|shoulder width)$/,
  },
  { measurement: /\bacross back\b|\bback panel width\b/, body: /^across back$/ },
  { measurement: /\bbicep\b/, body: /^bicep$/, circumference: true },
  { measurement: /\bcuff opening\b|\bwrist\b/, body: /^wrist$/, circumference: true },
] as const;

export function suggestPomBodyLinks(
  rows: readonly Readonly<{ pom: ShirtPom; values: readonly (number | undefined)[] }>[],
  bodyRows: readonly ShirtBodyRow[],
  sample: string,
  sampleIndex: number,
) {
  return rows.flatMap(({ pom, values }) => {
    if (pom.grade?.type === 'linked' || pom.excluded || values[sampleIndex] === undefined)
      return [];
    for (const rule of bodyLinkRules) {
      if (!rule.measurement.test(pom.name.toLowerCase())) continue;
      const candidates = bodyRows.filter(
        ({ label, valuesMm }) =>
          valuesMm[sample] !== undefined && rule.body.test(label.trim().toLowerCase()),
      );
      if (candidates.length !== 1) continue;
      const body = candidates[0];
      const half =
        !pom.fullRound && /\b(width|half|flat)\b|1\s*\/\s*2/.test(pom.name.toLowerCase());
      const grade: Extract<PomGradeRule, { type: 'linked' }> = {
        type: 'linked',
        key: body.key,
        baseSize: sample,
        scale: 'circumference' in rule && rule.circumference && half ? 0.5 : 1,
      };
      return [{ id: pom.id, name: pom.name, code: pom.code, body: body.label, grade }];
    }
    return [];
  });
}
