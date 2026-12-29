import { useId, useState, type ChangeEvent } from 'react';
import { GenericPopover, Button, Input, Select, Text } from 'ui';
import type { ShirtArtworkState } from './artwork-storage';

const fonts = [
  { value: 'sans-serif', label: 'Sans serif' },
  { value: 'serif', label: 'Serif' },
  { value: 'monospace', label: 'Monospace' },
  { value: 'Georgia', label: 'Georgia' },
  { value: 'Arial', label: 'Arial' },
];

export function ShirtTextArtwork({
  artwork,
  onSelect,
}: {
  artwork: ShirtArtworkState;
  onSelect: (pieceId: string) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [font, setFont] = useState('sans-serif');
  const [color, setColor] = useState('#161616');
  const [targetId, setTargetId] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const available = artwork.pieces.filter(({ pieceId }) => !artwork.images.has(pieceId));
  const target = available.find(({ pieceId }) => pieceId === targetId) ?? available[0];
  const ready = Boolean(target && text.trim() && artwork.status === 'ready' && !pending);

  async function add() {
    if (!target || !ready) return;
    setError('');
    setPending(true);
    try {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Text artwork could not be rendered.');
      const label = text.trim();
      const fontSize = 140;
      const style = `${fontSize}px ${font}`;
      ctx.font = style;
      const measured = ctx.measureText(label);
      // Canvas clips a long line at its maximum texture size. Scale on the common axis.
      const fit = Math.min(1, 3960 / (measured.width + 80));
      canvas.width = Math.ceil((measured.width + 80) * fit);
      canvas.height = Math.ceil((fontSize * 2 + 50) * fit);
      ctx.scale(fit, fit);
      ctx.font = style;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = color;
      ctx.fillText(label, canvas.width / (2 * fit), canvas.height / (2 * fit));
      const png = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (blob) =>
            blob ? resolve(blob) : reject(new Error('Text artwork could not be encoded.')),
          'image/png',
        ),
      );
      const name = label.replace(/[^\p{L}\p{N} _-]/gu, '_').slice(0, 60);
      await artwork.changePrint(
        target.pieceId,
        new File([png], `${name}.png`, { type: 'image/png' }),
      );
      onSelect(target.pieceId);
      setOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setPending(false);
    }
  }

  return (
    <GenericPopover
      open={open}
      onOpenChange={setOpen}
      noTail
      className='w-72 max-w-[calc(100vw-1rem)]'
      triggerProps={{ className: 'min-h-8 border border-borderColor bg-bgColor px-2 uppercase' }}
      openElement={
        <Text component='span' size='micro'>
          Text
        </Text>
      }
    >
      <form
        className='min-w-0 space-y-2 [overflow-wrap:anywhere]'
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <label className='block text-micro' htmlFor={`${id}-text`}>
          Text artwork
          <Input
            name={`${id}-text`}
            required
            maxLength={70}
            value={text}
            onChange={(event: ChangeEvent<HTMLInputElement>) => setText(event.target.value)}
          />
        </label>
        <Select
          name='text-font'
          placeholder='Font family'
          value={font}
          items={fonts}
          onValueChange={setFont}
        />
        <label className='block text-micro' htmlFor={`${id}-color`}>
          Text color
          <Input
            name={`${id}-color`}
            type='color'
            value={color}
            onChange={(event: ChangeEvent<HTMLInputElement>) => setColor(event.target.value)}
          />
        </label>
        <Select
          name='text-piece'
          placeholder='Pattern piece'
          value={target?.pieceId ?? ''}
          items={available.map(({ pieceId, label }) => ({ value: pieceId, label }))}
          onValueChange={setTargetId}
        />
        {text && (
          <Text
            component='p'
            className='whitespace-pre-wrap [overflow-wrap:anywhere]'
            style={{ fontFamily: font, color }}
          >
            {text}
          </Text>
        )}
        {error && (
          <Text component='p' role='alert' variant='errorLabel'>
            {error}
          </Text>
        )}
        {!target && (
          <Text component='p' size='micro'>
            Choose a piece without artwork.
          </Text>
        )}
        <Button type='submit' size='xs' variant='main' disabled={!ready}>
          Add text
        </Button>
      </form>
    </GenericPopover>
  );
}
