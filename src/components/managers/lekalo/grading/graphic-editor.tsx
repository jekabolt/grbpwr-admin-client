import { Button, EmptyCell, Input, Select } from 'ui';
import { type GraphicEntry, editGraphic, type GraphicView } from './graphics';
import { gradeNumber } from './rules';
import { strip } from './panels';
export function GraphicReview({
  entry,
  rows,
}: {
  entry: GraphicEntry;
  rows?: ReadonlyMap<string, GraphicView>;
}) {
  const { sheet } = entry.model;
  const sizes = [sheet.projectSize ?? sheet.base, entry.size];
  const metrics: [string, (g: GraphicView) => number][] = [
    ['CENTER X', (g) => g.at.x],
    ['CENTER Y', (g) => g.at.y],
    ['WIDTH', (g) => g.p.widthMm],
    ['HEIGHT', (g) => g.p.heightMm],
    ['ANGLE °', (g) => g.p.rotationDeg],
  ];
  return (
    <div
      className='grade-matrix min-h-0 min-w-0 overflow-auto bg-bgColor'
      data-grade-graphic-review=''
    >
      <div className={strip + ' sticky top-0 bg-bgColor border-b border-hairline'}>
        GRAPHIC <span className='ml-auto text-labelColor'>mm</span>
      </div>
      <div className='grid grid-cols-3 gap-x-1 gap-y-2 p-2 text-right tabular-nums'>
        <span className='text-left text-labelColor'>SIZE</span>
        {sizes.map((s) => (
          <span key={s}>{s}</span>
        ))}
        {metrics.map(([label, read]) => (
          <div key={label} className='contents'>
            <span className='text-left text-labelColor'>{label}</span>
            {sizes.map((s) => {
              const g = rows?.get(s);
              return <span key={s}>{g ? read(g).toFixed(2) : <EmptyCell />}</span>;
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
export function GraphicEditor({
  entry: e,
  preview,
  name,
  lens,
  onEdit,
  toggle,
  cancel,
  apply,
  remove,
}: {
  entry: GraphicEntry;
  preview?: GraphicView;
  name?: string;
  lens: boolean;
  onEdit: (v: GraphicEntry) => void;
  toggle: () => void;
  cancel: () => void;
  apply: () => void;
  remove: () => void;
}) {
  const sheet = e.model.sheet;
  const old = sheet.prints?.find((p) => p.size === e.size);
  const linked = sheet.anchors.filter((a) =>
    [sheet.projectSize ?? sheet.base, e.size].every((s) => a.links.some((l) => l.size === s)),
  );
  const patch = (p: Partial<GraphicEntry>) => onEdit({ ...e, ...p });
  const ratio = (gradeNumber(e.widthMm) ?? 0) / (gradeNumber(e.heightMm) ?? 0);
  function number(key: 'xMm' | 'yMm' | 'widthMm' | 'heightMm' | 'rotationDeg', label: string) {
    return (
      <label className='flex items-center gap-1'>
        {label}
        <Input
          className='w-20'
          inputMode='decimal'
          aria-label={'Graphic ' + key}
          value={e[key]}
          onChange={(ev) => onEdit(editGraphic(e, key, ev.target.value))}
        />
      </label>
    );
  }
  return (
    <div className='flex min-w-0 items-center'>
      <div className='flex-1 min-w-0 max-h-48 overflow-y-auto'>
        <div className={strip + ' flex-wrap'}>
          <span className='max-w-40 truncate' title={name}>
            {name ?? 'MISSING PNG'}
          </span>
          <Select
            native
            className='max-w-36'
            aria-label='Graphic origin'
            value={e.anchor ?? ''}
            onChange={(ev) => patch({ anchor: ev.target.value || undefined })}
          >
            <option value=''>CUT CENTER</option>
            {linked.map((a) => (
              <option key={a.id} value={a.id}>
                FOLLOW {a.id}
              </option>
            ))}
          </Select>
          {number('xMm', 'X')}
          {number('yMm', 'Y')} mm
          <Button
            type='button'
            size='xs'
            variant={lens ? 'main' : 'secondary'}
            aria-pressed={lens}
            onClick={toggle}
          >
            LENS
          </Button>
          {preview && (
            <span className='text-labelColor tabular-nums' data-grade-print-center=''>
              {preview.clipped ? 'CLIPPED · ' : ''}
              {preview.at.x.toFixed(1)} / {preview.at.y.toFixed(1)} mm
            </span>
          )}
        </div>
        <div className={strip + ' flex-wrap'}>
          {number('widthMm', 'W')}
          {number('heightMm', 'H')}
          <Button
            type='button'
            size='xs'
            variant={e.linked ? 'main' : 'secondary'}
            aria-pressed={e.linked}
            disabled={!e.linked && (!Number.isFinite(ratio) || ratio <= 0)}
            onClick={() => patch(e.linked ? { linked: false } : { linked: true, ratio })}
          >
            LINK W/H
          </Button>
          {number('rotationDeg', '°')}
          {(['flipX', 'flipY', 'repeat'] as const).map((key) => (
            <Button
              type='button'
              size='xs'
              key={key}
              variant={e[key] ? 'main' : 'secondary'}
              aria-pressed={e[key]}
              onClick={() => patch({ [key]: !e[key] })}
            >
              {key === 'repeat' ? 'REPEAT' : key === 'flipX' ? 'FLIP X' : 'FLIP Y'}
            </Button>
          ))}
          {old && (
            <Button type='button' size='xs' variant='underline' onClick={remove}>
              REMOVE RULE
            </Button>
          )}
        </div>
      </div>
      <div className='flex flex-col items-end gap-1 pr-1'>
        <Button type='button' size='xs' variant='secondary' onClick={cancel}>
          CANCEL
        </Button>
        <Button type='button' size='xs' disabled={!preview} onClick={apply}>
          SET GRAPHIC
        </Button>
      </div>
    </div>
  );
}
