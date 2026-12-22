import { memo, useState } from 'react';
import { useBatchControl, type BatchControl } from './use-batch-control';
import { shortShirt } from '../pattern-studies';
import cut from './front.json';

const sleeve = shortShirt.pieces.find((piece) => piece.id === 'sleeve')!;
const yoke = shortShirt.pieces.find((piece) => piece.id === 'yoke')!;

const CuttingLayout = memo(function CuttingLayout() {
  return (
    <g className='lp-chalk'>
      <path d={cut.FP_R} transform='translate(20 340) rotate(-90)' />
      <path d={cut.FP_L} transform='translate(20 680) rotate(-90)' />
      <path d='M790 62H1236Q1288 62 1297 24H1337V588H1297Q1288 550 1236 550H790Z' />
      <path d={yoke.path} transform='translate(1419 306) rotate(-90) scale(1 .8)' />
      <path d={yoke.path} transform='translate(293 798)' />
      <path d={sleeve.path} transform='translate(951 875) rotate(-90)' />
      <path d={sleeve.path} transform='translate(1309 875) rotate(90)' />
      {[0, 110].map((offset) => (
        <path
          key={offset}
          transform={`translate(0 ${offset})`}
          d='M24 898Q291 942 558 898L538 985Q291 1025 44 985Z'
        />
      ))}
      {[0, 94].map((offset) => (
        <path
          key={offset}
          transform={`translate(${offset} 0)`}
          d='M590 722Q603 690 632 728Q697 915 632 1100Q600 1140 590 1106Q646 915 590 722Z'
        />
      ))}
      <g className='lp-chalk-details'>
        <path
          strokeDasharray='9 9'
          d='M90 42H735V306M90 658H735V394M817 62V550M1090 668V1082M1170 668V1082M795 306H1328'
        />
        <path d='M283 340v-21M283 360v21M154 247l-5 17M154 453l-5-17M1127 62v18M1127 550v-18M785 875h21M833 750l18 11M833 1000l18-11M1475 875h-21M1427 750l-18 11M1427 1000l-18-11M293 878v-20' />
        {[
          [266, 145],
          [266, 486],
          [937, 237],
          [874, 830],
          [1228, 830],
        ].map(([x, y]) => (
          <path
            key={x + '-' + y}
            transform={`translate(${x} ${y})`}
            d='M0 0h150m-21-12 21 12-21 12'
          />
        ))}
      </g>
      <text x='341' y='226'>
        FP_R
      </text>
      <text x='341' y='567'>
        FP_L
      </text>
      <text x='1012' y='379'>
        BP_1
      </text>
      <text x='293' y='828'>
        BP_2
      </text>
      <text x='949' y='929'>
        SL_R
      </text>
      <text x='1303' y='929'>
        SL_L
      </text>
    </g>
  );
});

export function FabricMarker(props: BatchControl) {
  const [offset, setOffset] = useState(0);
  const control = useBatchControl(props, (deltaFraction) => {
    setOffset((previous) => {
      // The adjacent copies repeat every 1500 units, so wrapping preserves the visible position.
      const x = previous + deltaFraction * 1820;
      return x - Math.round(x / 1500) * 1500;
    });
  });
  return (
    <div className='lk-study-stage lp-marker' {...control} aria-label='Shirts on the poplin roll'>
      <svg viewBox='0 0 1820 1340' aria-hidden='true'>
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
            <path d='M0 0h1510v1150H0Z' />
          </clipPath>
        </defs>
        <g transform='translate(70 100)'>
          <path d='M0 12h1600v1150H0Z' fill='var(--roll-shadow)' opacity='.18' />
          <path d='M0 0h1600v1150H0Z' fill='var(--roll-cloth)' />
          <g clipPath='url(#lp-fabric-area)'>
            <g transform={`translate(${offset} 0)`}>
              {/* SVG use instances can lose inherited label styles at the repeat boundary. */}
              {[-1500, 0, 1500].map((x) => (
                <g key={x} transform={`translate(${x} 0)`}>
                  <CuttingLayout />
                </g>
              ))}
            </g>
          </g>
          <path d='M1410 0h160v1150h-160Z' fill='url(#lp-rolled-shadow)' />
          <path d='M1500 0h180v1150a90 29 0 0 1-180 0Z' fill='url(#lp-roll-light)' />
          <path d='M0 0h1680v1150a90 29 0 0 1-180 0H0Z' fill='url(#lp-weave)' />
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
