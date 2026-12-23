import { ExpressionArt, PatternFace } from 'components/people/pattern-face';
import { dealMonsters, monster } from 'components/people/monsters';
import { fabrics, patternInks } from 'components/people/patterns';
import { useState } from 'react';
import { Button } from 'ui';

export type Guest = { id: number; shuffle: () => void };

// Prefer fabrics with good contrast against the blue plate. A deal has seven
// distinct cuts and includes each fabric, so a different cut always exists.
export function nextGuest(previous?: number) {
  const cut = previous === undefined ? undefined : monster(previous).piece;
  const bright = [fabrics[0], fabrics[2], fabrics[4]];
  return dealMonsters().find((id) => {
    const { piece, color } = monster(id);
    return piece !== cut && bright.includes(color);
  })!;
}

export function useGuest(): Guest {
  const [id, setId] = useState(() => nextGuest());
  return { id, shuffle: () => setId(nextGuest(id)) };
}

export function WorkspaceMascot({ guest }: { guest: Guest }) {
  return (
    <Button
      type='button'
      variant={null}
      className='lk-workspace-guest'
      aria-label='shuffle monster'
      title='shuffle monster'
      onMouseDown={(e: React.MouseEvent) => e.preventDefault()}
      onClick={guest.shuffle}
    >
      <PatternFace
        {...monster(guest.id)}
        eyes='oval'
        brows='raised'
        mouth='smile'
        size={300}
        trackWhileMounted
      />
    </Button>
  );
}

const { ink } = patternInks;

// The same cut on both screens. Only the expression changes.
export function PasswordMascot({
  id,
  state,
}: {
  id: number;
  state: 'peek' | 'closed' | 'sealed' | 'scream';
}) {
  const face = {
    ...monster(id),
    eyes: state === 'peek' ? 'wink' : 'oval',
    brows: state === 'peek' ? 'one' : 'raised',
    mouth: state === 'sealed' ? 'none' : 'smirk',
  } as const;
  return (
    <PatternFace {...face} size={300} trackWhileMounted>
      {state === 'scream' ? (
        <>
          <ExpressionArt eyes='wide' brows='worried' mouth='none' />
          <ellipse cy='21' rx='6' ry='7' fill={ink} />
        </>
      ) : state === 'closed' ? (
        <g fill='none' stroke={ink} strokeWidth={3.5} strokeLinecap='round' strokeLinejoin='round'>
          <path d='M-17 -6L-4 0L-17 5M17 -6L4 0L17 5' />
          <path d='M-6 17Q0 22 6 17' strokeWidth={2.5} />
        </g>
      ) : (
        <ExpressionArt {...face} />
      )}
      {state === 'sealed' && (
        <g
          transform='translate(0 18)'
          fill='none'
          stroke={ink}
          strokeLinecap='round'
          strokeLinejoin='round'
        >
          <path d='M-12 0H12' strokeWidth={1.35} />
          <path
            className='lk-zip-teeth'
            d='M-10 -1.5v3 M-6 -1.5v3 M-2 -1.5v3 M2 -1.5v3 M6 -1.5v3 M10 -1.5v3'
            strokeWidth={1.15}
          />
          <g className='lk-zip-pull' strokeWidth={1.25}>
            <path d='M11 -1.5H14L13.5 1H11Z' fill={ink} />
            <path d='M12.5 1l2 3' />
            <rect x='13' y='3' width='3.2' height='5.3' rx='1.2' transform='rotate(-30 14.6 3)' />
          </g>
        </g>
      )}
    </PatternFace>
  );
}
