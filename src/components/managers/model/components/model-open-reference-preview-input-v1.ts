import type { common_GenderEnum } from 'api/proto-http/admin';
import {
  adaptProjectBodyMeasurements,
  PROJECT_BODY_MEASUREMENT_ALIASES,
  type CanonicalBodyMeasurementsMm,
  type CanonicalMeasurementKey,
  type MeasurementAdapterDiagnostic,
  type MeasurementAlias,
  type ProjectBodyMeasurementRecord,
} from 'lib/cloth/body/measurement-adapter';
import {
  bridgeProjectModelGenderToOpenReferenceDisplayV1,
  type ProjectModelOpenReferenceDisplayBridgeResultV1,
} from 'lib/cloth/compiler/project-model-open-reference-display-bridge-v1';

export const MODEL_OPEN_REFERENCE_PREVIEW_INPUT_V1 =
  'model-open-reference-preview-input/v1' as const;

export interface ModelOpenReferencePreviewInputV1 {
  readonly gender: common_GenderEnum | null | undefined;
  readonly measurements: Readonly<Record<string, number | undefined>>;
}

interface ModelOpenReferencePreviewResolutionBaseV1 {
  readonly version: typeof MODEL_OPEN_REFERENCE_PREVIEW_INPUT_V1;
  readonly role: 'DISPLAY_ONLY';
  readonly basis: ProjectModelOpenReferenceDisplayBridgeResultV1;
  readonly diagnostics: readonly MeasurementAdapterDiagnostic[];
}

export type ModelOpenReferencePreviewResolutionV1 =
  | (ModelOpenReferencePreviewResolutionBaseV1 & {
      readonly ok: true;
      readonly measurements: CanonicalBodyMeasurementsMm;
    })
  | (ModelOpenReferencePreviewResolutionBaseV1 & {
      readonly ok: false;
    });

const SUPPORTED_FORM_MEASUREMENT_NAMES = new Set(
  Object.values(PROJECT_BODY_MEASUREMENT_ALIASES)
    .flatMap((aliases) => aliases ?? [])
    .map((alias: MeasurementAlias) => String(alias).trim())
    .filter(Boolean),
);

function formMeasurementRecords(
  measurements: Readonly<Record<string, number | undefined>>,
): ProjectBodyMeasurementRecord[] {
  return Object.entries(measurements)
    .filter(
      (entry): entry is [string, number] =>
        SUPPORTED_FORM_MEASUREMENT_NAMES.has(entry[0]) &&
        typeof entry[1] === 'number' &&
        Number.isFinite(entry[1]) &&
        entry[1] > 0,
    )
    .map(([name, valueMm]) => Object.freeze({ name, valueMm }));
}

/**
 * Resolves editable model fields into a display-only preview input. Sparse/zero form values stay
 * missing, unsupported form fields are ignored, and no measurement or gender value is inferred.
 */
export function resolveModelOpenReferencePreviewInputV1(
  input: ModelOpenReferencePreviewInputV1,
): ModelOpenReferencePreviewResolutionV1 {
  const basis = bridgeProjectModelGenderToOpenReferenceDisplayV1({ gender: input.gender });
  const adapted = adaptProjectBodyMeasurements(formMeasurementRecords(input.measurements));
  const diagnostics = Object.freeze([...adapted.diagnostics]);
  const base = {
    version: MODEL_OPEN_REFERENCE_PREVIEW_INPUT_V1,
    role: 'DISPLAY_ONLY' as const,
    basis,
    diagnostics,
  };

  if (!adapted.ok) return Object.freeze({ ...base, ok: false as const });

  return Object.freeze({
    ...base,
    ok: true as const,
    measurements: Object.freeze({ ...adapted.measurements }),
  });
}

/** Medium reference body that stands in for required fields the form has not supplied yet. */
const DISPLAY_FALLBACK_HEIGHT_NAME = 'BODY_MEASUREMENT_NAME_HEIGHT';
const DISPLAY_FALLBACK_MEASUREMENTS_MM: Readonly<Record<string, number>> = Object.freeze({
  [DISPLAY_FALLBACK_HEIGHT_NAME]: 1720,
  BODY_MEASUREMENT_NAME_ACROSS_SHOULDER: 420,
  BODY_MEASUREMENT_NAME_CHEST: 920,
  BODY_MEASUREMENT_NAME_WAIST: 740,
  BODY_MEASUREMENT_NAME_HIP: 980,
  BODY_MEASUREMENT_NAME_SLEEVE_LENGTH: 600,
  BODY_MEASUREMENT_NAME_INSEAM: 800,
});

function displayFallbackMeasurements(
  entered: Readonly<Record<string, number>>,
): Record<string, number> {
  const referenceHeight = DISPLAY_FALLBACK_MEASUREMENTS_MM[DISPLAY_FALLBACK_HEIGHT_NAME];
  const scale = (entered[DISPLAY_FALLBACK_HEIGHT_NAME] ?? referenceHeight) / referenceHeight;
  const filled: Record<string, number> = {};
  for (const [name, valueMm] of Object.entries(DISPLAY_FALLBACK_MEASUREMENTS_MM)) {
    filled[name] = Math.round(valueMm * scale);
  }
  return { ...filled, ...entered };
}

function formNamesOf(key: CanonicalMeasurementKey): string[] {
  return (PROJECT_BODY_MEASUREMENT_ALIASES[key] ?? []).map((alias) => String(alias).trim());
}

/**
 * Display-only resolver that always yields a body: required fields the form has not supplied (or
 * supplied with a value the body model rejects) fall back to a medium reference body scaled to the
 * entered height. Never use it for anything that persists or validates measurements.
 */
export function resolveModelOpenReferencePreviewDisplayInputV1(
  input: ModelOpenReferencePreviewInputV1,
): ModelOpenReferencePreviewResolutionV1 & { readonly ok: true } {
  const strict = resolveModelOpenReferencePreviewInputV1(input);
  if (strict.ok) return strict;

  const entered: Record<string, number> = {};
  for (const record of formMeasurementRecords(input.measurements)) {
    entered[record.name!] = record.valueMm!;
  }
  for (let attempt = 0; attempt <= SUPPORTED_FORM_MEASUREMENT_NAMES.size; attempt += 1) {
    const candidate = resolveModelOpenReferencePreviewInputV1({
      gender: input.gender,
      measurements: displayFallbackMeasurements(entered),
    });
    if (candidate.ok) return candidate;
    let dropped = false;
    for (const diagnostic of candidate.diagnostics) {
      if (diagnostic.severity !== 'error' || !diagnostic.canonicalKey) continue;
      for (const name of formNamesOf(diagnostic.canonicalKey)) {
        if (name in entered) {
          delete entered[name];
          dropped = true;
        }
      }
    }
    if (!dropped) break;
  }

  const reference = resolveModelOpenReferencePreviewInputV1({
    gender: input.gender,
    measurements: DISPLAY_FALLBACK_MEASUREMENTS_MM,
  });
  if (!reference.ok) throw new Error('Display fallback reference body must resolve.');
  return reference;
}
