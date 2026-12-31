import { useMemo } from 'react';
import { Button, EmptyCell, Input, Select, Textarea, ViewSwitch } from 'ui';
import { batchOperations, cellRange, sameCell, type Batch, type GradeCell } from './batch';
import { readPieceGrading, type PieceGrading, type GradeEditPreview } from './operations';
import { linkedIds } from './groups';
import type { GradeMode } from './rules';
import { signed, strip, gradeShift } from './panels';
import { seriesOf, gridLabel } from './height-grid';

export type Selection = Batch & {
  model: PieceGrading;
  pick: 'range' | 'add';
  extend: boolean;
  handle?: 'first' | 'last';
  inspect?: boolean;
  picker?: { piece: string; nearby?: string[]; focus?: string; query?: string; list?: boolean };
};

// The first point owns the open matrix. Secondary pieces join with the
// first selected point and leave when their last point is removed.
export function pickBatchPoints(selection: Selection, matches: string[]): Selection {
  const { picker, model } = selection;
  if (!picker || !matches.length) return selection;
  const { piece } = picker;
  if (matches.length > 1)
    return { ...selection, picker: { piece, nearby: matches, focus: matches[0] } };
  const id = matches[0];
  const here = piece === model.sheet.pieceId;
  const points = here ? selection.points : selection.across?.get(piece) ?? [];
  const next = points.includes(id) ? points.filter((p) => p !== id) : [...points, id];
  if (here)
    return { ...selection, picker: { piece }, points: id === points[0] ? selection.points : next };
  const across = new Map(selection.across);
  if (next.length) across.set(piece, next);
  else across.delete(piece);
  return { ...selection, picker: { piece }, across };
}

export function startSelection(
  model: PieceGrading,
  id: string,
  mode: GradeMode,
  start?: GradeCell,
  text?: string,
): Selection {
  return {
    model,
    points: [id],
    mode,
    unit: 'mm',
    cells: start ? [start] : [],
    text: text ?? '',
    operation: text ? 'paste' : 'set',
    pick: 'range',
    extend: false,
  };
}

export function BatchCell({
  cell,
  value,
  selection,
  onChange,
  disabled,
}: {
  cell: GradeCell;
  value?: number;
  selection: Selection;
  onChange: (s: Selection) => void;
  disabled: boolean;
}) {
  const { cells, model, pick, extend, operation } = selection;
  const chosen = cells.some((c) => sameCell(c, cell));
  function select(add: boolean, span: boolean, drag = false) {
    const start = cells[0];
    const multi = operation !== 'paste';
    if (multi && start && selection.handle) {
      const range =
        selection.handle === 'first'
          ? cellRange(seriesOf(model), cell, cells[cells.length - 1])
          : cellRange(seriesOf(model), start, cell);
      onChange({ ...selection, cells: range, handle: undefined, extend: false });
    } else if (multi && start && (span || (!add && pick === 'range' && extend))) {
      onChange({ ...selection, cells: cellRange(seriesOf(model), start, cell), extend: drag });
    } else if (multi && (add || pick === 'add')) {
      onChange({
        ...selection,
        cells: chosen ? cells.filter((c) => !sameCell(c, cell)) : [...cells, cell],
        extend: false,
      });
    } else onChange({ ...selection, cells: [cell], extend: multi });
  }
  return (
    <Button
      type='button'
      size='xs'
      variant={chosen ? 'main' : 'surface'}
      className='w-full select-none'
      aria-label={['Select', cell.size, cell.axis.toUpperCase()].join(' ')}
      aria-pressed={chosen}
      disabled={disabled}
      onMouseDown={(e) => {
        if (e.button === 0 && !disabled && e.nativeEvent.detail > 0)
          select(e.metaKey || e.ctrlKey, e.shiftKey);
      }}
      onMouseEnter={(e) => {
        if (
          e.buttons === 1 &&
          pick === 'range' &&
          operation !== 'paste' &&
          !disabled &&
          !e.ctrlKey &&
          !e.metaKey
        )
          select(false, true, true);
      }}
      onMouseUp={() => {
        if (cells.length > 1 && extend) onChange({ ...selection, extend: false });
      }}
      onClick={(e) => {
        if (e.detail === 0) select(e.metaKey || e.ctrlKey, e.shiftKey);
      }}
      onPaste={(e) => {
        e.preventDefault();
        onChange({
          ...selection,
          cells: [cell],
          text: e.clipboardData.getData('text/plain'),
          operation: 'paste',
        });
      }}
    >
      {value === undefined ? <EmptyCell /> : signed(value)}
    </Button>
  );
}

export function GradeChanges({
  edit,
  hidden,
  names,
  visible,
  grouped,
}: {
  edit: GradeEditPreview;
  hidden: boolean;
  names: string;
  visible: readonly string[];
  grouped: boolean;
}) {
  const { model, changes, affected } = edit;
  const { sheet } = model;
  if (edit.facingSheet)
    return (
      <span className='block' data-grade-review={sheet.pieceId}>
        {names} · FACING{hidden ? ' · HIDDEN' : ''} ·{' '}
        {edit.targets
          .map(
            (s) =>
              s +
              ' ' +
              edit.facingSheet!.rows.find((r) => r.size === s)!.facing!.length.toFixed(2) +
              ' mm',
          )
          .join(' / ')}
      </span>
    );
  const byChange = new Map<string, string[]>();
  const details = [...changes].flatMap(([size, outline]) => {
    const ring = model.rings.get(size)!;
    return (affected?.get(size) ?? []).flatMap((id) => {
      const before = ring.anchors.get(id)!;
      const after = outline[ring.vertices.indexOf(ring.bindings.get(id)!)];
      const link = sheet.anchors.find((a) => a.id === id)?.links.find((l) => l.size === size);
      if (grouped) {
        const label =
          id +
          ' · ' +
          gradeShift(before, after) +
          (link?.ruleId && !link.exception ? ' · Exception to rule ' + link.ruleId : '');
        const sizes = byChange.get(label) ?? [];
        sizes.push(gridLabel(sheet, size) + (visible.includes(size) ? '' : ' (hidden)'));
        byChange.set(label, sizes);
        return [];
      }
      return (
        size +
        ' / ' +
        id +
        ' Δ ' +
        signed(after.x - before.x) +
        ', ' +
        signed(after.y - before.y) +
        (link?.ruleId && !link.exception ? ' · LOCAL OVERRIDE OF RULE ' + link.ruleId : '')
      );
    });
  });
  if (byChange.size)
    return (
      <span className='block' data-grade-review={sheet.pieceId}>
        {[...byChange].map(([label, sizes]) => (
          <span key={label} className='block'>
            {sizes.join(', ')} · {names} · {label}
          </span>
        ))}
      </span>
    );
  return (
    <span className='block' data-grade-review={sheet.pieceId}>
      {names} · FROM {sheet.base}
      {hidden ? ' · HIDDEN' : ''} ·{' '}
      {details.length
        ? details.join(' · ') + ' mm'
        : changes.size
          ? 'CURVE · ' + [...changes.keys()].join(', ')
          : 'UNCHANGED'}
    </span>
  );
}

export function BatchCommands({
  distances,
  target,
  reason,
  selection,
  onChange,
  points,
  onPreview,
  onCancel,
}: {
  selection: Selection;
  onChange: (s: Selection) => void;
  target?: PieceGrading;
  distances?: ReadonlyMap<string, number>;
  reason?: string;
  points: string[];
  onPreview: () => void;
  onCancel: () => void;
}) {
  const { picker } = selection;
  const { operation, points: ids, cells } = selection;
  const factor = operation === 'multiply' || operation === 'divide';
  const number = factor || operation === 'set' || operation === 'add' || operation === 'subtract';
  const paste = operation === 'paste';
  const { model, sourcePiece } = selection;
  const primary = model.sheet.pieceId;
  const piece = picker?.piece ?? primary;
  const here = piece === primary;
  const targets = here ? ids : selection.across?.get(piece) ?? [];
  const blocked = new Set(linkedIds(model.workspace, primary).filter((id) => id !== primary));
  for (const id of selection.across?.keys() ?? []) {
    for (const key of linkedIds(model.workspace, id)) if (key !== id) blocked.add(key);
  }
  const all = here ? points : target?.sheet.anchors.map((a) => a.id) ?? [];
  const query = picker?.query?.trim().toLowerCase();
  const compact = all.length > 16 && !picker?.nearby && !query;
  const choices =
    picker?.nearby ??
    (query
      ? all.filter((id) => id.toLowerCase().includes(query))
      : compact && !picker?.list
        ? targets
        : all);
  const otherCount = Array.from(selection.across?.values() ?? []).reduce(
    (n, row) => n + row.length,
    0,
  );
  const available = useMemo(() => {
    if (!sourcePiece || sourcePiece === model.sheet.pieceId) return points;
    try {
      return readPieceGrading(model.fixture, model.workspace, sourcePiece).sheet.anchors.map(
        (a) => a.id,
      );
    } catch {
      return [];
    }
  }, [model, points, sourcePiece]);
  const start = cells[0];
  function update(patch: Partial<Selection>) {
    onChange({ ...selection, ...patch });
  }
  return (
    <>
      {picker && (
        <div
          className='flex min-w-0 items-center gap-1 px-2 py-1 border-b border-hairline'
          data-batch-picker={piece}
        >
          {!picker.nearby && model.fixture.pieces.length > 1 && (
            <Select
              native
              className='max-w-40'
              value={piece}
              aria-label='Target piece'
              onChange={(event) =>
                update({ picker: { piece: event.target.value }, inspect: false })
              }
            >
              {model.fixture.pieces.map(({ pieceId: id }) => (
                <option key={id} value={id} disabled={blocked.has(id)}>
                  {model.fixture.pieceDisplayNames.get(id) ??
                    model.fixture.panelLayout?.labels?.[id] ??
                    id}
                  {blocked.has(id)
                    ? ' · LINKED'
                    : id === primary
                      ? ' · ' + ids.length
                      : selection.across?.has(id)
                        ? ' · ' + selection.across.get(id)!.length
                        : ''}
                </option>
              ))}
            </Select>
          )}

          {picker.nearby ? (
            <Button
              size='xs'
              type='button'
              variant='secondary'
              onClick={() => update({ picker: { piece } })}
            >
              ‹ BACK
            </Button>
          ) : (
            all.length > 16 && (
              <Input
                inputMode='search'
                aria-label='Find point'
                className='w-28'
                placeholder='Find point'
                value={picker.query ?? ''}
                onChange={(event) => update({ picker: { piece, query: event.target.value } })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && query && choices.length === 1)
                    onChange(pickBatchPoints(selection, [choices[0]]));
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    update({ picker: { piece } });
                  }
                }}
              />
            )
          )}
          {compact && (
            <Button
              type='button'
              size='xs'
              variant={picker.list ? 'main' : 'secondary'}
              aria-pressed={!!picker.list}
              onClick={() => update({ picker: { piece, list: !picker.list } })}
            >
              ALL POINTS
            </Button>
          )}
          <div
            className={strip + ' flex-1'}
            key={JSON.stringify([piece, query, picker.nearby, picker.list])}
          >
            {compact && !picker.list && !targets.length ? (
              <span>{reason ?? 'Pick on the cut'}</span>
            ) : (
              !choices.length && (
                <span>
                  {reason ?? (query ? 'No matching points' : 'Match points on this piece first.')}
                </span>
              )
            )}
            {distances && (
              <span className='inline-flex items-center gap-1'>
                <span className='size-2 bg-textColor' aria-hidden='true' /> From corner · mm
              </span>
            )}
            {(distances ? [...distances.keys()] : choices).map((id) => (
              <Button
                type='button'
                size='xs'
                key={id}
                aria-label={
                  distances ? id + ' · ' + distances.get(id)!.toFixed(2) + ' mm from corner' : id
                }
                data-batch-option={id}
                aria-disabled={here && id === ids[0]}
                aria-pressed={targets.includes(id)}
                variant={targets.includes(id) ? 'main' : 'secondary'}
                onPointerEnter={(e) => {
                  if (e.pointerType === 'mouse') update({ picker: { ...picker, focus: id } });
                }}
                onPointerLeave={() => {
                  if (picker.focus === id) update({ picker: { ...picker, focus: undefined } });
                }}
                onFocus={() => update({ picker: { ...picker, focus: id } })}
                onBlur={() => {
                  if (picker.focus === id) update({ picker: { ...picker, focus: undefined } });
                }}
                onClick={() => onChange(pickBatchPoints(selection, [id]))}
              >
                {distances ? (
                  <span className='flex flex-col items-center tabular-nums'>
                    <strong>{distances.get(id)!.toFixed(2)}</strong>
                    <span>{id}</span>
                  </span>
                ) : (
                  id
                )}
              </Button>
            ))}
          </div>
        </div>
      )}
      <div className='flex items-center min-w-0'>
        <div className={strip + ' flex-1 flex-wrap max-h-32 overflow-y-auto'}>
          <Button
            type='button'
            size='xs'
            variant={picker ? 'main' : 'secondary'}
            aria-pressed={!!picker}
            onClick={() =>
              update({ picker: picker ? undefined : { piece: primary }, inspect: false })
            }
          >
            POINTS · {ids.length + otherCount}
            {otherCount ? ' / ' + (1 + selection.across!.size) + ' PCS' : ''}
          </Button>
          <Select
            native
            aria-label='Batch operation'
            className='w-auto max-w-36'
            value={operation}
            onChange={(e) => {
              const op = e.target.value as Batch['operation'];
              update({
                operation: op,
                handle: undefined,
                text: '',
                cells: op === 'paste' ? cells.slice(0, 1) : cells,
                extend: false,
              });
            }}
          >
            {batchOperations.map((op) => (
              <option key={op} value={op}>
                {op.toUpperCase()}
              </option>
            ))}
          </Select>
          {number && (
            <Input
              aria-label='Batch value'
              className='w-24'
              inputMode='decimal'
              value={selection.text}
              placeholder={factor ? 'Factor' : 'Value'}
              onChange={(e) => update({ text: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onPreview();
              }}
            />
          )}
          {paste && (
            <>
              <Textarea
                aria-label='Paste grade values'
                className='w-40'
                rows={2}
                autoGrow={false}
                placeholder='Paste cells here'
                value={selection.text}
                onChange={(e) => update({ text: e.target.value })}
              />
              <ViewSwitch
                label='Paste orientation'
                value={selection.transpose ? 'cols' : 'rows'}
                onChange={(v) => update({ transpose: v === 'cols' })}
                options={[
                  { value: 'rows', label: 'SIZE ↓' },
                  { value: 'cols', label: 'SIZE →' },
                ]}
              />
            </>
          )}
          {(paste || number) && !factor && (
            <Select
              native
              aria-label='Batch unit'
              className='w-auto max-w-20'
              value={selection.unit}
              onChange={(e) => update({ unit: e.target.value as Batch['unit'] })}
            >
              {['mm', 'cm', 'in'].map((unit) => (
                <option key={unit}>{unit}</option>
              ))}
            </Select>
          )}
          {operation === 'copy point' && (
            <>
              <Select
                native
                className='max-w-40'
                aria-label='Batch source piece'
                value={sourcePiece ?? model.sheet.pieceId}
                onChange={(e) => update({ sourcePiece: e.target.value, source: undefined })}
              >
                {model.fixture.pieces.map(({ pieceId }) => (
                  <option key={pieceId} value={pieceId}>
                    {model.fixture.pieceDisplayNames.get(pieceId) ?? pieceId}
                  </option>
                ))}
              </Select>
              <Select
                native
                aria-label='Batch source'
                className='w-auto max-w-36'
                value={selection.source ?? ''}
                onChange={(e) => update({ source: e.target.value })}
              >
                <option value=''>{available.length ? 'FROM POINT' : 'NO MATCHED POINTS'}</option>
                {available.map((id) => (
                  <option key={id}>{id}</option>
                ))}
              </Select>
              <Select
                native
                aria-label='Reflect across axis'
                className='w-auto max-w-40'
                value={selection.reflect ?? ''}
                onChange={(e) =>
                  update({ reflect: e.target.value ? (e.target.value as 'x' | 'y') : undefined })
                }
              >
                <option value=''>AS IS</option>
                <option value='x'>ACROSS X · −Y</option>
                <option value='y'>ACROSS Y · −X</option>
              </Select>
            </>
          )}
          {start
            ? (paste ? 'START ' : cells.length + ' CELLS · ') +
              start.size +
              ' ' +
              start.axis.toUpperCase()
            : paste
              ? 'Pick start cell'
              : 'Pick first and last cells'}
        </div>
        <div className='flex shrink-0 items-center gap-1 pr-2'>
          <Button type='button' size='xs' variant='secondary' onClick={onCancel}>
            CANCEL
          </Button>
          <Button type='button' size='xs' disabled={!start} onClick={onPreview}>
            PREVIEW
          </Button>
        </div>
      </div>
    </>
  );
}
