import { useId, type ReactNode } from 'react';
import type { Point } from '../model/camera';
import {
  boardPaints,
  tapePaints,
  highlighterPaints,
  isConnector,
  strokeWidths,
  TAPE_WIDTH,
  type BoardObject,
  type Tape,
} from '../model/objects';
import type { ViewProps } from './frame';

export const drawingDefaults = () => ({ width: 240, height: 48 });

// FigJam's defaults, read from its editor on 22 Dec 2026: marker 4 black, highlighter 24 at
// 55% opacity, washi tape 56 wide; connectors keep a thin dark-grey line with an arrow.
export function strokeOf(item: BoardObject) {
  const tool = item.drawing;
  return {
    color:
      item.stroke ??
      (tool === 'highlighter'
        ? highlighterPaints.Yellow
        : isConnector(tool)
          ? boardPaints['Dark gray']
          : boardPaints.Black),
    width:
      item.strokeWidth ??
      (tool === 'highlighter'
        ? strokeWidths.highlighter.Thin
        : tool === 'tape'
          ? TAPE_WIDTH
          : tool === 'marker'
            ? strokeWidths.marker.Thin
            : 2),
  };
}

/** Washi tape fills: small repeating drawings of our own, one per tape. */
export function TapePattern({ id, tape, size = 16 }: { id: string; tape: Tape; size?: number }) {
  const s = size;
  const { paper, ink } = tapePaints[tape];
  const motif =
    tape === 'Fine grid'
      ? 'Grid'
      : tape === 'Hatching'
        ? 'Stripes'
        : tape === 'Checkerboard'
          ? 'Checks'
          : tape;
  const body: Record<typeof motif, ReactNode> = {
    Grid: (
      <>
        <rect width={s} height={s} fill={paper} />
        <path d={`M0 ${s / 2}H${s}M${s / 2} 0V${s}`} stroke={ink} strokeWidth={s / 16} />
      </>
    ),
    Confetti: (
      <>
        <rect width={s} height={s} fill={paper} />
        <path
          d='M2 3l3 2M10 2l2 3M4 11l3-1M11 10l3 2'
          transform={`scale(${s / 16})`}
          stroke={ink}
          strokeWidth={1.4}
        />
        <path
          d='M7 6l2-1M2 14l2-1M13 6l1 2'
          transform={`scale(${s / 16})`}
          stroke={tapePaints.Confetti.accent}
          strokeWidth={1.4}
        />
      </>
    ),
    Checks: (
      <>
        <rect width={s} height={s} fill={paper} />
        <path
          d={`M0 0h${s / 2}v${s / 2}H0zM${s / 2} ${s / 2}h${s / 2}v${s / 2}h-${s / 2}z`}
          fill={ink}
        />
      </>
    ),
    Night: (
      <>
        <rect width={s} height={s} fill={paper} />
        <circle cx={s / 4} cy={s / 4} r={s / 16} fill={ink} />
        <circle cx={(s * 3) / 4} cy={(s * 5) / 8} r={s / 12} fill={tapePaints.Night.accent} />
      </>
    ),
    Stripes: (
      <>
        <rect width={s} height={s} fill={paper} />
        <path
          d={`M0 ${s}L${s} 0M${-s / 2} ${s / 2}L${s / 2} ${-s / 2}M${s / 2} ${(s * 3) / 2}L${(s * 3) / 2} ${s / 2}`}
          stroke={ink}
          strokeWidth={s / 6}
        />
      </>
    ),
    Dots: (
      <>
        <rect width={s} height={s} fill={paper} />
        <circle cx={s / 2} cy={s / 2} r={s / 6} fill={ink} />
      </>
    ),
    Waves: (
      <>
        <rect width={s} height={s} fill={paper} />
        <path
          d={`M0 ${s / 2}q${s / 4} -${s / 4} ${s / 2} 0t${s / 2} 0`}
          stroke={ink}
          strokeWidth={s / 10}
          fill='none'
        />
      </>
    ),
    Kraft: (
      <>
        <rect width={s} height={s} fill={paper} />
        <path d={`M0 ${s / 3}H${s}`} stroke={ink} strokeWidth={s / 10} />
      </>
    ),
  };
  return (
    <pattern id={id} width={s} height={s} patternUnits='userSpaceOnUse'>
      {body[motif]}
    </pattern>
  );
}

/** The arrowhead at `tip`, pointing away from `from`. */
function arrowHead(from: Point, tip: Point, width: number) {
  const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
  const size = 6 + width * 3;
  const side = (turn: number) => ({
    x: tip.x - size * Math.cos(angle + turn),
    y: tip.y - size * Math.sin(angle + turn),
  });
  const a = side(0.45),
    b = side(-0.45);
  return `M${a.x} ${a.y}L${tip.x} ${tip.y}L${b.x} ${b.y}`;
}

export function DrawingView(props: ViewProps) {
  const { item, selected, editing } = props;
  const pattern = useId();
  const { width, height } = item;
  const pts = (item.points ?? []).map((p) => ({ x: p.x * width, y: p.y * height }));
  const tool = item.drawing;
  const { color, width: weight } = strokeOf(item);
  const first = pts[0],
    last = pts[pts.length - 1];
  // A curved connector leaves and enters horizontally, like FigJam's.
  const mid = first && last ? (first.x + last.x) / 2 : 0;
  const d =
    tool === 'curve' && first && last
      ? `M${first.x} ${first.y}C${mid} ${first.y} ${mid} ${last.y} ${last.x} ${last.y}`
      : pts.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join('');
  const headFrom = tool === 'curve' ? { x: mid, y: last?.y ?? 0 } : pts[pts.length - 2];
  const tape = tool === 'tape' ? item.tape ?? 'Grid' : undefined;
  return (
    <g transform={`translate(${item.x} ${item.y})`} data-object={item.id} aria-label={tool}>
      {tape && (
        <defs>
          <TapePattern id={pattern} tape={tape} />
        </defs>
      )}
      <path
        d={d}
        fill='none'
        stroke='transparent'
        strokeWidth={18}
        className='[@media(pointer:coarse)]:[stroke-width:30]'
        strokeLinecap='round'
        strokeLinejoin='round'
        vectorEffect='non-scaling-stroke'
        pointerEvents='stroke'
      />
      <path
        d={d}
        fill='none'
        stroke={tape ? `url(#${pattern})` : color}
        strokeWidth={weight}
        opacity={tool === 'highlighter' ? 0.55 : 1}
        strokeLinecap={tool === 'highlighter' || tape ? 'butt' : 'round'}
        strokeLinejoin='round'
        style={tape ? { filter: 'drop-shadow(0 1px 1px rgb(0 0 0 / 0.15))' } : undefined}
      />
      {isConnector(tool) && tool !== 'plain' && headFrom && last && (
        <path
          d={arrowHead(headFrom, last, weight)}
          fill='none'
          stroke={color}
          strokeWidth={weight}
          strokeLinecap='round'
          strokeLinejoin='round'
        />
      )}
      {selected && !isConnector(tool) && (
        <rect
          width={width}
          height={height}
          fill='none'
          pointerEvents='none'
          strokeWidth={2}
          className='stroke-highlightColor'
          vectorEffect='non-scaling-stroke'
        />
      )}
      {selected && isConnector(tool) && (
        <path
          d={d}
          fill='none'
          className='stroke-highlightColor'
          vectorEffect='non-scaling-stroke'
          pointerEvents='none'
        />
      )}
      {item.text && !editing && (
        <text
          x={width / 2}
          y={height / 2}
          textAnchor='middle'
          className='fill-textColor text-small'
        >
          {item.text}
        </text>
      )}
    </g>
  );
}
