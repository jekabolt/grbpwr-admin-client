import { renderToStaticMarkup } from 'react-dom/server';
import { useForm } from 'react-hook-form';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Form } from 'ui';
import {
  buildMeasurementHeaderWarnings,
  MeasurementsFields,
  MeasurementsHeaderActions,
} from './measurements-fields';
import { modelDefaultData, modelSchema, type ModelFormData } from './schema';
import { SheetMeasurementFocusProvider } from './sheet-measurement-focus';
import { cleanMeasurementInput, MeasurementUnitProvider, measurementValueInMm } from './units';

it('keeps pasted decimal separators in both units before rounding to millimetres', () => {
  for (const raw of ['990,5', '990.5']) {
    expect(measurementValueInMm(cleanMeasurementInput(raw)!, 'mm')).toBe(991);
  }
  expect(measurementValueInMm(cleanMeasurementInput('39,5')!, 'in')).toBe(1003);
  expect(cleanMeasurementInput('1 005')).toBe('1005');
  expect(cleanMeasurementInput('99,')).toBe('99.');
  expect(cleanMeasurementInput('')).toBe('');
  for (const raw of ['-9', '9-1', '9.9.9', '1e3', '99 cm']) {
    expect(cleanMeasurementInput(raw)).toBeNull();
  }
});

it('uses the server limit even on an otherwise empty measurement sheet', () => {
  const valid = (mm: number) =>
    modelSchema.safeParse({
      ...modelDefaultData,
      name: 'Test',
      measurements: { BODY_MEASUREMENT_NAME_CHEST: mm },
    }).success;
  expect(valid(5000)).toBe(true);
  expect(valid(5001)).toBe(false);
  expect(valid(999999999)).toBe(false);
  expect(valid(0)).toBe(true);
});

function Harness({
  measurements,
  showAudit = true,
}: {
  measurements: ModelFormData['measurements'];
  showAudit?: boolean;
}) {
  const form = useForm<ModelFormData>({
    defaultValues: { ...modelDefaultData, name: 'test', measurements },
  });
  return (
    <Form {...form}>
      <MeasurementUnitProvider>
        <SheetMeasurementFocusProvider>
          <MeasurementsHeaderActions showAudit={showAudit} />
          <MeasurementsFields showAudit={showAudit} />
        </SheetMeasurementFocusProvider>
      </MeasurementUnitProvider>
    </Form>
  );
}

describe('measurements field audit guidance', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('marks invalid fields and connects each input to value-free guidance', () => {
    const html = renderToStaticMarkup(
      <Harness
        measurements={{
          BODY_MEASUREMENT_NAME_HEIGHT: 170,
          BODY_MEASUREMENT_NAME_ACROSS_SHOULDER: 970,
          BODY_MEASUREMENT_NAME_CHEST: 920,
          BODY_MEASUREMENT_NAME_WAIST: 740,
          BODY_MEASUREMENT_NAME_HIP: 980,
          BODY_MEASUREMENT_NAME_SLEEVE_LENGTH: 600,
          BODY_MEASUREMENT_NAME_INSEAM: 800,
        }}
      />,
    );

    expect(html).not.toContain('aria-live=');
    expect(html).not.toContain('role="status"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('role="button"');
    expect(html).toMatch(/aria-label="! [1-9][0-9]* errors?"/);
    expect(html).toContain('aria-describedby="mq-height-audit"');
    // iOS contact AutoFill keys on ids that read like personal details; the enum's NAME never
    // reaches a DOM id, and the keyboard stays a plain decimal pad without suggestions.
    expect(html).toContain('id="mq-height"');
    expect(html).not.toMatch(/id="[^"]*NAME[^"]*"/i);
    expect(html).toContain('inputMode="decimal"');
    expect(html).not.toContain('inputMode="numeric"');
    expect(html).toContain('autoComplete="off"');
    expect(html).toContain('autoCorrect="off"');
    expect(html).toContain('spellCheck="false"');
    expect(html).toContain('outside supported adult range');
  });

  it('renders the explicit protocol caveat when structural checks pass', () => {
    const html = renderToStaticMarkup(
      <Harness
        measurements={{
          BODY_MEASUREMENT_NAME_HEIGHT: 1720,
          BODY_MEASUREMENT_NAME_ACROSS_SHOULDER: 420,
          BODY_MEASUREMENT_NAME_CHEST: 920,
          BODY_MEASUREMENT_NAME_WAIST: 740,
          BODY_MEASUREMENT_NAME_HIP: 980,
          BODY_MEASUREMENT_NAME_SLEEVE_LENGTH: 600,
          BODY_MEASUREMENT_NAME_INSEAM: 800,
        }}
      />,
    );

    expect(html).toContain('structural checks pass');
    expect(html).toContain('protocol use is not verified');
  });

  it('keeps guidance unit-neutral when the active display unit is inches', () => {
    vi.stubGlobal('window', {
      location: { hostname: 'localhost', pathname: '/' },
      localStorage: {
        getItem: () => 'in',
        setItem: vi.fn(),
      },
    });
    const html = renderToStaticMarkup(
      <Harness
        measurements={{
          BODY_MEASUREMENT_NAME_HEIGHT: 170,
          BODY_MEASUREMENT_NAME_ACROSS_SHOULDER: 970,
          BODY_MEASUREMENT_NAME_CHEST: 920,
          BODY_MEASUREMENT_NAME_WAIST: 740,
          BODY_MEASUREMENT_NAME_HIP: 980,
          BODY_MEASUREMENT_NAME_SLEEVE_LENGTH: 600,
          BODY_MEASUREMENT_NAME_INSEAM: 800,
        }}
      />,
    );

    expect(html).toContain('data-unit="in"');
    expect(html).toContain('outside supported adult range');
    expect(html).not.toContain('supported range 1300');
  });

  it('suppresses edit-only guidance in the create flow', () => {
    const html = renderToStaticMarkup(<Harness measurements={{}} showAudit={false} />);

    expect(html).not.toContain('measurement issue');
    expect(html).not.toContain('required for mannequin');
    expect(html).not.toContain('protocol use is not verified');
    expect(html).not.toContain('aria-invalid="true"');
  });

  it('gives HeaderWarnings an action that targets the affected measurement', () => {
    const focusMeasurement = vi.fn();
    const [warning] = buildMeasurementHeaderWarnings(
      {
        byMeasurementName: {
          BODY_MEASUREMENT_NAME_HEIGHT: [
            { code: 'invalid-value', message: 'outside supported adult range' },
          ],
        },
        errorCount: 1,
        fieldCount: 1,
        unassignedErrorCount: 0,
      },
      focusMeasurement,
    );

    expect(warning).toMatchObject({
      text: 'height: outside supported adult range',
      error: true,
      action: { label: 'focus height' },
    });
    if (warning && typeof warning !== 'string') warning.action?.onClick?.();
    expect(focusMeasurement).toHaveBeenCalledOnce();
    expect(focusMeasurement).toHaveBeenCalledWith('BODY_MEASUREMENT_NAME_HEIGHT');
  });
});
