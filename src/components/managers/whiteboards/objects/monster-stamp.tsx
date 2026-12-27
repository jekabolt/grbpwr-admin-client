import { ExpressionArt } from 'components/people/pattern-face';
import { fabrics, patternInks, pieces } from 'components/people/patterns';
import { boardPaints } from '../model/objects';
import type { FaceStamp, MonsterStamp, SignStamp } from '../model/stamps';

const { ink, paper } = patternInks;

// Keep the same static expression from the 44px menu through every zoom level.
// These eyes replace the avatar eyes for reactions that need a stronger silhouette.
function Face({ stamp }: { stamp: FaceStamp }) {
  switch (stamp.id) {
    case 'laugh':
      return (
        <g transform='translate(0 -5)'>
          <path
            d='M-18 4L-6 -4L-18 -9M18 4L6 -4L18 -9'
            fill='none'
            stroke={ink}
            strokeWidth='4.5'
          />
          <path d='M-13 11Q0 15 13 11C12 31 -12 31 -13 11Z' fill={ink} />
        </g>
      );
    case 'love':
      return (
        <>
          {[-12, 12].map((x) => (
            <path
              key={x}
              transform={`translate(${x} -2)`}
              d='M0 10C-3 7 -11 2 -10 -4C-9 -11 -3 -12 0 -7C4 -12 10 -11 10 -4C10 2 4 7 0 10Z'
              fill={paper}
              stroke={ink}
              strokeWidth='2.5'
            />
          ))}
          <path d='M-9 15Q0 26 9 15' fill='none' stroke={ink} strokeWidth='3.5' />
        </>
      );
    case 'sleepy':
      return (
        <g fill='none' stroke={ink} strokeWidth='3.7'>
          <path d='M-18 0Q-12 8 -5 0M5 0Q12 8 18 0M-4 14Q0 17 4 14' />
          <path d='M12 -26H22L12 -15H22M27 -36H40L27 -22H40' strokeWidth='4' />
        </g>
      );
    case 'dizzy':
      return (
        <g stroke={ink} strokeWidth='4' fill='none'>
          <path d='M-18 -9L-6 3M-18 3L-6 -9M6 -9L18 3M6 3L18 -9' />
          <path d='M-11 16Q-7 9 0 15T11 14' />
        </g>
      );
    default:
      return (
        <>
          {stamp.expression && <ExpressionArt {...stamp.expression} />}
          {stamp.id === 'sad' && <path d='M-16 11Q-27 28 -16 28Q-5 28 -16 11' fill={paper} />}
        </>
      );
  }
}

const back = pieces.find((p) => p.key === 'back')!;
const pocket = pieces.find((p) => p.key === 'pocket')!;

function Thumb({ down }: { down: boolean }) {
  return (
    <>
      <g
        transform={
          down
            ? 'translate(-5 0) scale(.8 .85) rotate(-6 50 50)'
            : 'translate(-5 15) scale(.8 .85) rotate(6 50 50)'
        }
      >
        <path d={back.cut} fill={down ? fabrics[4] : fabrics[2]} />
        <g transform='translate(42 50) scale(1.2)'>
          {down ? (
            <ExpressionArt eyes='squint' brows='angry' mouth='frown' />
          ) : (
            <ExpressionArt eyes='wink' brows='one' mouth='laugh' />
          )}
        </g>
      </g>
      <path
        d={down ? 'M48 58Q57 65 67 52' : 'M48 77Q60 84 70 67'}
        fill='none'
        stroke={ink}
        strokeWidth='7'
      />
      <g transform={down ? 'translate(0 100) scale(1 -1)' : undefined}>
        <path
          d='M57 43C67 33 67 24 65 15C63 2 78 3 81 17Q83 25 79 34H89C98 34 99 44 92 47C98 52 96 59 90 61C93 69 85 75 78 75H65Q54 75 54 63V50Q54 46 57 43Z'
          stroke={ink}
          strokeWidth='5'
          fill={paper}
        />
        <path d='M92 47H82M90 61H80' stroke={ink} strokeWidth='4.4' />
        <path d='M49 8L54 15M89 16L95 10' stroke={ink} strokeWidth='4.5' />
      </g>
    </>
  );
}

function Heart({ broken }: { broken: boolean }) {
  return (
    <>
      <g
        transform={broken ? 'translate(0 -5) rotate(6 50 50)' : 'translate(0 -5) rotate(-6 50 50)'}
      >
        <path d={pocket.cut} fill={broken ? fabrics[1] : fabrics[0]} />
        <g transform='translate(50 33) scale(1.29 .9)'>
          {broken ? (
            <ExpressionArt eyes='doe' brows='worried' mouth='frown' />
          ) : (
            <ExpressionArt eyes='oval' brows='none' mouth='grin' />
          )}
        </g>
      </g>
      <path d='M15 49Q0 66 23 73M85 49Q100 66 77 73' stroke={ink} strokeWidth='5' fill='none' />
      <path
        transform='translate(0 10) scale(1 .91)'
        d={
          broken
            ? 'M48 54C36 41 20 48 20 62C20 75 35 86 45 95L53 79L39 72L52 63L42 61ZM56 51C68 41 81 50 81 62C81 76 63 89 51 96L61 76L49 71L64 61L53 58Z'
            : 'M50 96C39 88 20 76 20 62C20 47 39 42 50 55C61 42 80 47 80 62C80 76 61 88 50 96Z'
        }
        fill={boardPaints.Red}
      />
      <path d='M19 69L26 74M81 69L74 74' stroke={ink} strokeWidth='14' />
      <path d='M19 69L26 74M81 69L74 74' stroke={paper} strokeWidth='7' />
    </>
  );
}

const skirt = pieces.find((p) => p.key === 'skirt')!;
function Sign({ id, text }: { id: SignStamp['id']; text?: string }) {
  switch (id) {
    case 'thumbs-up':
    case 'thumbs-down':
      return <Thumb down={id === 'thumbs-down'} />;
    case 'heart':
    case 'broken-heart':
      return <Heart broken={id === 'broken-heart'} />;
    case 'plus-one':
      return (
        <g transform='rotate(-6 50 50)' fill={fabrics[3]}>
          <path d='M4 39H17V25H31V39H44V53H31V67H17V53H4Z' />
          <path d='M40 19L64 8H88V75H96V92H41V75H49V32L40 35Z' />
          <g transform='translate(68 45) scale(.91)'>
            <ExpressionArt eyes='oval' brows='none' mouth='none' />
          </g>
          <path d='M60 63Q68 73 76 63' stroke={paper} strokeWidth='4' fill='none' />
        </g>
      );
    case 'dot':
      return (
        <g transform='rotate(9 50 50)'>
          <circle cx='50' cy='50' r='39' fill={boardPaints.Pink} />
          <g transform='translate(50 47) scale(1.38)'>
            <ExpressionArt eyes='round' brows='none' mouth='tiny' />
          </g>
        </g>
      );
    case 'profile':
      return (
        <g transform='rotate(-6 50 50)'>
          <path d='M9 10H91V76L50 95L9 76Z' fill={fabrics[1]} />
          <g transform='translate(50 34) scale(1.26)'>
            <ExpressionArt eyes='oval' brows='none' mouth='none' />
          </g>
          <text x='50' y='78' textAnchor='middle' fontSize='32' fontWeight='bold' fill={paper}>
            {text?.slice(1) || '?'}
          </text>
        </g>
      );
    case 'question':
      return (
        <>
          <g transform='translate(-6 12) scale(.76) rotate(-6 50 50)'>
            <path d={skirt.cut} fill={fabrics[2]} />
            <g transform='translate(45 49) scale(1.31)'>
              <ExpressionArt eyes='uneven' brows='one' mouth='surprise' />
            </g>
          </g>
          <g transform='translate(-3 0) rotate(12 75 40)'>
            <path
              d='M58 25C58 3 92 3 92 23C92 38 75 36 75 48'
              stroke={ink}
              strokeWidth='10'
              fill='none'
            />
            <circle cx='75' cy='65' r='6' fill={ink} />
          </g>
        </>
      );
  }
}

export function MonsterStampArt({
  stamp,
  size,
  text,
}: {
  stamp: MonsterStamp;
  size: number;
  text?: string;
}) {
  return (
    <svg
      viewBox='0 0 100 100'
      width={size}
      height={size}
      role='img'
      aria-label={`${stamp.id} monster`}
      strokeLinecap='round'
      strokeLinejoin='round'
    >
      {'piece' in stamp ? (
        <g transform={`rotate(${stamp.piece.tilt} 50 50)`}>
          <path d={stamp.piece.cut} fill={stamp.color} />
          <g transform={`translate(${stamp.piece.x} ${stamp.piece.y}) scale(${stamp.scale})`}>
            <Face stamp={stamp} />
          </g>
        </g>
      ) : (
        <Sign id={stamp.id} text={text} />
      )}
    </svg>
  );
}
