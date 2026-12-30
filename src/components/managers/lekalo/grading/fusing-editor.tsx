import { useState } from 'react';
import { Button, Input, Select, ViewSwitch } from 'ui';
import type { GradeArtwork, ShirtFixture } from '../fixture';
import type { GradeScene } from './view';
import type { PieceGrading, GradeEditPreview } from './operations';
import { previewFusing } from './fusing';
import { gradeNumber } from './rules';
import { strip } from './panels';

export function FusingEditor({
  model,
  fixture,
  scene,
  artwork,
  active,
  enabled,
  onPreview,
  onBack,
}: {
  model: PieceGrading;
  fixture: ShirtFixture;
  scene: GradeScene;
  artwork: ReadonlyMap<string, GradeArtwork>;
  active: string;
  enabled: boolean;
  onPreview: (preview: GradeEditPreview) => void;
  onBack: () => void;
}) {
  const { sheet } = model;
  const base = fixture.authoredInterfacings?.get(sheet.pieceId);
  const sizes = sheet.sizes.filter(
    (s) => s !== (sheet.projectSize ?? sheet.base) && scene.rows.has(s),
  );
  const [size, setSize] = useState(sizes.includes(active) ? active : sizes[0] ?? '');
  const rule = sheet.rows.find((r) => r.size === size)?.fusing;
  const [values, setValues] = useState<{ net?: boolean; inset?: string; width?: string }>({});
  const [error, setError] = useState('');
  if (!base) return null;
  const shape = base.shape;
  const net = values.net ?? rule?.net ?? !!base.insetNet;
  const inset = values.inset ?? String(rule?.insetMm ?? base.insetMm);
  const width =
    values.width ?? String(rule?.widthMm ?? (shape?.mode === 'strip' ? shape.widthMm : ''));
  const protectedSize =
    !enabled || !size || sheet.locked.includes(size) || size === sheet.base || sheet.constant;
  function submit(inherit: boolean) {
    try {
      const insetMm = net ? 0 : gradeNumber(inset);
      const widthMm = shape?.mode === 'strip' ? gradeNumber(width) : undefined;
      if (
        !inherit &&
        (insetMm === undefined ||
          insetMm < 0 ||
          insetMm > 100 ||
          (shape?.mode === 'strip' && (!widthMm || widthMm < 1 || widthMm > 100)))
      )
        throw new Error('Inset 0–100 mm · strip width 1–100 mm.');
      onPreview(
        previewFusing(
          model,
          fixture,
          scene,
          artwork,
          size,
          inherit ? undefined : { net, insetMm: insetMm!, widthMm },
        ),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <div onChange={() => setError('')}>
      <div className={strip}>
        <Button type='button' size='xs' variant='underline' onClick={onBack}>
          ‹ LAYERS
        </Button>
        <span>
          {base.article} · {base.quantity} pcs · {(shape?.mode ?? 'whole').toUpperCase()}
        </span>
        {size && (
          <Select
            native
            className='w-auto max-w-36'
            aria-label='Fusing size'
            value={size}
            onChange={(e) => {
              setSize(e.target.value);
              setValues({});
            }}
          >
            {sizes.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        )}
        <span>{!size ? 'Grade the material first.' : rule ? 'LOCAL' : 'INHERITED'}</span>
        {protectedSize && size && <span>Choose Edit and an unlocked size.</span>}
      </div>
      {size && (
        <div className={strip}>
          {shape?.mode === 'allowance' ? (
            <span>Follows the space between cut and sewing.</span>
          ) : (
            <>
              <ViewSwitch<'cut' | 'net'>
                label='Fusing boundary'
                value={net ? 'net' : 'cut'}
                options={[
                  { value: 'cut', label: 'CUT' },
                  { value: 'net', label: 'SEWING' },
                ]}
                onChange={(v) => {
                  setValues({ ...values, net: v === 'net' });
                  setError('');
                }}
              />
              {!net && (
                <label className='flex items-center gap-1'>
                  INSET{' '}
                  <Input
                    className='w-16'
                    aria-label='Fusing inset (mm)'
                    inputMode='decimal'
                    value={inset}
                    onChange={(e) => setValues({ ...values, inset: e.target.value })}
                  />{' '}
                  mm
                </label>
              )}
              {shape?.mode === 'strip' && (
                <label className='flex items-center gap-1'>
                  WIDTH{' '}
                  <Input
                    className='w-16'
                    aria-label='Strip width (mm)'
                    inputMode='decimal'
                    value={width}
                    onChange={(e) => setValues({ ...values, width: e.target.value })}
                  />{' '}
                  mm
                </label>
              )}
              <Button
                size='xs'
                type='button'
                disabled={protectedSize}
                onClick={() => submit(false)}
              >
                PREVIEW FUSING
              </Button>
            </>
          )}
          {rule && (
            <Button
              size='xs'
              type='button'
              variant='secondary'
              disabled={protectedSize}
              onClick={() => submit(true)}
            >
              INHERIT
            </Button>
          )}
        </div>
      )}
      {error && (
        <div role='alert' className='px-2 text-error'>
          {error}
        </div>
      )}
    </div>
  );
}
