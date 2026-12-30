import { useMemo, useState } from 'react';
import { Button } from 'ui';
import { bboxOf } from 'lib/pattern-import/write/geom';
import type { ShirtFixture } from './fixture';
import type { ShirtPieceEdit } from './piece-edits';
import { productionLayers } from './production-layers';
import { misplacedMarks, type MarkDecision } from './native-marks';

export function NativeReview({
  base,
  id,
  edit,
  change,
  disabled,
}: {
  base: ShirtFixture;
  id: string;
  edit: ShirtPieceEdit;
  change: (changes: Partial<ShirtPieceEdit>) => void;
  disabled: boolean;
}) {
  const [cursor, page] = useState(0);
  const model = useMemo(() => {
    const piece = base.tableProjection.pieces.find((p) => p.pieceId === id);
    if (!piece) return;
    const layers = productionLayers(base, piece);
    const { cut, seam, pendingCut, features } = layers;
    const marks = misplacedMarks({ cut, seam, pendingCut, notches: features?.notches ?? [] });
    return { cut, seam, pendingCut, marks };
  }, [base, id]);
  if (!model) return null;
  const { cut, seam, pendingCut, marks } = model;
  const mark = marks[cursor] ?? marks[0];
  const canConfirm =
    (!seam || pendingCut) &&
    !edit.allowanceMm &&
    !edit.allowanceProfile &&
    !edit.edgeFinishes?.length;
  if (!mark && !canConfirm) return null;
  const decisions = edit.nativeMarks ?? [];
  const choice = decisions.find((d) => d.key === mark?.key);
  const decide = (action: MarkDecision['action']) => {
    if (!mark) return;
    const rest = decisions.filter((d) => d.key !== mark.key);
    const next = choice?.action === action ? rest : [...rest, { action, key: mark.key }];
    change({ nativeMarks: next.length ? next : undefined, importStamp: undefined });
  };
  const occupied =
    mark &&
    marks.some(
      (other) =>
        other.key !== mark.key &&
        decisions.some((d) => d.key === other.key && d.action === 'edge') &&
        Math.hypot(other.q.x - mark.q.x, other.q.y - mark.q.y) < 1.5,
    );
  const box = bboxOf(mark ? [...cut, mark.n.at] : cut);
  const unit = Math.max(box.maxX - box.minX, box.maxY - box.minY) / 130;
  return (
    <div
      data-native-review=''
      className='grid min-w-0 gap-1 border-y border-borderColor py-2 text-small'
    >
      {canConfirm && (
        <>
          <span>
            {pendingCut ? 'Set an allowance from the stitch line.' : 'No verified stitch line.'} If
            both outlines coincide, confirm zero.
          </span>
          <Button
            type='button'
            variant='secondary'
            size='xs'
            className='min-h-11'
            aria-pressed={!!edit.zeroAllowance}
            disabled={disabled}
            onClick={() =>
              change({
                zeroAllowance: edit.zeroAllowance ? undefined : true,
                importStamp: undefined,
              })
            }
          >
            {edit.zeroAllowance ? 'Undo zero allowance' : 'Confirm 0 mm allowance'}
          </Button>
        </>
      )}
      {mark && (
        <>
          <div className='flex items-center justify-between'>
            {marks.length > 1 && (
              <Button
                aria-label='Previous mark'
                type='button'
                variant='secondary'
                className='min-h-11 min-w-11'
                onClick={() => page((cursor + marks.length - 1) % marks.length)}
              >
                ←
              </Button>
            )}
            <span>
              Source mark {marks.indexOf(mark) + 1} / {marks.length}
            </span>
            {marks.length > 1 && (
              <Button
                aria-label='Next mark'
                type='button'
                variant='secondary'
                className='min-h-11 min-w-11'
                onClick={() => page((cursor + 1) % marks.length)}
              >
                →
              </Button>
            )}
          </div>
          <svg
            className='h-36 w-full'
            viewBox={[
              box.minX - 10 * unit,
              -box.maxY - 10 * unit,
              box.maxX - box.minX + 20 * unit,
              box.maxY - box.minY + 20 * unit,
            ].join(' ')}
            aria-label='Source mark and nearest cut edge'
            role='img'
          >
            <g transform='scale(1 -1)' stroke='currentColor' strokeWidth={unit} fill='none'>
              <polygon points={cut.map((p) => p.x + ',' + p.y).join(' ')} />
              <line
                x1={mark.n.at.x}
                y1={mark.n.at.y}
                x2={mark.q.x}
                y2={mark.q.y}
                strokeDasharray={2 * unit}
              />
              <circle cx={mark.q.x} cy={mark.q.y} r={5 * unit} />
              <circle
                cx={mark.n.at.x}
                cy={mark.n.at.y}
                r={3 * unit}
                fill='var(--color-highlightColor)'
                stroke='none'
              />
            </g>
          </svg>
          <span>Original · {mark.d.toFixed(2)} mm to cut</span>
          {mark.inside && (
            <Button
              type='button'
              variant='secondary'
              size='xs'
              className='min-h-11'
              disabled={disabled}
              aria-pressed={choice?.action === 'internal'}
              onClick={() => decide('internal')}
            >
              {choice?.action === 'internal' ? 'Undo internal line' : 'Keep as internal line'}
            </Button>
          )}
          {mark.collision || occupied ? (
            <span>Another notch is at this edge.</span>
          ) : (
            <Button
              type='button'
              variant='secondary'
              size='xs'
              className='min-h-11'
              disabled={disabled}
              aria-pressed={choice?.action === 'edge'}
              onClick={() => decide('edge')}
            >
              {choice?.action === 'edge' ? 'Undo move' : 'Move notch to cut'}
            </Button>
          )}
        </>
      )}
    </div>
  );
}
