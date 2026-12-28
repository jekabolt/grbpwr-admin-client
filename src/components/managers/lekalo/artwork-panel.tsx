import { useId, useRef } from 'react';
import { AddDoor, Button, CalloutBox, Select, Text } from 'ui';

import type { ShirtArtworkPiece } from './artwork';
import type { ShirtArtworkState } from './artwork-storage';
import { useScreenFileDrop } from 'lib/file-drop';

export type ShirtArtworkPanelProps = Readonly<{
  artwork: ShirtArtworkState;
  selectedPieceId: string | undefined;
  onSelectPiece: (pieceId: string) => void;
  onEditGraphic?: (pieceId: string) => void;
}>;

/** Place inside the source piece's inverted-Y CAD group, above the material fill. */
export function ShirtArtworkCutPrint({
  piece,
  imageUrl,
  opacity,
}: {
  piece: ShirtArtworkPiece;
  imageUrl: string;
  opacity?: number;
}) {
  const clipId = useId();
  const { minX, minY, maxX, maxY } = piece.boundsMm;
  return (
    <g pointerEvents='none' aria-hidden='true'>
      <defs>
        <clipPath id={clipId}>
          <path d={piece.cutPath} clipRule='evenodd' />
        </clipPath>
      </defs>
      <image
        href={imageUrl}
        opacity={opacity}
        x={minX}
        y={-maxY}
        width={maxX - minX}
        height={maxY - minY}
        preserveAspectRatio='xMidYMid meet'
        clipPath={`url(#${clipId})`}
      />
    </g>
  );
}

export function ShirtArtworkPanel({
  artwork,
  selectedPieceId,
  onSelectPiece,
  onEditGraphic,
}: ShirtArtworkPanelProps) {
  const headingId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const piece =
    artwork.pieces.find(({ pieceId }) => pieceId === selectedPieceId) ?? artwork.pieces[0];
  const image = piece && artwork.images.get(piece.pieceId);
  const disabled = !piece || artwork.status !== 'ready';
  const items = artwork.pieces.map(({ pieceId, label }) => ({
    value: pieceId,
    label: artwork.images.has(pieceId) ? `${label} · PNG` : label,
  }));
  // A png dropped anywhere on the workbench prints on the selected piece (lib/file-drop).
  useScreenFileDrop({
    enabled: !disabled,
    label: piece ? `print · ${piece.label}` : 'print',
    accepts: (f) => /\.png$/i.test(f.name) || f.type === 'image/png',
    onFiles: (files) => {
      if (piece) void artwork.changePrint(piece.pieceId, files[0]);
    },
  });

  return (
    <section
      aria-labelledby={headingId}
      className='min-w-0 space-y-3 border border-borderColor bg-bgColor p-3'
      data-lekalo-shirt-artwork=''
    >
      <Text component='h2' className='font-semibold' id={headingId}>
        Print
      </Text>
      <div className='space-y-1'>
        <Text component='p' size='micro'>
          Pattern piece
        </Text>
        <Select
          placeholder='Pattern piece'
          name='shirt-print-piece'
          items={items}
          value={piece?.pieceId ?? ''}
          onValueChange={onSelectPiece}
          fullWidth
        />
      </div>
      {piece && (
        <div className='border border-hairline bg-pageBg px-3 py-2'>
          <svg
            role='img'
            aria-label={`${piece.label} cut preview`}
            viewBox={`${piece.boundsMm.minX} ${-piece.boundsMm.maxY} ${piece.boundsMm.maxX - piece.boundsMm.minX} ${piece.boundsMm.maxY - piece.boundsMm.minY}`}
            className='h-36 w-full overflow-visible'
          >
            <path d={piece.cutPath} fill='var(--color-bgColor)' fillRule='evenodd' />
            {image && (
              <ShirtArtworkCutPrint piece={piece} imageUrl={image.chartUrl ?? image.imageUrl} />
            )}
            <path
              d={piece.cutPath}
              fill='none'
              stroke='var(--color-labelColor)'
              vectorEffect='non-scaling-stroke'
            />
          </svg>
        </div>
      )}
      <input
        ref={inputRef}
        type='file'
        accept='image/png,.png'
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file && piece) void artwork.changePrint(piece.pieceId, file);
        }}
      />
      {image ? (
        <div className='min-w-0 space-y-2'>
          <Text component='p' className='truncate normal-case' title={image.fileName}>
            {image.fileName}
          </Text>
          <div className='flex flex-wrap gap-2'>
            {onEditGraphic && (
              <Button
                type='button'
                size='xs'
                variant='secondary'
                onClick={() => onEditGraphic(piece.pieceId)}
              >
                Edit graphic
              </Button>
            )}

            <Button
              type='button'
              size='sm'
              variant='secondary'
              disabled={disabled}
              onClick={() => inputRef.current?.click()}
            >
              Replace PNG
            </Button>
            <Button
              type='button'
              size='sm'
              variant='secondary'
              disabled={disabled}
              onClick={() => void artwork.changePrint(piece.pieceId, null)}
            >
              Remove print
            </Button>
          </div>
        </div>
      ) : (
        <AddDoor
          shape='tile'
          className='min-h-8 w-full py-1 uppercase'
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
        >
          Upload PNG
        </AddDoor>
      )}
      {artwork.status === 'loading' || artwork.status === 'saving' ? (
        <Text component='p' size='micro' role='status'>
          {artwork.status === 'loading' ? 'Opening local prints…' : 'Saving print…'}
        </Text>
      ) : null}
      {artwork.error && (
        <CalloutBox tone='error'>
          <span role='alert'>{artwork.error}</span>
        </CalloutBox>
      )}
    </section>
  );
}
