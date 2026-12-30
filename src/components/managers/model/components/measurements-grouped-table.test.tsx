import { renderToStaticMarkup } from 'react-dom/server';
import { useForm } from 'react-hook-form';
import { describe, expect, it } from 'vitest';
import { Form } from 'ui';
import {
  firstMeasurementWithErrorV1,
  measurementEntryIsOutV1,
  measurementGroupCountV1,
  measurementGroupTabTargetV1,
  MeasurementsGroupedTable,
} from './measurements-fields';
import { BODY_MEASUREMENT_GROUPS } from './measurements';
import { modelDefaultData, type ModelFormData } from './schema';
import { SheetMeasurementFocusProvider } from './sheet-measurement-focus';
import { MeasurementUnitProvider } from './units';

function Harness({
  measurements,
  showAudit = true,
  phoneTypingName,
}: {
  measurements: ModelFormData['measurements'];
  showAudit?: boolean;
  phoneTypingName?: string | null;
}) {
  const form = useForm<ModelFormData>({
    defaultValues: { ...modelDefaultData, name: 'test', measurements },
  });
  return (
    <Form {...form}>
      <MeasurementUnitProvider>
        <SheetMeasurementFocusProvider>
          <MeasurementsGroupedTable showAudit={showAudit} phoneTypingName={phoneTypingName} />
        </SheetMeasurementFocusProvider>
      </MeasurementUnitProvider>
    </Form>
  );
}

const names = (index: number) =>
  BODY_MEASUREMENT_GROUPS[index]!.measurements.map((measurement) => measurement.name as string);

describe('desktop measurement group switch', () => {
  it('renders one visible group, every group mounted, and a counter per segment', () => {
    const html = renderToStaticMarkup(
      <Harness
        measurements={{ BODY_MEASUREMENT_NAME_CHEST: 920, BODY_MEASUREMENT_NAME_WAIST: 740 }}
        showAudit={false}
      />,
    );
    const groups = html.match(/data-measurement-group="[^"]+"/g) ?? [];
    expect(groups).toHaveLength(BODY_MEASUREMENT_GROUPS.length);
    expect(html.match(/role="group"[^>]*hidden=""/g)).toHaveLength(
      BODY_MEASUREMENT_GROUPS.length - 1,
    );
    expect(html).toContain('data-model-measurement="BODY_MEASUREMENT_NAME_THIGH"');
    expect(html).toContain(`aria-label="torso 2/${names(0).length}"`);
    expect(html).toContain('aria-label="shoulder 0/4"');
    expect(html).toContain('aria-label="bust 0/2"');
    expect(html).toContain('grid-cols-4');
  });

  it('Tab leaves the last field into the next group, Shift+Tab the first into the previous', () => {
    const torso = names(0);
    const arms = names(1);
    expect(measurementGroupTabTargetV1(0, torso[torso.length - 1]!, false)).toEqual({
      groupIndex: 1,
      name: arms[0],
    });
    expect(measurementGroupTabTargetV1(1, arms[0]!, true)).toEqual({
      groupIndex: 0,
      name: torso[torso.length - 1],
    });
    expect(measurementGroupTabTargetV1(0, torso[0]!, false)).toBeNull();
    expect(measurementGroupTabTargetV1(0, torso[0]!, true)).toBeNull();
    const lastIndex = BODY_MEASUREMENT_GROUPS.length - 1;
    const last = names(lastIndex);
    expect(measurementGroupTabTargetV1(lastIndex, last[last.length - 1]!, false)).toBeNull();
  });

  it('an error in a hidden group shows on its counter and a submit opens it', () => {
    const legs = names(2);
    const hasError = (name: string) => name === 'BODY_MEASUREMENT_NAME_THIGH';
    expect(measurementGroupCountV1({ BODY_MEASUREMENT_NAME_THIGH: 5 }, legs, hasError)).toEqual({
      text: `1/${legs.length}`,
      tone: 'error',
    });
    expect(measurementGroupCountV1({}, names(0), () => false).tone).toBe('attention');
    const full = Object.fromEntries(names(5).map((name) => [name, 100]));
    expect(measurementGroupCountV1(full, names(5), () => false)).toEqual({
      text: `${names(5).length}/${names(5).length}`,
      tone: 'mut',
    });
    expect(firstMeasurementWithErrorV1(hasError)).toEqual({
      groupIndex: 2,
      name: 'BODY_MEASUREMENT_NAME_THIGH',
    });
    expect(firstMeasurementWithErrorV1(() => false)).toBeNull();
  });

  it('colours the hidden group counter red when the audit finds an error there', () => {
    const html = renderToStaticMarkup(
      <Harness
        measurements={{
          BODY_MEASUREMENT_NAME_HEIGHT: 170,
          BODY_MEASUREMENT_NAME_CHEST: 920,
        }}
      />,
    );
    const vertical = html.match(/role="radio"[^>]*aria-label="vertical [^"]*"[\s\S]*?role="radio"/);
    expect(vertical?.[0]).toContain('text-error');
    const torso = html.match(/role="radio"[^>]*aria-label="torso [^"]*"[\s\S]*?role="radio"/);
    expect(torso?.[0]).not.toContain('text-error');
    const torsoGroup = html.match(/<div[^>]*data-measurement-group="torso"[^>]*>/)?.[0] ?? '';
    expect(torsoGroup).not.toContain('hidden');
    const verticalGroup =
      html.match(/<div[^>]*data-measurement-group="vertical \/ lengths"[^>]*>/)?.[0] ?? '';
    expect(verticalGroup).toContain('hidden');
  });
});

describe('phone pad under the mannequin', () => {
  const pad = (measurements: ModelFormData['measurements'], name: string) =>
    renderToStaticMarkup(<Harness measurements={measurements} phoneTypingName={name} />).match(
      /<div[^>]*data-testid="model-measurement-phone-dock"[\s\S]*$/,
    )?.[0] ?? '';
  const card = (html: string, name: string) =>
    html.match(new RegExp(`<button[^>]*data-mq-pad-card="${name}"[\\s\\S]*?</button>`))?.[0] ?? '';
  const all = BODY_MEASUREMENT_GROUPS.flatMap((_, index) => names(index));

  it('shows only while a field is typed, and only the phone form gives up the system keyboard', () => {
    const closed = renderToStaticMarkup(<Harness measurements={{}} phoneTypingName={null} />);
    expect(closed).not.toContain('model-measurement-phone-dock');
    expect(closed.match(/inputMode="none"/gi)).toHaveLength(all.length);
    const desktop = renderToStaticMarkup(<Harness measurements={{}} />);
    expect(desktop).not.toContain('model-measurement-phone-dock');
    expect(desktop).not.toMatch(/inputMode="none"/i);
  });

  it('has a card for every measurement, a tab for every group and the typed one pressed', () => {
    const html = pad({ BODY_MEASUREMENT_NAME_CHEST: 920 }, 'BODY_MEASUREMENT_NAME_WAIST');
    expect(html.match(/data-mq-pad-card="/g)).toHaveLength(all.length);
    for (const name of all) expect(card(html, name)).not.toBe('');
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(card(html, 'BODY_MEASUREMENT_NAME_WAIST')).toContain('aria-pressed="true"');
    expect(card(html, 'BODY_MEASUREMENT_NAME_WAIST')).toMatch(/\d+–\d+/);
    expect(card(html, 'BODY_MEASUREMENT_NAME_CHEST')).toContain('>920<');
    expect(card(html, 'BODY_MEASUREMENT_NAME_KNEE')).toContain('>—<');
    expect(html.match(/<button[^>]*aria-current="true"[^>]*>[\s\S]*?<\/button>/)?.[0]).toContain(
      'torso',
    );
  });

  it('‹ is off on the first measurement only, next turns into done on the last', () => {
    const previous = (html: string) =>
      html.match(/<button[^>]*aria-label="previous field"[^>]*>/)?.[0];
    // `aria-disabled`, not `disabled`: a press on a disabled button falls to the page and takes
    // focus off the typed field.
    expect(previous(pad({}, all[0]!))).toMatch(/ aria-disabled="true"/);
    expect(previous(pad({}, all[0]!))).not.toMatch(/ disabled=""/);
    expect(previous(pad({}, all[1]!))).not.toMatch(/ aria-disabled="/);
    expect(pad({}, all[0]!)).toContain('>next<');
    expect(pad({}, all[all.length - 1]!)).toContain('>done<');
  });

  it('marks the card and its group when a value stands outside its range', () => {
    const html = pad({ BODY_MEASUREMENT_NAME_CHEST: 94 }, 'BODY_MEASUREMENT_NAME_KNEE');
    expect(card(html, 'BODY_MEASUREMENT_NAME_CHEST')).toContain('text-error');
    expect(card(html, 'BODY_MEASUREMENT_NAME_KNEE')).not.toContain('text-error');
    const inHand = pad({ BODY_MEASUREMENT_NAME_CHEST: 94 }, 'BODY_MEASUREMENT_NAME_CHEST');
    expect(card(inHand, 'BODY_MEASUREMENT_NAME_CHEST')).toMatch(/! \d+–\d+|!\s*<!-- -->/);
  });

  it('a number still being typed is not an error, a finished one is', () => {
    const range = [613, 1470] as const;
    expect(measurementEntryIsOutV1('9', false, range, 'mm')).toBe(false);
    expect(measurementEntryIsOutV1('94', false, range, 'mm')).toBe(false);
    expect(measurementEntryIsOutV1('94', true, range, 'mm')).toBe(true);
    expect(measurementEntryIsOutV1('600', false, range, 'mm')).toBe(true);
    expect(measurementEntryIsOutV1('936', false, range, 'mm')).toBe(false);
    expect(measurementEntryIsOutV1('1471', false, range, 'mm')).toBe(true);
    expect(measurementEntryIsOutV1('', true, range, 'mm')).toBe(false);
    expect(measurementEntryIsOutV1('9', false, range, 'in')).toBe(false);
    expect(measurementEntryIsOutV1('20.', false, range, 'in')).toBe(true);
    expect(measurementEntryIsOutV1('5', false, null, 'mm')).toBe(false);
  });
});
