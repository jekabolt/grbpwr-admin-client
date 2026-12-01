import { useEffect, useRef, useState } from 'react';
import { Button } from 'ui';
import type { PieceCandidate, PtMm } from 'lib/pattern-import/types';
import type { CornerPreview } from 'lib/pattern-import/pieces/ink-contour/corner';
import type { ImportSessionApi } from '../use-import-session';
import { SHEET_INK } from '../sheet-viewport';

type Props = { api: ImportSessionApi; candidate: PieceCandidate };
const coords = (points: PtMm[]) => points.map((p) => `${p.x},${-p.y}`).join(' ');

export function CornerReview({ api, candidate: c }: Props) {
  const [issueIndex, setIssue] = useState<number | null>(null);
  const [pin, setPin] = useState<PtMm | null>(null);
  const [guiding, setGuiding] = useState(false);
  const [slot, setSlot] = useState<number | null>(null);
  const [handles, setHandles] = useState<PtMm[]>([]);
  const [data, setData] = useState<CornerPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const preview = useRef(api.previewCorner);
  preview.current = api.previewCorner;
  const base = c.cornerBase;
  const at = base && issueIndex !== null ? base.guard.issues[issueIndex]?.at : undefined;
  useEffect(() => {
    let live = true;
    if (at) {
      setBusy(true);
      preview
        .current({ kind: 'corner', seed: c.seed, rank: c.rank, issue: at, pin: pin ?? at, handles })
        .then(
          (value) => {
            if (live) setData(value);
          },
          (err) => {
            if (live) setData({ own: [], handles: [], error: String(err) });
          },
        )
        .finally(() => {
          if (live) setBusy(false);
        });
    }
    return () => {
      live = false;
    };
  }, [at, pin, handles, c.seed, c.rank]);
  if (!base) return null;
  const retained = api.inputs.edits.filter(
    (e) => !(e.kind === 'corner' && e.seed === c.seed && e.rank === c.rank),
  );
  const undo = () => void api.dispatch({ type: 'piece-edits', edits: retained });
  if (c.operatorCorner)
    return (
      <div>
        Operator-confirmed corner <Button onClick={undo}>Undo corner</Button>
      </div>
    );
  const select = (index: number | null) => {
    setGuiding(false);
    setIssue(index);
    setPin(null);
    setHandles([]);
    setData(null);
    setSlot(null);
  };
  if (!at)
    return (
      <div className='flex flex-wrap gap-2'>
        {base.guard.issues.map((f, i) => (
          <Button key={i} onClick={() => select(i)}>
            Review corner · {i + 1} ({f.kind.replaceAll('_', ' ')})
          </Button>
        ))}
        {retained.length !== api.inputs.edits.length && (
          <Button onClick={undo}>Remove outdated corner choice</Button>
        )}
      </div>
    );
  const choose = (p: PtMm) => {
    if (slot !== null && data) {
      const h = data.handles.slice();
      h[slot] = p;
      setHandles(h);
      setSlot(null);
    } else {
      setGuiding(false);
      setPin(p);
      setHandles([]);
    }
    setBusy(true);
  };
  return (
    <div className='grid gap-2'>
      <p>
        {!pin
          ? 'Mark a printed point of this size at the jump.'
          : !guiding
            ? 'Inspect the corner to see both sides.'
            : 'Points 1 and 4 bound the jumps. Pairs 1–2 and 3–4 set the sides. Select a number, then a printed point to change it.'}
      </p>
      <svg
        viewBox={`${at.x - 39} ${-at.y - 39} 78 78`}
        className='w-full max-w-md bg-bgColor'
        aria-label='Corner detail in sheet coordinates'
      >
        <polygon
          points={coords(base.points)}
          fill='none'
          stroke={SHEET_INK.red}
          strokeWidth='.35'
          strokeDasharray='1 .8'
        />
        {data?.own.map((p, i) => (
          <circle
            key={i}
            cx={p.x}
            cy={-p.y}
            r='.48'
            fill='currentColor'
            className='cursor-pointer'
            onClick={() => choose(p)}
          />
        ))}
        <g pointerEvents='none' stroke={SHEET_INK.blue} fill='none'>
          <circle cx={(pin ?? at).x} cy={-(pin ?? at).y} r='1.8' strokeWidth='.4' />
          {guiding && data?.patch && <polyline points={coords(data.patch)} strokeWidth='.55' />}
          {guiding && data?.vertex && (
            <rect
              x={data.vertex.x - 0.7}
              y={-data.vertex.y - 0.7}
              width='1.4'
              height='1.4'
              transform={`rotate(45 ${data.vertex.x} ${-data.vertex.y})`}
              fill={SHEET_INK.blue}
            />
          )}
        </g>
        {guiding &&
          data?.handles.map((p, i) => (
            <text
              key={i}
              x={p.x + 0.8}
              y={-p.y - 1}
              fontSize='2.4'
              fill={SHEET_INK.blue}
              pointerEvents='none'
            >
              {i + 1}
            </text>
          ))}
      </svg>
      {pin && !guiding && (
        <Button onClick={() => setGuiding(true)}>Inspect corner and jumps</Button>
      )}
      {guiding && (
        <div className='flex gap-2'>
          {[0, 1, 2, 3].map((i) => (
            <Button key={i} aria-pressed={slot === i} onClick={() => setSlot(i)}>
              Point {i + 1}
            </Button>
          ))}
        </div>
      )}
      <p role='status'>
        {busy
          ? 'Checking outline…'
          : guiding &&
            data && (
              <>
                {data.remaining != null &&
                  `Whole outline: ${base.guard.issues.length} → ${data.remaining}. `}
                {data.error ?? 'Compare the blue corner with the original dashed outline.'}
              </>
            )}
      </p>
      <div className='flex gap-2'>
        <Button
          disabled={!guiding || !pin || busy || !data?.patch || !!data.error}
          onClick={() => {
            if (pin && data)
              void api.dispatch({
                type: 'piece-edits',
                edits: [
                  ...retained,
                  {
                    kind: 'corner',
                    seed: c.seed,
                    rank: c.rank,
                    issue: at,
                    pin,
                    handles: data.handles,
                  },
                ],
              });
          }}
        >
          Confirm corner
        </Button>
        <Button onClick={() => select(null)}>Leave open</Button>
      </div>
    </div>
  );
}
