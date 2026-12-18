import { useEffect, useRef, useState } from 'react';
import { Button } from 'ui';
import { apply, invert } from 'lib/pattern-import/adapters/raster/affine';
import { bboxOf } from 'lib/pattern-import/pieces/geom';
import type { PieceFamily, PtMm, SharedOutlineReview } from 'lib/pattern-import/types';
import type { ImportSessionApi } from '../use-import-session';

export function SharedOutlineReviewForm({
  api,
  family,
  review,
}: {
  api: ImportSessionApi;
  family: PieceFamily;
  review: SharedOutlineReview;
}) {
  const [view, setView] = useState<'source' | 'outline' | 'label'>('source');
  const [image, setImage] = useState('');
  const [error, setError] = useState(false);
  const { file, page, op } = review.source;
  const preview = useRef(api.sharedOutlinePage);
  preview.current = api.sharedOutlinePage;
  const pose = api.session.sheet?.sheet.poses.find((p) => p.page === page && p.file === file);
  useEffect(() => {
    let live = true;
    let url = '';
    setImage('');
    setError(false);
    void preview
      .current(family.seed, review.key)
      .then((blob) => {
        if (!live) return;
        if (!blob) {
          setError(true);
          return;
        }
        url = URL.createObjectURL(blob);
        setImage(url);
      })
      .catch(() => {
        if (live) setError(true);
      });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [family.seed, review.key]);
  const ranks = review.sizes.map((s) =>
    s.label === s.token ? s.label : `${s.label} → ${s.token}`,
  );
  const retained = api.inputs.edits.filter(
    (e) => !(e.kind === 'shared-outline' && e.seed === family.seed),
  );
  const toggle = () =>
    void api.dispatch({
      type: 'piece-edits',
      edits: review.confirmed
        ? retained
        : [...retained, { kind: 'shared-outline', seed: family.seed, key: review.key }],
    });
  if (!pose) return null;
  const inverse = invert(pose.toSheet);
  const toPage = (p: PtMm) => {
    const q = apply(inverse, p.x, p.y);
    return { x: q.x, y: pose.heightMm - q.y };
  };
  const ring = family.candidates[0].outer.map(toPage);
  const b = review.label.bbox;
  const labelBox = bboxOf(
    [b.minX, b.maxX].flatMap((x) => [b.minY, b.maxY].map((y) => toPage({ x, y }))),
  );
  const crop = view === 'label' ? labelBox : bboxOf(ring);
  const margin = view === 'label' ? 5 : 10;
  return (
    <div className='grid gap-3 p-2 md:grid-cols-2'>
      <div>
        <p>
          Source PDF · page {page + 1} · path {op} · text {review.label.src.op}
        </p>
        <div className='flex flex-wrap gap-1'>
          {(['source', 'outline', 'label'] as const).map((v) => (
            <Button key={v} aria-pressed={view === v} onClick={() => setView(v)}>
              {{ source: 'Original', outline: 'Outer contour', label: 'Zoom to label' }[v]}
            </Button>
          ))}
        </div>
        {image ? (
          <svg
            className='w-full'
            aria-label='Source PDF and shared outer contour'
            viewBox={`${crop.minX - margin} ${crop.minY - margin} ${crop.maxX - crop.minX + 2 * margin} ${crop.maxY - crop.minY + 2 * margin}`}
          >
            <image
              href={image}
              width={pose.widthMm}
              height={pose.heightMm}
              preserveAspectRatio='none'
            />
            {view === 'outline' && (
              <polygon
                points={ring.map((p) => `${p.x},${p.y}`).join(' ')}
                fill='none'
                className='stroke-highlightColor'
                strokeWidth='.65'
              />
            )}
          </svg>
        ) : (
          <p role='status'>{error ? 'Source page unavailable' : 'Opening source page…'}</p>
        )}
      </div>
      <div className='grid content-start gap-2'>
        <p>
          “{review.label.text}” is inside the piece. Every listed size follows the same closed PDF
          path.
        </p>
        <p>Sizes · {ranks.join(', ')}</p>
        <p role='status'>
          {review.confirmed ? 'Operator confirmed' : 'Awaiting confirmation'} · {ranks.length} sizes
        </p>
        <Button disabled={!!api.session.busy || (!review.confirmed && !image)} onClick={toggle}>
          {review.confirmed
            ? 'Undo shared contour'
            : `Confirm shared contour for ${ranks.length} sizes`}
        </Button>
      </div>
    </div>
  );
}

export function SharedOutlineDetails({
  api,
  family,
  review,
  name,
}: {
  api: ImportSessionApi;
  family: PieceFamily;
  review: SharedOutlineReview;
  name: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details data-shared-outline={family.seed} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        {name} · shared outer contour · {review.sizes.length} sizes
        {review.confirmed ? ' · operator confirmed' : ''}
      </summary>
      {open && (
        <SharedOutlineReviewForm key={review.key} api={api} family={family} review={review} />
      )}
    </details>
  );
}
