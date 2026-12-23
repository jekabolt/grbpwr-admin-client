import { FileName } from 'components/managers/files/components/file-name';
import { formatBytes } from 'components/managers/files/utils/format';
import { drawPixelPreview } from 'lib/pixel-mosaic';
import { useEffect, useRef, useState } from 'react';
import { Button, Close, Placeholder, Text, Tile } from 'ui';
import type { IntakeItem } from '../hooks/useTaskAttachmentIntake';

/** The library's own mosaic (BlurhashImage): 2 → 3 → 6 columns, then the real picture. */
function columnsAt(progress: number): number {
  if (progress < 34) return 2;
  if (progress < 67) return 3;
  return 6;
}

const isPicture = (file: File) => file.type.startsWith('image/') && !file.name.endsWith('.dxf');

function UploadSquares({ file, progress }: { file: File; progress: number }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [picture, setPicture] = useState<HTMLImageElement | null>(null);
  const columns = columnsAt(progress);

  useEffect(() => {
    if (!isPicture(file)) return;
    const url = URL.createObjectURL(file);
    const image = new Image();
    let live = true;
    image.onload = () => {
      if (live) setPicture(image);
      URL.revokeObjectURL(url);
    };
    image.onerror = () => URL.revokeObjectURL(url);
    image.src = url;
    return () => {
      live = false;
    };
  }, [file]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (picture) drawPixelPreview(canvas, picture, columns);
  }, [columns, picture]);

  if (!picture) return <Placeholder aspect='square' className='w-full border-0' />;

  return (
    <span className='relative block aspect-square w-full bg-pageBg'>
      <canvas
        ref={canvasRef}
        aria-hidden
        className='absolute inset-0 block h-full w-full'
        style={{ imageRendering: 'pixelated' }}
      />
    </span>
  );
}

/** A file on its way to the task: squares, its name and size; × stops it, retry sends it again. */
export function UploadTile({
  item,
  onCancel,
  onRetry,
  closeClassName,
}: {
  item: IntakeItem;
  onCancel: () => void;
  onRetry: () => void;
  closeClassName: string;
}) {
  const failed = !!item.failed;
  return (
    <div className='relative h-full min-w-0'>
      <Tile
        media={<UploadSquares file={item.file} progress={failed ? 0 : item.progress} />}
        name={<FileName name={item.file.name} />}
        sub={
          failed ? (
            <span className='flex items-baseline gap-2'>
              <Text size='micro' variant='error' component='span'>
                failed
              </Text>
              <Button type='button' variant='default' className='underline' onClick={onRetry}>
                retry
              </Button>
            </span>
          ) : (
            formatBytes(item.file.size)
          )
        }
        tone={failed ? 'error' : 'default'}
        title={item.failed}
        lowercase
        className='h-full'
      />
      <Close
        size='sm'
        aria-label={`cancel ${item.file.name}`}
        onClick={onCancel}
        className={closeClassName}
      />
    </div>
  );
}
