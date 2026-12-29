import { memo, useLayoutEffect, useRef, useState } from 'react';
import { loadPicture, loadThumbnails } from '../api/media';
import type { Layer } from '../model/photo-layers';
import { ObjectView } from './board-object';

type Photo = Layer['photos'][number];

// Do not decode every layer in parallel on a board with interleaved shapes.
// Queued layers check for cancellation before allocating any bitmaps.
const lanes = [Promise.resolve(), Promise.resolve()];
let lane = 0;

function schedule(canvas: HTMLCanvasElement, layer: Layer, signal: AbortSignal) {
  const index = lane++ % lanes.length;
  const job = lanes[index].then(() => {
    if (!signal.aborted) return paint(canvas, layer, signal);
  });
  lanes[index] = job.catch(() => {
    /* The caller renders the individual fallback. */
  });
  return job;
}

// Decode a small batch in parallel but draw in paint order. Never leave a
// bitmap alive after its pixels have been copied to the layer.
async function paint(canvas: HTMLCanvasElement, l: Layer, signal: AbortSignal) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Error('No photo surface');
  const sx = l.w / l.width,
    sy = l.h / l.height;
  ctx.setTransform(sx, 0, 0, sy, -l.x * sx, -l.y * sy);
  for (let i = 0; i < l.photos.length; ) {
    if (signal.aborted || document.hidden) return;
    const chunk = l.photos.slice(i, i + 24);
    const thumbs = await loadThumbnails(
      chunk.filter((p) => p.level === 128).map((p) => p.item.imageSrc!),
      signal,
    );
    for (let j = 0; j < chunk.length; ) {
      if (signal.aborted || document.hidden) return;
      const batch: Photo[] = [];
      while (
        j < chunk.length &&
        batch.length < 8 &&
        thumbs.has(chunk[j].item.imageSrc!) &&
        chunk[j].level === 128
      )
        batch.push(chunk[j++]);
      if (!batch.length) batch.push(chunk[j++]);
      const results = await Promise.allSettled(
        batch.map(async ({ item, level }) => {
          const key = item.imageSrc!;
          const blob =
            (level === 128 && thumbs.get(key)) ||
            (await loadPicture(key, level, signal, level, level === 128));
          if (!blob || signal.aborted || document.hidden) return;
          if (blob.type === 'image/gif') throw Error('Animated photo');
          return createImageBitmap(blob);
        }),
      );
      try {
        if (signal.aborted || document.hidden) return;
        for (let n = 0; n < results.length; n++) {
          const result = results[n],
            o = batch[n].item;
          if (result.status === 'rejected' || !result.value) throw Error('Photo unavailable');
          ctx.drawImage(result.value, o.x, o.y, o.width, o.height);
        }
      } finally {
        for (const result of results) if (result.status === 'fulfilled') result.value?.close();
      }
      i += batch.length;
      canvas.dataset.painted = String(i);
    }
  }
}

export const PhotoLayer = memo(
  function PhotoLayer({ layer }: { layer: Layer }) {
    const ref = useRef<HTMLCanvasElement>(null);
    const [failed, setFailed] = useState(false);
    useLayoutEffect(() => {
      const canvas = ref.current;
      if (!canvas || failed) return;
      canvas.width = layer.w;
      canvas.height = layer.h;
      canvas.dataset.painted = '0';
      const controller = new AbortController();
      void schedule(canvas, layer, controller.signal).catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
      return () => {
        controller.abort();
        canvas.width = canvas.height = 0;
      };
    }, [layer, failed]);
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
    a.layer.w === b.layer.w &&
    a.layer.h === b.layer.h &&
    a.layer.photos.length === b.layer.photos.length &&
    a.layer.photos.every(
      ({ item, level }, i) => item === b.layer.photos[i].item && level === b.layer.photos[i].level,
    ),
);
