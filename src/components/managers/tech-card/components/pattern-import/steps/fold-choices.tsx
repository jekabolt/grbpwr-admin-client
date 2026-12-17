import { useMemo } from 'react';
import { applyAffine, bboxOf, reflection } from 'lib/pattern-import/semantics/geom';
import type { FoldAsk, FoldMiss, PtMm } from 'lib/pattern-import/types';
import { Button } from 'ui';
import { SHEET_INK, ptsAttr, vy } from '../sheet-viewport';

type Edge = FoldAsk['edges'][number];

// Illustrate the symmetry axis. This preview never supplies geometry to the writer.
function FoldPreview({ outer, edge }: { outer: readonly PtMm[]; edge: Edge }) {
  const { a, b } = edge;
  const { original, mirror, viewBox } = useMemo(() => {
    const transform = reflection(a, b);
    const other = outer.map((pt) => applyAffine(transform, pt));
    const box = bboxOf([...outer, ...other]);
    const width = box.maxX - box.minX,
      height = box.maxY - box.minY;
    const pad = Math.max(width, height) * 0.05;
    return {
      original: ptsAttr(outer),
      mirror: ptsAttr(other),
      viewBox: [box.minX - pad, vy(box.maxY) - pad, width + 2 * pad, height + 2 * pad].join(' '),
    };
  }, [a, b, outer]);
  return (
    <svg aria-hidden='true' width='84' height='76' className='shrink-0' viewBox={viewBox}>
      <polygon
        points={original}
        fill={SHEET_INK.fill}
        stroke={SHEET_INK.ink}
        vectorEffect='non-scaling-stroke'
      />
      <polygon
        points={mirror}
        fill={SHEET_INK.blue}
        fillOpacity={0.09}
        stroke={SHEET_INK.blue}
        strokeDasharray='3 2'
        vectorEffect='non-scaling-stroke'
      />
      <line
        x1={a.x}
        y1={vy(a.y)}
        x2={b.x}
        y2={vy(b.y)}
        stroke={SHEET_INK.blue}
        strokeWidth={2}
        vectorEffect='non-scaling-stroke'
      />
    </svg>
  );
}

export function FoldSource({ question }: { question: FoldAsk | FoldMiss }) {
  if (!('evidence' in question)) return null;
  const evidence = [...new Set(question.evidence.filter(Boolean))];
  return (
    <>
      {evidence.map((word) => (
        <p className='break-words' key={word}>
          {word.startsWith('AI:')
            ? 'AI suggestion · ' + word.slice(3).trim()
            : word.startsWith('cutting list:')
              ? 'Cutting list · ' + word.slice(13).trim()
              : 'Pattern text · “' + word + '”'}
        </p>
      ))}
    </>
  );
}

export function FoldChoices({
  outer,
  question,
  onPick,
}: {
  outer: readonly PtMm[];
  question: FoldAsk | FoldMiss;
  onPick: (e: Edge) => void;
}) {
  const suggested = 'suggested' in question ? question.suggested : null;
  const failed = 'picked' in question ? question.picked : null;
  const same = (a: PtMm, b: PtMm) => Math.hypot(a.x - b.x, a.y - b.y) < 0.001;
  return (
    <div className='flex flex-col gap-2'>
      <strong>Which edge goes on the fabric fold?</strong>
      <FoldSource question={question} />
      <p>
        {suggested != null ? `Edge ${suggested + 1} unfolds cleanly in this size. ` : ''}Check the
        FOLD arrows on the pattern or the cutting diagram. The dashed half shows how the piece
        opens.
      </p>
      <div className='details-fold-actions'>
        {question.edges.map((e, i) => {
          const rejected =
            failed &&
            ((same(failed.a, e.a) && same(failed.b, e.b)) ||
              (same(failed.b, e.a) && same(failed.a, e.b)));
          return (
            <Button
              key={i}
              variant='secondary'
              className='!h-auto !whitespace-normal'
              onClick={() => onPick(e)}
            >
              <span className='flex items-center gap-3 text-left normal-case'>
                <FoldPreview outer={outer} edge={e} />
                <span className='flex flex-col gap-1'>
                  <b>
                    Edge {i + 1} · {Math.round(e.lenMm)} mm
                  </b>
                  {suggested === i && <span className='text-warning'>Suggested</span>}
                  {rejected && 'size' in question && (
                    <span className='text-error'>Failed in size {question.size}</span>
                  )}
                </span>
              </span>
            </Button>
          );
        })}
      </div>
    </div>
  );
}
