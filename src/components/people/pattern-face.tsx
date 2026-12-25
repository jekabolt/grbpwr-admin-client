import type { ReactNode } from 'react';
import { followPointer, followWhileMounted } from './pattern-gaze';
import { patternInks, type Expression, type patternFor } from './patterns';
import './pattern-face.css';

const { ink, paper } = patternInks;

// Draw both eyebrows in a single path so their arches can be asymmetric.
export const browPaths: Record<Expression['brows'], string> = {
  none: '',
  focused: 'M-17 -19L0 -14L17 -19',
  arches: 'M-18 -14Q-11 -24 0 -16Q11 -24 18 -14',
  raised: 'M-17 -18Q-10 -25 -4 -18M4 -18Q10 -25 17 -18',
  one: 'M-18 -17Q-10 -23 -3 -16',
  worried: 'M-17 -14Q-10 -13 -5 -18M5 -18Q10 -13 17 -14',
  angry: 'M-16 -21L-1 -11M1 -11L16 -21',
  skeptical: 'M-17 -20H-4M4 -14H17',
  flat: 'M-18 -16H-4M4 -16H18',
  swoop: 'M-18 -19Q-12 -14 -3 -15M3 -15Q12 -14 18 -19',
  short: 'M-13 -17L-8 -18M8 -18L13 -17',
  chevron: 'M-18 -14L-11 -20L-4 -16M4 -16L11 -20L18 -14',
  wave: 'M-18 -16Q-13 -22 -8 -18T2 -18T12 -18Q15 -16 18 -18',
  crooked: 'M-17 -18L-5 -14M4 -16Q12 -24 18 -19',
  peak: 'M-16 -14L0 -21L16 -14',
  sleepy: 'M-17 -15Q-11 -10 -4 -15M4 -15Q11 -10 17 -15',
};

function Brows({ style }: { style: Expression['brows'] }) {
  return style === 'none' ? null : (
    <path
      d={browPaths[style]}
      stroke={ink}
      strokeWidth='3.5'
      strokeLinecap='round'
      strokeLinejoin='round'
      fill='none'
    />
  );
}

// Sclera and pupil radii. Even the narrowest eye has space for the gaze travel.
const radii: Record<Expression['eyes'], readonly [number, number, number]> = {
  oval: [12.8, 4.7, 6.3],
  round: [9.8, 4.8, 4.8],
  wide: [14.2, 3.2, 4.4],
  squint: [7.6, 4.7, 3.8],
  wink: [12, 4.8, 5.9],
  uneven: [13.4, 4.6, 6.1],
  doe: [13, 6.8, 8.7],
  cat: [11.4, 2.4, 7.3],
};

function Eyes({ style }: { style: Expression['eyes'] }) {
  return (
    <>
      {[-1, 1].map((side) => {
        if (style === 'wink' && side === 1)
          return (
            <path
              key={side}
              d='M4 3Q11 -5 19 2'
              fill='none'
              stroke={ink}
              strokeWidth='3.5'
              strokeLinecap='round'
            />
          );
        const [height, rx, ry] = radii[style === 'uneven' && side === 1 ? 'squint' : style];
        return (
          <g key={side} transform={`translate(${side * 10.4} 0)`}>
            <ellipse rx='9.8' ry={height} fill={paper} />
            <ellipse
              className={style === 'doe' ? 'pattern-pupil pattern-pupil-large' : 'pattern-pupil'}
              cx={-side * 0.45}
              rx={rx}
              ry={ry}
              fill={ink}
            />
          </g>
        );
      })}
    </>
  );
}

const mouths: Record<Expression['mouth'], string> = {
  none: '',
  smile: 'M-7 17Q0 24 7 17',
  grin: 'M-10 16Q0 29 10 16',
  cat: 'M-9 17Q-5 24 0 17Q5 24 9 17',
  smirk: 'M-9 15Q-6 22 4 18',
  tiny: 'M-3 17Q0 20 3 17',
  tooth: 'M-9 16Q0 19 9 16Q1 32 -9 16Z',
  side: 'M-4 18Q4 22 10 15',
  laugh: 'M-8 16H8C8 28 -8 28 -8 16Z',
  dimples: 'M-9 17Q0 26 9 17M-11 18L-8 15M8 15L11 18',
  scoop: 'M-5 16C-5 26 5 26 5 16',
  crescent: 'M-10 16Q-1 20 9 15Q1 28 -10 16Z',
  whistle: 'M-4 16Q7 16 1 19Q6 23 -4 22',
  cheeky: 'M-6 18Q3 25 9 16M6 15L11 17',
  line: 'M-6 18H6',
  pout: 'M-6 21L0 17L6 21',
  frown: 'M-8 22Q0 14 8 22',
  wavy: 'M-9 19Q-6 15 -3 19T3 19T9 19',
  surprise: 'M-3.5 20a3.5 4 0 1 0 7 0a3.5 4 0 1 0 -7 0',
  zigzag: 'M-10 17L-5 21L0 17L5 21L10 17',
};

function Mouth({ style }: { style: Expression['mouth'] }) {
  if (style === 'none') return null;
  const solid = ['tooth', 'laugh', 'crescent', 'surprise'].includes(style);
  return (
    <>
      <path
        d={mouths[style]}
        fill={solid ? ink : 'none'}
        stroke={ink}
        strokeWidth={solid ? 1.5 : 2.5}
        strokeLinecap='round'
        strokeLinejoin='round'
      />
      {style === 'tooth' && <path d='M-4 17H1V21H-4Z' fill={paper} />}
    </>
  );
}

export function ExpressionArt({
  eyes,
  brows,
  mouth,
  phase,
  small = false,
}: Expression & { phase?: number; small?: boolean }) {
  return (
    <>
      <g
        className={phase === undefined ? undefined : 'pattern-blink'}
        style={phase === undefined ? undefined : { animationDelay: `-${phase}ms` }}
      >
        <Eyes style={eyes} />
      </g>
      <Brows style={brows} />
      {!small && <Mouth style={mouth} />}
    </>
  );
}

export const portraitScale = (piece: { scale: number }) => piece.scale * 0.82;

export function PatternFace({
  piece,
  eyes,
  brows,
  mouth,
  color,
  phase,
  size,
  trackWhileMounted,
  children,
}: ReturnType<typeof patternFor> & {
  size: number;
  trackWhileMounted?: boolean;
  children?: ReactNode;
}) {
  const scale = size < 32 ? piece.scale * 1.06 : portraitScale(piece);
  return (
    <svg
      xmlns='http://www.w3.org/2000/svg'
      aria-hidden='true'
      className='pattern-face'
      width={size}
      height={size}
      viewBox='0 0 100 100'
      fill={ink}
    >
      <g className='pattern-body'>
        <g transform={`rotate(${piece.tilt} 50 50)`}>
          <path d={piece.cut} fill={color} />
          <g
            ref={trackWhileMounted ? followWhileMounted : followPointer}
            transform={`translate(${piece.x} ${piece.y}) scale(${scale})`}
          >
            <g className='pattern-expression'>
              {children ?? (
                <ExpressionArt
                  eyes={eyes}
                  brows={brows}
                  mouth={mouth}
                  phase={phase}
                  small={size < 32}
                />
              )}
            </g>
          </g>
        </g>
      </g>
    </svg>
  );
}
