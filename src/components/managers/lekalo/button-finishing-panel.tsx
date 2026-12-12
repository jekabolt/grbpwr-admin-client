import { useState } from 'react';
import { Button, Input, Select, Text, ToggleSwitch } from 'ui';
import {
  buttonHoles,
  buttonMaterialCatalog,
  buttonSewingOptions,
  resolveButtonSewing,
  buttonSewingRoutes,
  buttonThreadColor,
  type ButtonMaterial,
} from 'components/managers/lekalo/vendor/lib/cloth/material/button-look-v1';
import {
  buttonArticleLabel,
  buttonCatalog,
  buttonholeCatalog,
  defaultUnderbutton,
  type ButtonArticle,
  type ButtonSettings,
} from './button-finishing';
import { ShirtButtonWarehousePicker, type WarehouseButton } from './catalog-picker';
import { buttonholeOutline } from './fasteners';
import { FinishNumberSetting } from './finish-number-setting';

export function ButtonFinishIcon() {
  return <ButtonCatalogIcon style='four-hole' />;
}

function ButtonCatalogIcon({ style }: { style: ButtonSettings['finish']['button'] }) {
  const holes = buttonHoles(style);
  return (
    <svg
      viewBox='0 0 20 20'
      width={18}
      height={18}
      fill='none'
      stroke='currentColor'
      strokeWidth='1.5'
      aria-hidden
    >
      {style === 'toggle' ? (
        <path d='M4 13a3 3 0 010-6h12a3 3 0 010 6H4ZM8 7v6m4-6v6' />
      ) : style === 'frog' ? (
        <path d='M10 10C7 3 2 4 2 8c0 3 4 4 8 2Zm0 0c3-7 8-6 8-2 0 3-4 4-8 2Zm0 0-5 5m5-5 5 5' />
      ) : style === 'covered' ? (
        <path d='M3 12c0-4 3-7 7-7s7 3 7 7v2H3v-2Zm0 0h14' />
      ) : style === 'shank' ? (
        <path d='M3 6h14v4H3V6Zm5 4v3a2 2 0 004 0v-3' />
      ) : (
        <>
          <circle cx={10} cy={10} r={8} />
          {style === 'jeans' && <circle cx={10} cy={10} r={5.5} />}
          {style === 'stud' && <path d='M10 5 14 10 10 15 6 10Z' />}
          {holes.map(([x, y]) => (
            <circle
              key={x + ':' + y}
              cx={10 + x * 8}
              cy={10 - y * 8}
              r={0.75}
              fill='currentColor'
            />
          ))}
        </>
      )}
    </svg>
  );
}

export function ShirtButtonHead({
  finish,
  color,
  radius,
  stroke,
  weight,
  threadColor,
}: {
  finish: ButtonSettings['finish'];
  color: string;
  radius: number;
  stroke: string;
  weight: number;
  threadColor?: string;
}) {
  const shape = finish.button === 'toggle' || finish.button === 'frog';
  const holes = buttonHoles(finish.button);
  const routes = buttonSewingRoutes(finish.button, finish.sewing);
  const thread =
    threadColor ??
    '#' +
      buttonThreadColor(Number.parseInt(color.slice(1), 16))
        .toString(16)
        .padStart(6, '0');
  return (
    <>
      <ellipse
        rx={radius * (shape ? 1.45 : 1)}
        ry={radius * (shape ? 0.52 : 1)}
        fill={color}
        stroke={stroke}
        strokeWidth={weight}
        vectorEffect='non-scaling-stroke'
      />
      {holes.map(([x, y]) => (
        <circle
          key={x + ':' + y}
          cx={x * radius}
          cy={-y * radius}
          r={radius * 0.12}
          fill='var(--color-textColor)'
          pointerEvents='none'
        />
      ))}
      {routes.map(([a, b], index) => (
        <line
          key={index}
          x1={a[0] * radius}
          y1={-a[1] * radius}
          x2={b[0] * radius}
          y2={-b[1] * radius}
          stroke={thread}
          strokeWidth={Math.max(radius * 0.08, 0.4)}
          strokeLinecap='round'
          data-button-sewing={resolveButtonSewing(finish.button, finish.sewing) ?? 'Straight'}
          pointerEvents='none'
        />
      ))}
    </>
  );
}

function ButtonPairPreview({ value }: { value: ButtonSettings }) {
  const { finish, diameterMm, holeAngle } = value;
  const backing = finish.underbutton;
  const holeLength = finish.holeLengthMm ?? diameterMm + 3;
  const shapeWidth = finish.button === 'toggle' || finish.button === 'frog' ? 1.45 : 1;
  const scale = 28 / Math.max(diameterMm * shapeWidth, holeLength);
  const accent = 'var(--color-highlightColor)';
  return (
    <figure
      data-button-preview
      className='m-0 grid min-w-0 grid-cols-2 items-center gap-3 border-b border-hairline pb-3'
    >
      <svg
        aria-label='Button and buttonhole preview on the placket'
        role='img'
        viewBox='0 0 220 86'
        className='mx-auto block w-full max-w-[220px]'
      >
        <path
          d='M7 25l19-12q14 15 38 15h34v47H7Z M213 25l-19-12q-14 15-38 15h-34v47h91Z'
          fill='var(--color-pageBg)'
          stroke='var(--color-borderColor)'
          vectorEffect='non-scaling-stroke'
        />
        <path
          d='M91 28v47m38-47v47'
          fill='none'
          stroke='var(--color-labelColor)'
          strokeDasharray='3 3'
          vectorEffect='non-scaling-stroke'
        />
        <path
          d='M98 51h24'
          stroke={accent}
          strokeDasharray='2 3'
          strokeOpacity={0.45}
          vectorEffect='non-scaling-stroke'
        />
        <g transform='translate(73 51)'>
          <ShirtButtonHead
            finish={finish}
            color='var(--color-bgColor)'
            radius={(diameterMm * scale) / 2}
            stroke='currentColor'
            weight={1}
            threadColor={accent}
          />
        </g>
        <polyline
          transform={`translate(147 51) scale(${scale})`}
          points={buttonholeOutline(finish.hole, holeLength, holeAngle, { x: 0, y: 0 })
            .map(({ x, y }) => x + ',' + -y)
            .join(' ')}
          fill='none'
          stroke={accent}
          strokeWidth={1.5}
          vectorEffect='non-scaling-stroke'
        />
      </svg>
      <figcaption className='min-w-0'>
        <dl className='m-0 divide-y divide-hairline text-micro'>
          <div className='flex items-center justify-between gap-2 py-1.5'>
            <dt className='flex items-center gap-1.5'>
              {finish.material !== 'cloth' && (
                <span
                  aria-label='Button colour'
                  role='img'
                  className='size-2 shrink-0 border border-borderColor'
                  style={{ backgroundColor: finish.color }}
                />
              )}
              Button
            </dt>
            <dd className='m-0 shrink-0 tabular-nums'>Ø {Number(diameterMm.toFixed(2))} mm</dd>
          </div>
          <div className='flex items-center justify-between gap-2 py-1.5'>
            <dt>Buttonhole</dt>
            <dd className='m-0 shrink-0 tabular-nums'>{Number(holeLength.toFixed(2))} mm</dd>
          </div>
          {backing && (
            <div className='flex items-center justify-between gap-2 py-1.5'>
              <dt>Underbutton</dt>
              <dd className='m-0 shrink-0 tabular-nums'>
                Ø {Number(backing.diameterMm.toFixed(2))} mm
              </dd>
            </div>
          )}
        </dl>
      </figcaption>
    </figure>
  );
}

const sizes = [14, 16, 18, 20, 22, 24, 28, 30, 32, 36, 40, 44, 48, 54, 60];

function WarehouseLink({
  article,
  title,
  expanded,
  onToggle,
  onClear,
}: {
  article?: ButtonArticle;
  title: string;
  expanded: boolean;
  onToggle: () => void;
  onClear: () => void;
}) {
  return (
    <div className='flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1'>
      {article && <span className='break-words text-micro'>{buttonArticleLabel(article)}</span>}
      <Button
        type='button'
        size='xs'
        variant='underline'
        aria-expanded={expanded}
        onClick={onToggle}
      >
        {expanded ? 'Close warehouse' : article ? 'Change article' : title}
      </Button>
      {article && (
        <Button type='button' size='xs' variant='underline' onClick={onClear}>
          Unlink
        </Button>
      )}
    </div>
  );
}

export function ButtonFinishFields({
  value,
  onChange,
  onInvalid,
}: {
  value: ButtonSettings;
  onChange: (choice: ButtonSettings) => void;
  onInvalid: (field: 'diameter' | 'angle' | 'underbutton', invalid: boolean) => void;
}) {
  const [warehouse, setWarehouse] = useState<'button' | 'underbutton'>();
  const standardSize = sizes.find((size) => Math.abs(value.diameterMm - size * 0.635) < 0.005);
  const [customSize, setCustomSize] = useState(standardSize === undefined);
  const [stockSelection, setStockSelection] = useState({ button: 0, underbutton: 0 });
  const material = value.finish.material ?? 'glossy-resin';
  const options = buttonSewingOptions(value.finish.button);
  const backing = value.finish.underbutton;
  const finish = (patch: Partial<ButtonSettings['finish']>) =>
    onChange({ ...value, finish: { ...value.finish, ...patch } });
  const buttonSize = (diameterMm: number) =>
    onChange({
      ...value,
      diameterMm,
      width: value.lockWidth ? diameterMm : value.width,
    });

  function pickButton(picked: WarehouseButton) {
    if (warehouse === 'underbutton' && backing) {
      setStockSelection((prior) => ({ ...prior, underbutton: prior.underbutton + 1 }));
      onInvalid('underbutton', false);
      finish({
        underbutton: {
          ...backing,
          article: picked.article,
          button: picked.button ?? backing.button,
          diameterMm: picked.diameterMm ?? backing.diameterMm,
          color: picked.color ?? backing.color,
        },
      });
    } else {
      setStockSelection((prior) => ({ ...prior, button: prior.button + 1 }));
      const button = picked.button ?? value.finish.button;
      const diameterMm = picked.diameterMm ?? value.diameterMm;
      setCustomSize(!sizes.some((size) => Math.abs(diameterMm - size * 0.635) < 0.005));
      onInvalid('diameter', false);
      onChange({
        ...value,
        diameterMm,
        width: value.lockWidth ? diameterMm : value.width,
        finish: {
          ...value.finish,
          button,
          article: picked.article,
          sewing: resolveButtonSewing(button, value.finish.sewing),
          color: picked.color ?? value.finish.color,
        },
      });
    }
    setWarehouse(undefined);
  }

  return (
    <div className='grid gap-3'>
      <ButtonPairPreview value={value} />
      <div className='grid gap-3'>
        <div className='grid grid-cols-2 gap-2'>
          <label className='grid min-w-0 gap-1 text-micro'>
            Button style
            <Select
              name='button-style'
              aria-label='Button style'
              value={value.finish.button}
              items={buttonCatalog.map(([value, label]) => ({ value, label }))}
              onValueChange={(selected) => {
                const button = selected as ButtonSettings['finish']['button'];
                finish({ button, sewing: resolveButtonSewing(button, value.finish.sewing) });
              }}
            />
          </label>
          <label className='grid min-w-0 gap-1 text-micro'>
            Size
            <Select
              name='button-size'
              aria-label='Button size'
              value={customSize ? 'custom' : String(standardSize)}
              items={[
                ...sizes.map((size) => ({
                  value: String(size),
                  label: size + 'L · ' + (size * 0.635).toFixed(2) + ' mm',
                })),
                { value: 'custom', label: 'Custom diameter' },
              ]}
              onValueChange={(size) => {
                setCustomSize(size === 'custom');
                onInvalid('diameter', false);
                if (size !== 'custom') buttonSize(Number(size) * 0.635);
              }}
            />
          </label>
          {customSize && (
            <FinishNumberSetting
              key={stockSelection.button}
              label='Diameter (mm)'
              value={value.diameterMm}
              min={3}
              max={60}
              error='Enter 3–60 mm.'
              onChange={buttonSize}
              onInvalid={(invalid) => onInvalid('diameter', invalid)}
            />
          )}
        </div>
        <WarehouseLink
          article={value.finish.article}
          title='Choose from warehouse'
          expanded={warehouse === 'button'}
          onToggle={() => setWarehouse(warehouse === 'button' ? undefined : 'button')}
          onClear={() => finish({ article: undefined })}
        />
        {warehouse === 'button' && <ShirtButtonWarehousePicker onPick={pickButton} />}
        <div className='grid grid-cols-2 gap-2 border-t border-hairline pt-3'>
          <label className='grid min-w-0 gap-1 text-micro'>
            Buttonhole
            <Select
              name='buttonhole-style'
              aria-label='Buttonhole style'
              value={value.finish.hole}
              items={buttonholeCatalog.map(([value, label]) => ({
                value,
                label: label.replace(' buttonhole', ''),
              }))}
              onValueChange={(hole) => finish({ hole: hole as ButtonSettings['finish']['hole'] })}
            />
          </label>
          {options.length > 0 && (
            <label className='grid min-w-0 gap-1 text-micro'>
              Stitching
              <Select
                name='button-stitching'
                aria-label='Button stitching'
                value={resolveButtonSewing(value.finish.button, value.finish.sewing)}
                items={options.map((value) => ({ value, label: value }))}
                onValueChange={(sewing) =>
                  finish({ sewing: options.find((option) => option === sewing) })
                }
              />
            </label>
          )}
        </div>
      </div>
      <details className='border-t border-hairline pt-2'>
        <summary className='cursor-pointer py-1 text-micro'>Material, colour and angle</summary>
        <div className='mt-2 grid grid-cols-2 gap-2'>
          <label className='grid min-w-0 gap-1 text-micro'>
            Material
            <Select
              name='button-material'
              aria-label='Button material'
              value={material}
              items={(Object.keys(buttonMaterialCatalog) as ButtonMaterial[]).map((value) => ({
                value,
                label: buttonMaterialCatalog[value].label,
              }))}
              onValueChange={(selected) => {
                const material = selected as ButtonMaterial;
                finish({ material, color: buttonMaterialCatalog[material].color });
              }}
            />
          </label>
          {material !== 'cloth' && (
            <label className='grid min-w-0 gap-1 text-micro'>
              Colour
              <Input
                type='color'
                value={value.finish.color}
                onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                  finish({ color: event.target.value })
                }
              />
            </label>
          )}
          <FinishNumberSetting
            label='Buttonhole angle from crossgrain (°)'
            value={value.holeAngle}
            min={-360}
            max={360}
            error='Enter −360° to 360°.'
            onChange={(holeAngle) => onChange({ ...value, holeAngle })}
            onInvalid={(invalid) => onInvalid('angle', invalid)}
          />
        </div>
      </details>
      <div className='grid gap-2 border-t border-hairline pt-2'>
        <ToggleSwitch
          label='Underbutton'
          checked={!!backing}
          onCheckedChange={(enabled) => {
            if (!enabled) {
              if (warehouse === 'underbutton') setWarehouse(undefined);
              onInvalid('underbutton', false);
            }
            finish({
              underbutton: enabled
                ? { ...defaultUnderbutton, diameterMm: Math.min(8, value.diameterMm) }
                : undefined,
            });
          }}
        />
        {backing && (
          <>
            <Text component='p' size='micro'>
              Backing button on the inside, directly behind each button.
            </Text>
            <div className='grid grid-cols-2 gap-2'>
              <FinishNumberSetting
                key={stockSelection.underbutton}
                label='Underbutton diameter (mm)'
                value={backing.diameterMm}
                min={3}
                max={60}
                error='Enter 3–60 mm.'
                onChange={(diameterMm) => finish({ underbutton: { ...backing, diameterMm } })}
                onInvalid={(invalid) => onInvalid('underbutton', invalid)}
              />
              <label className='grid min-w-0 gap-1 text-micro'>
                Underbutton style
                <Select
                  name='underbutton-style'
                  aria-label='Underbutton style'
                  value={backing.button}
                  items={buttonCatalog.slice(0, 3).map(([value, label]) => ({ value, label }))}
                  onValueChange={(button) =>
                    finish({
                      underbutton: {
                        ...backing,
                        button: button as typeof backing.button,
                      },
                    })
                  }
                />
              </label>
            </div>
            <WarehouseLink
              article={backing.article}
              title='Choose underbutton from warehouse'
              expanded={warehouse === 'underbutton'}
              onToggle={() => setWarehouse(warehouse === 'underbutton' ? undefined : 'underbutton')}
              onClear={() => finish({ underbutton: { ...backing, article: undefined } })}
            />
            {warehouse === 'underbutton' && <ShirtButtonWarehousePicker onPick={pickButton} />}
          </>
        )}
      </div>
    </div>
  );
}

export function ButtonStandFields({
  value,
  onChange,
}: {
  value: ButtonSettings;
  onChange: (value: ButtonSettings) => void;
}) {
  return (
    <div className='grid gap-2'>
      <div className='grid grid-cols-2 gap-2'>
        {(
          [
            ['diameterMm', 'Button diameter (mm)', 3, 60],
            ['width', 'Stand width (mm)', 3, 100],
            ['count', 'Buttons', 1, 30],
            ['first', 'First from end (mm)', 0, 1000],
            ['last', 'Last from end (mm)', 0, 1000],
          ] as const
        ).map(([field, label, min, max]) => (
          <label key={field} className='grid gap-1 text-micro'>
            {label}
            <Input
              type='number'
              min={min}
              max={max}
              step={field === 'count' ? 1 : 'any'}
              disabled={
                (field === 'width' && value.lockWidth) ||
                (value.standOnly && ['count', 'first', 'last'].includes(field))
              }
              defaultValue={field === 'width' ? undefined : value[field]}
              value={field === 'width' ? Number(value.width.toFixed(2)) : undefined}
              onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                const next = Number(event.target.value);
                if (next >= min && next <= max && (field !== 'count' || Number.isInteger(next))) {
                  onChange({
                    ...value,
                    [field]: next,
                    width:
                      field === 'diameterMm' && value.lockWidth
                        ? next
                        : field === 'width'
                          ? next
                          : value.width,
                  });
                }
              }}
            />
          </label>
        ))}
      </div>
      <ToggleSwitch
        label='Use button diameter for stand width'
        checked={value.lockWidth}
        onCheckedChange={(lockWidth) =>
          onChange({ ...value, lockWidth, width: lockWidth ? value.diameterMm : value.width })
        }
      />
      <ToggleSwitch
        label='Stand only'
        checked={value.standOnly}
        onCheckedChange={(standOnly) => onChange({ ...value, standOnly })}
      />
      <ToggleSwitch
        label='Start from other end'
        checked={value.mirror}
        onCheckedChange={(mirror) => onChange({ ...value, mirror })}
      />
    </div>
  );
}
