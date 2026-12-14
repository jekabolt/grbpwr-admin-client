import { Button } from 'ui';
import type { ShirtFixture, ShirtSeam } from './fixture';
import type { PatternMark } from './pattern-marks';
import { seamTurnMarks, type TurnSide } from './sheet-seam-turn';

export function FoldSeamControl({
  fixture,
  seam,
  marks,
  disabled,
  onChange,
}: {
  fixture: ShirtFixture;
  seam: ShirtSeam;
  marks: readonly PatternMark[];
  disabled: boolean;
  onChange: (marks: readonly PatternMark[]) => void;
}) {
  const active = marks.filter((m) => m.foldAtSeam?.seamId === seam.id);
  const rest = marks.filter((m) => m.foldAtSeam?.seamId !== seam.id);
  const turns = (['a', 'b'] as TurnSide[]).flatMap((side) => {
    const next = seamTurnMarks(fixture, seam, side);
    const first = next[0];
    if (!first) return [];
    const conflict = rest.some(
      (m) =>
        next.some(
          (p) => p.pieceId === m.pieceId || p.pieceId === m.clothFold?.innerLayer?.pieceId,
        ) &&
        (m.clothFold || m.foldAtSeam),
    );
    const label = fixture.pieceDisplayNames.get(first.pieceId) ?? side.toUpperCase();
    return [{ side, next, label, conflict }];
  });
  if (!turns.length && !active.length) return null;
  return (
    <section className='grid gap-1 border-b border-hairline py-2' aria-label='Fold at seam'>
      <span className='text-micro'>Fold at seam</span>
      {turns.map(({ side, next, label, conflict }) => {
        const chosen = active.some((m) => m.foldAtSeam?.side === side);
        return (
          <Button
            key={side}
            type='button'
            size='xs'
            variant={chosen ? 'main' : 'secondary'}
            disabled={disabled || (!chosen && conflict)}
            aria-pressed={chosen}
            title={conflict ? 'Check existing folds on this piece' : label}
            onClick={() => onChange(chosen ? rest : [...rest, ...next])}
          >
            Fold {side.toUpperCase()} inside
          </Button>
        );
      })}
      {!!active.length && (
        <span className='text-micro' role='status'>
          {active.map((m) => fixture.pieceDisplayNames.get(m.pieceId)).join(' + ')} · Inside
        </span>
      )}
      {!!active.length && !turns.some((t) => active.some((m) => m.foldAtSeam?.side === t.side)) && (
        <Button
          type='button'
          size='xs'
          variant='secondary'
          disabled={disabled}
          onClick={() => onChange(rest)}
        >
          Remove fold
        </Button>
      )}
    </section>
  );
}
