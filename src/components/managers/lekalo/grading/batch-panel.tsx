import { useMemo, useState } from 'react';
import { Button, EmptyCell, Input, Select, Textarea, ViewSwitch } from 'ui';
import { batchOperations, cellRange, sameCell, type Batch, type GradeCell } from './batch';
import { readPieceGrading, type PieceGrading, type GradeEditPreview } from './operations';
import { linkedIds } from './groups';
import type { GradeMode } from './rules';
import { signed, strip } from './panels';
import { seriesOf } from './height-grid';

export type Selection = Batch & {
  model: PieceGrading;
  pick: 'range' | 'add';
  extend: boolean;
  handle?: 'first' | 'last';
};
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

export function OtherGradeChanges({ edit, hidden }: { edit: GradeEditPreview; hidden: boolean }) {
  const { model, changes, affected, pieces } = edit;
  const { sheet, fixture } = model;
  const names = pieces.map((id) => fixture.pieceDisplayNames.get(id) ?? id).join(' + ');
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
  const details = [...changes].flatMap(([size, outline]) => {
    const ring = model.rings.get(size)!;
    return (affected?.get(size) ?? []).map((id) => {
      const before = ring.anchors.get(id)!;
      const after = outline[ring.vertices.indexOf(ring.bindings.get(id)!)];
      const link = sheet.anchors.find((a) => a.id === id)?.links.find((l) => l.size === size);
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
  selection,
  onChange,
  points,
  onPreview,
  onCancel,
}: {
  selection: Selection;
  onChange: (s: Selection) => void;
  points: string[];
  onPreview: () => void;
  onCancel: () => void;
}) {
  const [more, setMore] = useState(false);
  const { operation, points: ids, cells } = selection;
  const factor = operation === 'multiply' || operation === 'divide';
  const number = factor || operation === 'set' || operation === 'add' || operation === 'subtract';
  const paste = operation === 'paste';
  const { model, sourcePiece } = selection;
  const primary = model.sheet.pieceId;
  const [piece, setPiece] = useState(primary);
  const here = piece === primary;
  const targets = here ? ids : selection.across?.get(piece) ?? [];
  const blocked = new Set(linkedIds(model.workspace, primary).filter((id) => id !== primary));
  for (const id of selection.across?.keys() ?? []) {
    for (const key of linkedIds(model.workspace, id)) if (key !== id) blocked.add(key);
  }
  const other = useMemo(() => {
    if (here) return { ids: points };
    try {
      const { sheet } = readPieceGrading(model.fixture, model.workspace, piece);
      if (sheet.constant) return { ids: [], reason: 'Fixed size' };
      return { ids: sheet.anchors.map((a) => a.id), reason: 'Match points on this piece first.' };
    } catch (error) {
      return { ids: [], reason: error instanceof Error ? error.message : 'Review the size group.' };
    }
  }, [here, model, piece, points]);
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
      {more && (
        <div className={strip}>
          {model.fixture.pieces.length > 1 && (
            <Select
              native
              className='max-w-40'
              value={piece}
              aria-label='Target piece'
              onChange={(event) => setPiece(event.target.value)}
            >
              {model.fixture.pieces.map(({ pieceId: id }) => (
                <option key={id} value={id} disabled={blocked.has(id)}>
                  {model.fixture.pieceDisplayNames.get(id) ?? id}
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
          {!other.ids.length && <span>{other.reason}</span>}
          {other.ids.map((id) => (
            <Button
              type='button'
              size='xs'
              key={id}
              aria-disabled={here && id === ids[0]}
              aria-pressed={targets.includes(id)}
              variant={targets.includes(id) ? 'main' : 'secondary'}
              onClick={() => {
                if (here && id === ids[0]) return;
                const next = targets.includes(id)
                  ? targets.filter((p) => p !== id)
                  : [...targets, id];
                if (here) update({ points: next });
                else {
                  const across = new Map(selection.across);
                  if (next.length) across.set(piece, next);
                  else across.delete(piece);
                  update({ across });
                }
              }}
            >
              {id}
            </Button>
          ))}
        </div>
      )}
      <div className='flex items-center min-w-0'>
        <div className={strip + ' flex-1 flex-wrap max-h-32 overflow-y-auto'}>
          <Button
            type='button'
            size='xs'
            variant={more ? 'main' : 'secondary'}
            aria-pressed={more}
            onClick={() => setMore(!more)}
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
