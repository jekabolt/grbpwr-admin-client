import { followPointer } from 'components/people/pattern-gaze';
import { ExpressionArt } from 'components/people/pattern-face';
import { fabrics, patternInks, pieces } from 'components/people/patterns';
import { boardPaints } from '../model/objects';
import {
  signColors,
  type FaceStamp,
  type MonsterStamp,
  type SignStamp,
  type StampLook,
} from '../model/stamps';

const { ink, paper } = patternInks;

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

type SignLook = { color: string; path?: string };

function Thumb({ down, look }: { down: boolean; look?: SignLook }) {
  return (
    <>
      <g
        transform={
          down
            ? 'translate(-5 0) scale(.8 .85) rotate(-6 50 50)'
            : 'translate(-5 15) scale(.8 .85) rotate(6 50 50)'
        }
      >
        <path
          d={look?.path ?? back.cut}
          fill={look?.color ?? signColors[down ? 'thumbs-down' : 'thumbs-up']}
        />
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
function Sign({ id, text, look }: { look?: SignLook; id: SignStamp['id']; text?: string }) {
  switch (id) {
    case 'thumbs-up':
    case 'thumbs-down':
      return <Thumb down={id === 'thumbs-down'} look={look} />;
    case 'heart':
    case 'broken-heart':
      return <Heart broken={id === 'broken-heart'} />;
    case 'plus-one':
      return (
        <g transform='rotate(-6 50 50)' fill={look?.color ?? signColors[id]}>
          <path d='M4 39H17V25H31V39H44V53H31V67H17V53H4Z' />
          <path d='M40 19L64 8H88V75H96V92H41V75H49V32L40 35Z' />
          <g transform='translate(68 45) scale(.91)'>
            <ExpressionArt eyes='oval' brows='none' mouth='none' />
          </g>
          <path d='M60 63Q68 73 76 63' stroke={paper} strokeWidth='4' fill='none' />
        </g>
      );
    case 'star':
      return (
        <g transform='rotate(8 50 50)'>
          <path
            d='M50 2L65 32L99 37L74 60L80 94L50 78L19 94L26 60L1 37L35 32Z'
            fill={look?.color ?? boardPaints.Yellow}
          />
          <g transform='translate(50 47) scale(1.13)'>
            <ExpressionArt eyes='wink' brows='none' mouth='laugh' />
          </g>
        </g>
      );
    case 'seen':
      return (
        <g transform='rotate(-6 50 50)'>
          <path d={look?.path ?? skirt.cut} fill={look?.color ?? signColors[id]} />
          {[28, 72].map((x) => (
            <g key={x} transform={`translate(${x} 48)`}>
              <ellipse rx='20' ry='28' fill={paper} stroke={ink} strokeWidth='3.6' />
              <ellipse className='pattern-pupil' rx='10' ry='14' fill={ink} />
            </g>
          ))}
          <path d='M45 80Q50 84 55 80' stroke={ink} strokeWidth='4' fill='none' />
        </g>
      );
    case 'fire':
      return (
        <>
          <path
            d='M48 98C13 97 -1 68 20 33Q21 48 32 48C29 32 54 18 42 1Q72 8 73 43Q84 39 84 28C103 65 88 97 48 98'
            fill={look?.color ?? signColors[id]}
          />
          <path
            d='M49 97Q17 96 24 61Q33 74 40 56L54 35Q57 59 68 63L77 54Q85 92 49 97'
            fill={boardPaints.Yellow}
          />
          <g transform='translate(49 64) scale(1.05)'>
            <ExpressionArt eyes='oval' brows='none' mouth='laugh' />
          </g>
        </>
      );
    case 'ok':
      return (
        <>
          <g transform='translate(-8 21) scale(.72 .8) rotate(-8 50 50)'>
            <path d={look?.path ?? pocket.cut} fill={look?.color ?? signColors[id]} />
            <g transform='translate(40 49) scale(1.09)'>
              <ExpressionArt eyes='round' brows='none' mouth='grin' />
            </g>
          </g>
          <path d='M37 73Q47 87 68 69' stroke={ink} strokeWidth='6' fill='none' />
          <g stroke={ink} strokeWidth='4.3' fill={paper}>
            <path
              fillRule='evenodd'
              d='M44 40C36 32 52 16 66 23L61 10C58 1 69 -1 72 8L78 24L80 9C81 0 93 1 90 12L87 29L91 22C95 15 104 21 98 30L91 47Q94 59 82 73L81 79Q72 83 60 78L60 71Q38 58 39 46Q39 42 44 40ZM51 40C54 50 63 58 70 49C77 39 58 25 51 40Z'
            />
            <path
              d='M44 40H51M65 23Q72 26 75 33M78 24L79 29M87 29L85 35'
              fill='none'
              strokeWidth='3.6'
            />
            <path d='M56 74L85 76L83 86L55 84Z' fill={boardPaints.Yellow} />
          </g>
        </>
      );
    case 'please':
      return (
        <>
          <g transform='translate(0 -1) scale(1 .87) rotate(4 50 50)'>
            <path d={look?.path ?? back.cut} fill={look?.color ?? signColors[id]} />
            <g transform='translate(50 39) scale(1.23 1.12)'>
              <ExpressionArt eyes='doe' brows='worried' mouth='tiny' />
            </g>
          </g>
          {[1, -1].map((side) => (
            <g
              key={side}
              transform={`translate(50 0) scale(${side} 1)`}
              stroke={ink}
              strokeWidth='4.3'
              fill={paper}
            >
              <path d='M0 56Q6 42 10 57L17 72L33 79L23 94Q1 87 0 75Z' />
              <path d='M32 73L42 79L31 97L20 91Z' fill={boardPaints.Yellow} />
            </g>
          ))}
        </>
      );
    case 'dot':
      return (
        <g transform='rotate(9 50 50)'>
          <circle cx='50' cy='50' r='39' fill={look?.color ?? boardPaints.Pink} />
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
            <path d={look?.path ?? skirt.cut} fill={look?.color ?? signColors[id]} />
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

function FaceSticker({
  stamp,
  cut,
  color,
}: {
  stamp: FaceStamp;
  cut?: FaceStamp['piece'];
  color?: string;
}) {
  const piece = cut ?? stamp.piece;
  const scale = !cut
    ? stamp.scale
    : cut.key === 'front'
      ? 1.04
      : cut.key === 'pocket'
        ? 1.18
        : 1.24;
  return (
    <g transform={`rotate(${piece.tilt}) translate(-50 -50)`}>
      <path d={piece.cut} fill={color ?? stamp.color} />
      <g transform={`translate(${piece.x} ${piece.y}) scale(${scale})`}>
        <g className='pattern-expression'>
          <Face stamp={stamp} />
        </g>
      </g>
    </g>
  );
}

export function MonsterStampArt({
  stamp,
  size,
  outline = false,
  still = false,
  text,
  look,
}: {
  stamp: MonsterStamp;
  size: number;
  outline?: boolean;
  still?: boolean;
  text?: string;
  look?: StampLook;
}) {
  const cut = look?.cut ? pieces.find((p) => p.key === look.cut) : undefined;
  const art =
    'piece' in stamp ? (
      <FaceSticker stamp={stamp} cut={cut} color={look?.color} />
    ) : (
      <g transform='translate(-50 -50)'>
        <Sign id={stamp.id} text={text} look={look && { color: look.color, path: cut?.cut }} />
      </g>
    );
  return (
    <svg
      viewBox='0 0 100 100'
      width={size}
      height={size}
      role='img'
      overflow='visible'
      filter='var(--sticker-outline, none)'
      aria-label={`${stamp.id} monster`}
      strokeLinecap='round'
      strokeLinejoin='round'
    >
      {outline && (
        <g aria-hidden transform='translate(50 50)' className='board-sticker-rim'>
          {art}
        </g>
      )}
      <g ref={still ? undefined : followPointer} transform='translate(50 50)'>
        {art}
      </g>
    </svg>
  );
}

// The outline follows the silhouette. Use a second expansion behind the white
// edge for selection, so small gaps between fingers stay white.
export function StickerOutline({ id, selected = false }: { id: string; selected?: boolean }) {
  function edge(radius: number, color: string, result: string) {
    return (
      <>
        <feMorphology in='SourceAlpha' operator='dilate' radius={radius} />
        <feGaussianBlur stdDeviation='2.75' />
        <feComponentTransfer>
          <feFuncA type='linear' slope='7' intercept='-2.6' />
        </feComponentTransfer>
        <feComposite in='SourceGraphic' operator='over' result='expanded' />
        <feFlood floodColor={color} />
        <feComposite in2='expanded' operator='in' result={result} />
      </>
    );
  }
  return (
    <filter id={id} x='-60%' y='-60%' width='220%' height='220%' colorInterpolationFilters='sRGB'>
      {selected && edge(7.7, 'var(--color-highlightColor)', 'rim')}
      {edge(selected ? 4 : 5.1, 'white', 'paper')}
      <feMerge>
        {selected && <feMergeNode in='rim' />}
        <feMergeNode in='paper' />
        <feMergeNode in='SourceGraphic' />
      </feMerge>
    </filter>
  );
}
