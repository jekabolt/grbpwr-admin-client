import { memo, useState, type Ref } from 'react';
import { useBatchControl, type BatchControl } from './use-batch-control';
import pieces from './shirt-marker.json';

// Millimetres from public/lekalo/sample/allsizes-l-m-s-xl-xs.dxf, size M.
// DXF layers 1 (cut), 4 (notches) and 8 (internal lines). Paths are simplified
// at 0.28 mm for display. Only rotate and translate on the 1.5 m repeat.
const layout = [
  { id: 'FP_R', x: 26, y: 342, turn: -90, label: [428, 210] },
  { id: 'FP_L', x: 26, y: 684, turn: -90, label: [428, 552] },
  { id: 'BP_1', x: 1472, y: 24, turn: 90, label: [1126, 389] },
  { id: 'SL_R', x: 26, y: 1198, turn: -90, label: [218, 991] },
  { id: 'SL_L', x: 731, y: 720, turn: 90, label: [539, 991] },
  { id: 'BP', x: 761, y: 1220, turn: -90, label: [871, 963] },
  { id: 'BP_2', x: 1160, y: 699, turn: 90, label: [1050, 963] },
  { id: 'CLR_3', x: 1190, y: 1215, turn: -90, label: [1236, 960] },
  { id: 'CLR_4', x: 1452, y: 705, turn: 90, label: [1406, 960] },
] as const;

const CuttingLayout = memo(function CuttingLayout() {
  return (
    <g className='lp-chalk'>
      {layout.map(({ id, x, y, turn, label: [cx, cy] }) => {
        const panel = pieces[id];
        const narrow = id.startsWith('CLR') || id === 'BP' || id === 'BP_2';
        return (
          <g key={id}>
            <g transform={`translate(${x} ${y}) rotate(${turn})`}>
              <path d={panel.cut} />
              <path className='lp-chalk-seam' d={panel.seam} />
              {[...panel.buttons, ...panel.notches].map(([u, v]) => (
                <circle key={u + ',' + v} cx={u} cy={v} r='6' />
              ))}
            </g>
            {!narrow && (
              <path
                className='lp-chalk-grain'
                transform={`translate(${cx} ${cy - 66}) scale(${turn === 90 ? 1 : -1} 1)`}
                d='M-81 0H81m-22-13 22 13-22 13'
              />
            )}
            <text transform={`translate(${cx} ${cy}) rotate(${narrow ? -90 : 0})`} dy='.34em'>
              {id}
            </text>
          </g>
        );
      })}
    </g>
  );
});

export function FabricMarker({
  ref,
  remaining,
  ...props
}: BatchControl & { ref: Ref<HTMLDivElement>; remaining: number }) {
  const [offset, setOffset] = useState(0);
  const control = useBatchControl(props, (deltaFraction) => {
    setOffset((previous) => {
      // The adjacent copies repeat every 1500 units, so wrapping preserves the visible position.
      const x = previous + deltaFraction * 1820;
      return x - Math.round(x / 1500) * 1500;
    });
  });
  return (
    <div
      ref={ref}
      className='lk-study-stage lp-marker'
      {...control}
      aria-label='Shirts on the poplin roll'
    >
      <svg viewBox='0 0 1820 1440' aria-hidden='true'>
        <defs>
          <linearGradient id='lp-roll-light'>
            <stop stopColor='var(--roll-dark)' />
            <stop offset='.22' stopColor='var(--roll-cloth)' />
            <stop offset='.56' stopColor='var(--roll-light)' />
            <stop offset='.82' stopColor='var(--roll-cloth)' />
            <stop offset='1' stopColor='var(--roll-dark)' />
          </linearGradient>
          <linearGradient id='lp-rolled-shadow'>
            <stop stopColor='var(--roll-shadow)' stopOpacity='0' />
            <stop offset='1' stopColor='var(--roll-shadow)' stopOpacity='.8' />
          </linearGradient>
          <pattern id='lp-weave' patternUnits='userSpaceOnUse' width='7' height='7'>
            <path stroke='var(--lk-white)' strokeOpacity='.15' strokeWidth='2' d='M1 0v7' />
            <path stroke='var(--roll-shadow)' strokeOpacity='.15' strokeWidth='2' d='M0 2h7' />
          </pattern>
          <clipPath id='lp-fabric-area'>
            <path d='M0 0h1510v1240H0Z' />
          </clipPath>
        </defs>
        <g transform='translate(70 100)'>
          <path d='M0 12h1600v1240H0Z' fill='var(--roll-shadow)' opacity='.18' />
          <path d='M0 0h1600v1240H0Z' fill='var(--roll-cloth)' />
          <g clipPath='url(#lp-fabric-area)'>
            <g transform={`translate(${offset + remaining * 16} 0)`}>
              {/* SVG use instances can lose inherited label styles at the repeat boundary. */}
              {[-1500, 0, 1500].map((x) => (
                <g key={x} transform={`translate(${x} 0)`}>
                  <CuttingLayout />
                </g>
              ))}
            </g>
          </g>
          <path d='M1410 0h160v1240h-160Z' fill='url(#lp-rolled-shadow)' />
          <path d='M1500 0h180v1240a90 29 0 0 1-180 0Z' fill='url(#lp-roll-light)' />
          <path d='M0 0h1680v1240a90 29 0 0 1-180 0H0Z' fill='url(#lp-weave)' />
          <ellipse cx='1590' rx='90' ry='29' fill='var(--roll-edge)' />
          {[76, 62, 48].map((r) => (
            <ellipse
              key={r}
              cx='1590'
              rx={r}
              ry={r * 0.32}
              fill='none'
              stroke='var(--roll-cloth)'
              strokeWidth='2'
            />
          ))}
          <ellipse
            cx='1590'
            rx='35'
            ry='12'
            fill='var(--roll-shadow)'
            stroke='var(--roll-core)'
            strokeWidth='6'
          />
        </g>
      </svg>
    </div>
  );
}
