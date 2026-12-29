import { v4 as uuidv4 } from 'uuid';
import { useState, type ChangeEvent, type PointerEvent } from 'react';
import { Button, Input, Text } from 'ui';
import { shirtFastenerSchema, type ShirtFastener, type ShirtFastenerStation } from './fasteners';
import type { ShirtFixture } from './fixture';
import { toPieceFraction } from './pattern-marks';

export function useFastenerTool(fixture: ShirtFixture, onSave: (fastener: ShirtFastener) => void) {
  const [active, setActive] = useState(false);
  const [first, setFirst] = useState<ShirtFastenerStation>();
  const [name, setName] = useState('Button');
  const [diameter, setDiameter] = useState('10');
  const [angle, setAngle] = useState('0');
  const [error, setError] = useState('');

  function begin(next = false) {
    setActive(next);
    setFirst(undefined);
    setError('');
  }

  function pick(event: PointerEvent<HTMLDivElement>) {
    if (
      !active ||
      event.button !== 0 ||
      event.shiftKey ||
      event.ctrlKey ||
      event.metaKey ||
      !(event.target instanceof Element)
    )
      return false;
    const target = event.target.closest<SVGGElement>('[data-cad-zero-connect-piece]');
    const piece = fixture.pieces.find(
      ({ pieceId }) => pieceId === target?.dataset.cadZeroConnectPiece,
    );
    const matrix = target?.getScreenCTM();
    if (!piece || !matrix) return false;
    event.preventDefault();
    event.stopPropagation();
    const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const station = {
      pieceId: piece.pieceId,
      point: toPieceFraction(piece, { x: local.x, y: -local.y }),
    };
    if (!first) {
      setFirst(station);
      return true;
    }
    try {
      const result = shirtFastenerSchema.safeParse({
        id: uuidv4(),
        name,
        diameterMm: Number(diameter),
        holeAngle: Number(angle),
        a: first,
        b: station,
      });
      if (!result.success)
        throw new Error('Enter a button name, a diameter from 3 to 60 mm and a valid angle.');
      onSave(result.data);
      setFirst(undefined);
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
    return true;
  }

  const controls = active && (
    <div
      className='pointer-events-auto flex max-w-sm flex-wrap items-end gap-2 border border-borderColor bg-bgColor p-2'
      aria-label='Place button and buttonhole'
    >
      <label className='w-32 text-micro'>
        Button name
        <Input
          value={name}
          onChange={(event: ChangeEvent<HTMLInputElement>) => setName(event.target.value)}
        />
      </label>
      <label className='w-20 text-micro'>
        Diameter (mm)
        <Input
          type='number'
          min={3}
          max={60}
          value={diameter}
          onChange={(event: ChangeEvent<HTMLInputElement>) => setDiameter(event.target.value)}
        />
      </label>
      <label className='w-20 text-micro'>
        Hole angle (°)
        <Input
          type='number'
          min={-360}
          max={360}
          value={angle}
          onChange={(event: ChangeEvent<HTMLInputElement>) => setAngle(event.target.value)}
        />
      </label>
      <Text component='span' size='micro' role='status'>
        {error || (first ? 'Pick the matching buttonhole.' : 'Pick the button position.')}
      </Text>
      {first && (
        <Button type='button' size='xs' variant='underline' onClick={() => begin(true)}>
          Restart pair
        </Button>
      )}
      <Button type='button' size='xs' variant='underline' onClick={() => begin()}>
        Done
      </Button>
    </div>
  );

  return { active, first, begin, pick, controls };
}
