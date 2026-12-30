import { useState, useImperativeHandle, type Ref, type ReactNode } from 'react';
import { Button, Input, Select } from 'ui';
import { dist, pathOf } from 'lib/grade-map/geom';
import type { ShirtFixture } from './fixture';
import {
  canReferencePatternLine,
  markPath,
  patternBindingDependsOn,
  patternBindingReference,
  type PatternMark,
} from './pattern-marks';
import {
  boundaryReferenceOptions,
  referenceKey,
  type PointLineBinding,
  type PointLineReference,
} from './point-line-binding';
import { bind, nearestStation, lineControls, unbind } from './internal-geometry';
import type { Item } from './internal-model';

export const fmt = (n: number) => String(Number(n.toFixed(3)));
export function Action({
  children,
  run,
  active,
  disabled,
  main,
  label,
}: {
  children: ReactNode;
  run: () => void;
  active?: boolean;
  disabled?: boolean;
  main?: boolean;
  label?: string;
}) {
  return (
    <Button
      type='button'
      size='xs'
      variant={main || active ? 'main' : 'secondary'}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      className='flex min-h-8 min-w-8 items-center justify-center gap-1 px-2 lowercase [@media(any-pointer:coarse)]:min-h-11 [@media(any-pointer:coarse)]:min-w-11'
      onClick={run}
    >
      {children}
    </Button>
  );
}
export function Field({
  name,
  value,
  update,
}: {
  name: string;
  value: string;
  update: (v: string) => void;
}) {
  return (
    <div className='flex min-w-0 flex-1 flex-col gap-1 text-labelColor'>
      <span>{name}</span>
      <div className='flex min-w-0'>
        <Input
          inputMode='decimal'
          aria-label={name}
          value={value}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => update(e.target.value)}
          className='w-full min-w-0 text-textColor [@media(any-pointer:coarse)]:min-h-11'
        />
        {/^(Δ|Offset|Angle|Normal)/.test(name) && (
          <Action
            label={'Change sign ' + name}
            run={() => update(value.startsWith('-') ? value.slice(1) : '-' + value)}
          >
            ±
          </Action>
        )}
      </div>
    </div>
  );
}
export function numberOf(text: string) {
  const n = Number(text.replace(',', '.'));
  if (!text.trim() || !Number.isFinite(n)) throw Error('Enter a number.');
  return n;
}
export function PairFields({
  labels,
  values,
  run,
  action,
}: {
  labels: string[];
  values: number[];
  run: (a: string, b: string) => void;
  action: string;
}) {
  const [a, setA] = useState(fmt(values[0]!)),
    [b, setB] = useState(fmt(values[1] ?? 0));
  return (
    <div className='flex items-end gap-1'>
      <Field name={labels[0]!} value={a} update={setA} />
      {labels[1] && <Field name={labels[1]} value={b} update={setB} />}
      <Action main run={() => run(a, b)}>
        {action}
      </Action>
    </div>
  );
}

export function AnchorFields({
  chooseOnCanvas,
  fixture,
  items,
  mark,
  index,
  keep,
  preview,
}: {
  chooseOnCanvas: Ref<(ref: PointLineReference) => void>;
  fixture: ShirtFixture;
  items: Item[];
  mark: PatternMark;
  index: number;
  keep: (build: () => PatternMark[]) => void;
  preview: (ref?: PointLineReference) => void;
}) {
  const saved = mark.pointBindings?.find((b) => b.index === index);
  const lines = items.filter(
    (o) =>
      !o.lock &&
      canReferencePatternLine(o.mark) &&
      !patternBindingDependsOn(fixture.authoredPatternMarks ?? [], o.mark.id, mark.id) &&
      o.mark.id !== mark.id,
  );
  const options: { label: string; reference: PointLineReference; source?: PatternMark }[] = [
    ...lines.map(({ name, mark }) => ({
      label: name,
      reference: { kind: 'mark' as const, markId: mark.id },
      source: mark,
    })),
    ...boundaryReferenceOptions(fixture, mark.pieceId).map(({ reference, order, lengthMm }) => ({
      label:
        (reference.role === 'sewing-boundary' ? 'Stitch' : 'Cut') +
        ' ' +
        order +
        ' · ' +
        fmt(lengthMm) +
        ' mm',
      reference,
    })),
  ];
  const [second, setSecond] = useState(!!saved?.level);
  const [levelKey, setLevelKey] = useState(saved?.level ? referenceKey(saved.level.reference) : '');
  const [drop, setDrop] = useState(fmt(saved?.level?.dropMm ?? 0));
  const [end, setEnd] = useState(!!saved?.level?.end);
  const [pickingLevel, setPickingLevel] = useState(false);
  const [direction, setDirection] = useState<PointLineBinding['direction']>(saved?.direction);
  const [reverse, setReverse] = useState(!!saved?.reverseDirection);
  const level = options.find((o) => referenceKey(o.reference) === levelKey);
  const [key, setKey] = useState(saved ? referenceKey(saved.reference) : '');
  const choice = options.find((o) => referenceKey(o.reference) === key);
  const [ratio, setRatio] = useState(saved?.station.unit === 'ratio');
  const [value, setValue] = useState(saved ? fmt(saved.station.value * (ratio ? 100 : 1)) : '');
  const [offset, setOffset] = useState(fmt(saved?.offsetMm ?? 0));
  const [fromEnd, setFromEnd] = useState(!!saved?.fromEnd);
  const [rigid, setRigid] = useState(!!saved?.translate);
  const source = (o: typeof choice) =>
    o?.source
      ? markPath(fixture, o.source)
      : o && patternBindingReference(fixture, mark.pieceId, o.reference)?.points;
  function chooseLevel(k: string) {
    const option = options.find((v) => referenceKey(v.reference) === k);
    const pts = source(option);
    setLevelKey(k);
    preview(option?.reference);
    const origin = end ? pts?.at(-1) : pts?.[0];
    if (origin) setDrop(fmt(origin.y - lineControls(fixture, mark)[index]!.y));
    setPickingLevel(false);
  }
  function change(k: string) {
    setKey(k);
    const o = options.find((v) => referenceKey(v.reference) === k);
    preview(o?.reference);
    const pts = source(o);
    if (!pts || !pathOf(pts, false)) return;
    const near = nearestStation(pts, lineControls(fixture, mark)[index]!);
    setValue(
      fmt((fromEnd ? 1 - near.ratio : near.ratio) * (ratio ? 100 : pathOf(pts, false)!.total)),
    );
    setOffset(fmt(near.offset));
  }
  useImperativeHandle(
    chooseOnCanvas,
    () => (reference) => (second && pickingLevel ? chooseLevel : change)(referenceKey(reference)),
  );
  const path = source(choice);
  const total = path && pathOf(path, false)?.total;
  const release = () => keep(() => [unbind(fixture, mark, index)]);
  return (
    <div className='grid gap-2'>
      <p>Pick a line or seam on the piece. Adjust the distance along it and the gap.</p>
      <Select
        native
        aria-label='Anchor reference'
        value={key}
        onChange={(e) => change(e.target.value)}
      >
        <option value=''>Choose line or edge</option>
        {options.map((o) => (
          <option key={referenceKey(o.reference)} value={referenceKey(o.reference)}>
            {o.label}
          </option>
        ))}
      </Select>
      {choice && !mark.stationPair && (
        <div className='flex flex-wrap gap-1'>
          <Action
            active={second}
            run={() => {
              setSecond(!second);
              setPickingLevel(!second);
              setDirection(undefined);
              if (!second && path) {
                const q = lineControls(fixture, mark)[index]!;
                const near = nearestStation(path, q);
                const a = path[0]!,
                  b = path.at(-1)!;
                setOffset(fmt((b.y < a.y ? 1 : -1) * near.offset));
              } else change(key);
            }}
          >
            From two guides
          </Action>
          {!second &&
            mark.mode === 'line' &&
            mark.points.length === 2 &&
            !mark.tangentFractions?.some(Boolean) &&
            !mark.incomingTangentFractions?.some(Boolean) &&
            (['parallel', 'perpendicular', 'tangent'] as const).map((d) => (
              <Action
                key={d}
                active={direction === d}
                run={() => {
                  setDirection(direction === d ? undefined : d);
                  if (d === 'tangent') setOffset('0');
                }}
              >
                {d}
              </Action>
            ))}
          {direction && (
            <Action active={reverse} run={() => setReverse(!reverse)}>
              Reverse line
            </Action>
          )}
        </div>
      )}
      {second && (
        <>
          <p>
            Pick a vertical guide first, then the shoulder or neckline. Positive values go right and
            down.
          </p>
          <Action active={pickingLevel} run={() => setPickingLevel(!pickingLevel)}>
            {pickingLevel ? 'Pick height on pattern' : 'Pick height guide'}
          </Action>
          <Select
            native
            aria-label='Height guide'
            value={levelKey}
            onChange={(e) => chooseLevel(e.target.value)}
          >
            <option value=''>Choose height guide</option>
            {options
              .filter((o) => referenceKey(o.reference) !== key)
              .map((o) => (
                <option key={referenceKey(o.reference)} value={referenceKey(o.reference)}>
                  {o.label}
                </option>
              ))}
          </Select>
          <Action active={end} run={() => setEnd(!end)}>
            {end ? 'Height from B' : 'Height from A'}
          </Action>
        </>
      )}
      <div className='flex gap-1'>
        {second ? (
          <Field name='Down mm' value={drop} update={setDrop} />
        ) : (
          <Field name={ratio ? 'Along %' : 'Along mm'} value={value} update={setValue} />
        )}
        {direction !== 'tangent' && (
          <Field name={second ? 'Right mm' : 'Offset mm'} value={offset} update={setOffset} />
        )}
      </div>
      <div className='grid grid-cols-2 gap-1'>
        {!second && (
          <>
            {' '}
            <Action
              active={ratio}
              run={() => {
                const n = Number(value.replace(',', '.'));
                if (total && Number.isFinite(n) && value.trim())
                  setValue(fmt(ratio ? (n * total) / 100 : (n * 100) / total));
                setRatio(!ratio);
              }}
            >
              {ratio ? 'Use mm' : 'Use %'}
            </Action>
            <Action
              disabled={!total}
              active={fromEnd}
              run={() => {
                const n = Number(value.replace(',', '.'));
                if (total && Number.isFinite(n) && value.trim())
                  setValue(fmt((ratio ? 100 : total) - n));
                setFromEnd(!fromEnd);
              }}
            >
              {fromEnd ? 'From B' : 'From A'}
            </Action>
          </>
        )}
        {!direction && (
          <Action disabled={mark.mode === 'drill'} active={rigid} run={() => setRigid(!rigid)}>
            Move shape
          </Action>
        )}
        {!!saved && <Action run={release}>Release</Action>}
        <Action
          disabled={!choice || (second && (!level || levelKey === key))}
          main
          run={() =>
            keep(() => {
              const station = second ? 0 : numberOf(value);
              const rule: PointLineBinding = {
                index,
                reference: choice!.reference,
                direction: second ? undefined : direction,
                reverseDirection: direction && reverse ? true : undefined,
                level:
                  second && level
                    ? {
                        reference: level.reference,
                        dropMm: numberOf(drop),
                        end: end ? true : undefined,
                      }
                    : undefined,
                offsetMm: direction === 'tangent' ? 0 : numberOf(offset),
                station: ratio
                  ? { unit: 'ratio', value: station / 100 }
                  : {
                      unit: 'mm',
                      value: total && Math.abs(total - station) < 0.00051 ? total : station,
                    },
                translate: rigid || direction ? true : undefined,
                fromEnd: fromEnd ? true : undefined,
              };
              return [
                ...(choice?.source ? [choice.source] : []),
                ...(second && level?.source ? [level.source] : []),
                bind(mark, rule),
              ];
            })
          }
        >
          Set anchor
        </Action>
      </div>
      {path && total && (
        <span className='text-labelColor'>
          A → B · {fmt(total)} mm · {fmt(dist(path[0]!, path.at(-1)!))} mm direct
        </span>
      )}
    </div>
  );
}
