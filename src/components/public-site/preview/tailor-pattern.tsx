import { memo } from 'react';
import cut from './front.json';

function Front({ left, pocket }: { left: boolean; pocket: boolean }) {
  return (
    <g transform={left ? 'translate(398 36)' : 'translate(46 36)'}>
      <path className='lk-cut-outline' transform='scale(.295)' d={left ? cut.FP_L : cut.FP_R} />
      <path className='lp-grain' d='M47 164V119m-5 8 5-8 5 8' />
      <path className='lp-folds' d={left ? 'M7 25V216' : 'M87 25V216'} />
      <path className='lp-notch' d={left ? 'M86 78h8M56 3l-2 7' : 'M0 78h8M38 3l2 7'} />
      <text x='47' y='188'>
        {left ? 'FP_L' : 'FP_R'}
      </text>
      {left && pocket && <path className='lp-folds' d='M21 65h41v43l-4 4H25l-4-4Z' />}
    </g>
  );
}

function Sleeve({ left, length, active }: { left: boolean; length: number; active: boolean }) {
  const edge = 100 + 36 * length;
  return (
    <g transform={left ? 'translate(418 284)' : 'translate(122 284)'}>
      <path
        className='lk-cut-outline'
        data-focus={active}
        d={`M-72 39C-41 19 -29 0 0 0S43 22 72 39L62 ${edge}H-62Z`}
      />
      <path className='lp-notch' d='M0 0v9m-39 6 6 7m72-7-6 7' />
      <path className='lp-grain' d='M0 51V24m-5 8 5-8 5 8' />
      <text y='73'>{left ? 'SL_L' : 'SL_R'}</text>
      <path className='lp-folds' d={`M-62 ${edge - 8}H62`} />
      {length > 0 && active && <path className='lp-folds' d='M-64 100H64' />}
      <text y={edge + 24}>{Math.round(30 + 12 * length)} cm</text>
    </g>
  );
}

export const TailorPattern = memo(function TailorPattern({
  length,
  pocket,
  active,
}: {
  length: number;
  pocket: boolean;
  active: boolean;
}) {
  return (
    <div className='lk-study-stage lp-tailor-pattern' aria-hidden='true'>
      <svg viewBox='0 0 540 480'>
        <path className='lk-study-gridline' d='M26 20H514V460H26ZM26 270H514M270 20V460' />
        <path className='lk-study-register' d='M16 20H36M26 10V30M504 460H524M514 450V470' />
        <Front left={false} pocket={false} />
        <Front left pocket={pocket} />
        <path className='lk-cut-outline' d='M197 57L244 39Q270 53 296 39L343 57L340 80H200Z' />
        <text x='270' y='69'>
          BP_2
        </text>
        <path
          className='lk-cut-outline'
          d='M200 93H340Q340 119 354 121L347 253H193L186 121Q200 119 200 93Z'
        />
        <path className='lp-grain' d='M270 204V128m-6 9 6-9 6 9' />
        <path className='lp-notch' d='M186 134h9M354 134h-9M270 93v8M270 253v-8' />
        <text x='270' y='227'>
          BP_1
        </text>
        <path className='lk-cut-outline' d='M199 297Q270 274 341 297L335 320Q270 298 205 320Z' />
        <Sleeve left={false} length={length} active={active} />
        <Sleeve left length={length} active={active} />
        {pocket && (
          <g className='lp-pocket-piece'>
            <path
              className='lk-cut-outline'
              data-focus='true'
              d='M241 347H299V407L292 414H248L241 407Z'
            />
            <path className='lp-grain' d='M241 359H299' />
            <text x='270' y='392'>
              PKT
            </text>
          </g>
        )}
      </svg>
    </div>
  );
});
