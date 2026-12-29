import { memo, useLayoutEffect, useRef, useState } from 'react';
import { loadPicture, loadThumbnails } from '../api/media';
import type { ThumbnailStore } from './thumbnail-store';
import { independentPhotos, type Layer } from '../model/photo-layers';
import { ObjectView } from './board-object';

type Photo = Layer['photos'][number];

// Do not decode every layer in parallel on a board with interleaved shapes.
// Queued layers check for cancellation before allocating any bitmaps.
const lanes = [Promise.resolve(), Promise.resolve()];
let lane = 0;

function schedule(paint: () => Promise<void>) {
  const index = lane++ % lanes.length;
  const job = lanes[index].then(paint);
  lanes[index] = job.catch(() => {
    /* The caller renders the individual fallback. */
  });
  return job;
}

async function render(
  canvas: HTMLCanvasElement,
  l: Layer,
  store: ThumbnailStore,
  signal: AbortSignal,
) {
  if (signal.aborted || document.hidden) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Error('No photo surface');
  const sx = l.w / l.width,
    sy = l.h / l.height;
  ctx.setTransform(sx, 0, 0, sy, -l.x * sx, -l.y * sy);
  const independent = independentPhotos(l);
  const upgrades = independent ? l.photos.filter((p) => p.level === 512) : [];
  const base = upgrades.length
    ? l.photos.map((photo) => (photo.level === 512 ? { ...photo, level: 128 } : photo))
    : l.photos;
  let painted = 0;
  const draw = ({ item: o }: Photo, bitmap: ImageBitmap) => {
    ctx.drawImage(bitmap, o.x, o.y, o.width, o.height);
    painted++;
  };
  const stopped = () => signal.aborted || document.hidden;
  const cached = (photo: Photo) =>
    photo.level === 128 ? store.get(photo.item.imageSrc!) : undefined;
  // Restore pixels before the browser can paint the new frame. No live
  // bitmap reference is kept across an await (another layer may evict it).
  const pending: Photo[] = [];
  for (const photo of base) {
    const bitmap = independent || !pending.length ? cached(photo) : undefined;
    if (bitmap) draw(photo, bitmap);
    else pending.push(photo);
  }
  canvas.dataset.painted = String(painted);
  if (pending.length) await fill();
  if (stopped() || !upgrades.length) return;
  // The thumbnail is already visible. Only replace independent cells,
  // one decode per lane, with no second layer or persistent detail bitmap.
  await schedule(async () => {
    for (const { item, level } of upgrades) {
      if (stopped()) return;
      const blob = await loadPicture(item.imageSrc!, level, signal);
      if (stopped()) return;
      if (!blob || blob.type === 'image/gif') throw Error('Detail unavailable');
      const bitmap = await createImageBitmap(blob);
      try {
        if (stopped()) return;
        ctx.clearRect(item.x, item.y, item.width, item.height);
        ctx.drawImage(bitmap, item.x, item.y, item.width, item.height);
      } finally {
        bitmap.close();
      }
    }
  });

  async function fill() {
    const deferred: Photo[] = [];
    await schedule(async () => {
      for (let i = 0; i < pending.length; i += 24) {
        if (stopped()) return;
        const chunk = pending.slice(i, i + 24);
        const thumbs = await loadThumbnails(
          chunk.filter((p) => p.level === 128 && !cached(p)).map((p) => p.item.imageSrc!),
          signal,
        );
        if (stopped()) return;
        for (let j = 0; j < chunk.length; ) {
          if (stopped()) return;
          const photo = chunk[j];
          const bitmap = cached(photo);
          if (bitmap) {
            draw(photo, bitmap);
            j++;
            continue;
          }
          const batch: Photo[] = [];
          while (
            j < chunk.length &&
            batch.length < 8 &&
            chunk[j].level === 128 &&
            thumbs.has(chunk[j].item.imageSrc!)
          ) {
            batch.push(chunk[j++]);
          }
          if (!batch.length) {
            j++;
            if (independent && photo.level === 128) {
              deferred.push(photo);
              continue;
            }
            batch.push(photo);
          }
          await decode(batch, thumbs);
        }
      }
      if (!stopped()) canvas.dataset.painted = String(painted);
    });
    if (!deferred.length || stopped()) return;
    // Rejoin the queue behind other layers with ready previews.
    await schedule(async () => {
      // A cold original is expensive. Do not make ready, disjoint cells
      // wait on the resize worker. Overlaps always took the ordered path.
      for (const photo of deferred) {
        if (stopped()) return;
        const bitmap = cached(photo);
        if (bitmap) draw(photo, bitmap);
        else await decode([photo], new Map());
      }
      if (!stopped()) canvas.dataset.painted = String(painted);
    });
  }

  async function decode(batch: Photo[], thumbs: Map<string, Blob>) {
    const results = await Promise.allSettled(
      batch.map(async ({ item, level }) => {
        const key = item.imageSrc!;
        const blob =
          (level === 128 && thumbs.get(key)) ||
          (await loadPicture(key, level, signal, level, level === 128));
        if (!blob || stopped()) return;
        if (blob.type === 'image/gif') throw Error('Animated photo');
        return createImageBitmap(blob);
      }),
    );
    try {
      if (stopped()) return;
      for (let i = 0; i < results.length; i++) {
        const result = results[i],
          photo = batch[i];
        if (result.status === 'rejected' || !result.value) throw Error('Photo unavailable');
        draw(photo, result.value);
        if (photo.level === 128 && store.retain(photo.item.imageSrc!, result.value))
          result.value = undefined;
      }
      canvas.dataset.painted = String(painted);
    } finally {
      for (const result of results) if (result.status === 'fulfilled') result.value?.close();
    }
  }
}

export const PhotoLayer = memo(
  function PhotoLayer({ layer, thumbnails }: { layer: Layer; thumbnails: ThumbnailStore }) {
    const ref = useRef<HTMLCanvasElement>(null);
    const [failed, setFailed] = useState(false);
    useLayoutEffect(() => {
      const canvas = ref.current;
      if (!canvas || failed) return;
      canvas.width = layer.w;
      canvas.height = layer.h;
      canvas.dataset.painted = '0';
      const controller = new AbortController();
      void render(canvas, layer, thumbnails, controller.signal).catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
      return () => {
        controller.abort();
        canvas.width = canvas.height = 0;
      };
    }, [layer, failed, thumbnails]);
    if (failed)
      return (
        <>
          {layer.photos.map(({ item, level }) => (
            <ObjectView
              key={item.id}
              item={item}
              imageLevel={level}
              selected={false}
              editing={false}
            />
          ))}
        </>
      );
    return (
      <>
        <foreignObject
          pointerEvents='none'
          transform={`translate(${layer.x} ${layer.y}) scale(${layer.width / layer.w} ${layer.height / layer.h})`}
          width={layer.w}
          height={layer.h}
        >
          <canvas ref={ref} className='block' aria-hidden='true' />
        </foreignObject>
        {layer.photos.map(({ item: o }) => (
          <rect
            key={o.id}
            role='img'
            aria-label={o.alt || 'Image'}
            data-object={o.id}
            x={o.x}
            y={o.y}
            width={o.width}
            height={o.height}
            fill='transparent'
          />
        ))}
      </>
    );
  },
  (a, b) =>
    a.thumbnails === b.thumbnails &&
    a.layer.w === b.layer.w &&
    a.layer.h === b.layer.h &&
    a.layer.photos.length === b.layer.photos.length &&
    a.layer.photos.every(
      ({ item, level }, i) => item === b.layer.photos[i].item && level === b.layer.photos[i].level,
    ),
);
