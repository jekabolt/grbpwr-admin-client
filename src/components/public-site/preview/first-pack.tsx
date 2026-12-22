import { useEffect, useId, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from 'ui';
import { wsLocal } from 'lib/workspace/storage';
import sample from './sample-01.webp';
import { artworkFor } from './design';

// Keep labels on the dotted paper, aligned in two rows clear of the fabric.
const details = [
  {
    key: 'mark',
    label: 'Chest logo',
    options: ['Print', 'Embroidery'],
    x: -40,
    lineY: 68,
    leader: 'H144L343 368',
  },
  {
    key: 'collar',
    label: 'Collar',
    options: ['Body poplin', 'White twill', 'Navy twill'],
    x: 1162,
    lineY: 68,
    leader: 'H718L654 132',
  },
  {
    key: 'buttons',
    label: 'Front buttons',
    options: ['Pearl', 'Black horn', 'Metal'],
    x: -40,
    lineY: 754,
    leader: 'H166L318 602H548',
  },
  {
    key: 'stitch',
    label: 'Sleeve hem',
    options: ['Single row', 'Double row', 'Contrast'],
    x: 1162,
    lineY: 754,
    leader: 'H1021L937 670',
  },
] as const;
type Detail = (typeof details)[number]['key'];
export type ShirtSpec = Record<Detail, number> & { width: number; diameter: number };
const initialSpec: ShirtSpec = {
  mark: 0,
  collar: 0,
  buttons: 2,
  stitch: 0,
  width: 203,
  diameter: 11,
};

// The comparison uses the coordinates of the moodboard photo. Its flat and
// fabric view share the same landmarks, even when only half of each is shown.
const outline =
  'M481 16L446 79Q315 136 277 166Q237 194 193 302Q149 430 102 688L277 723L262 1220Q555 1228 850 1220L826 723L1015 688Q962 440 916 302Q869 184 836 161Q796 131 674 81L638 18Q565 0 481 16Z';
const collar =
  'M481 16Q476 47 534 107L472 177Q448 121 443 80Z M638 18Q645 53 596 106L657 176Q674 117 677 82Z';
const frontButtons = [
  [541, 127],
  [560, 189],
  [560, 320],
  [560, 457],
  [561, 602],
  [563, 748],
  [563, 894],
];

function Details({ spec, fabric = false }: { spec: ShirtSpec; fabric?: boolean }) {
  const id = useId();
  const trim = ['var(--sh-pearl)', 'var(--sh-horn)', 'var(--sh-metal)'][spec.buttons];
  const hem = 'M110 655L278 690M825 690L1007 655';
  return (
    <g className={fabric ? 'lp-fabric-details' : undefined}>
      <defs>
        <linearGradient id={id} x2='0.8' y2='1'>
          <stop stopColor='white' stopOpacity='.7' />
          <stop offset='.38' stopColor={trim} />
          <stop offset='.75' stopColor={spec.buttons === 2 ? 'white' : trim} />
          <stop offset='1' stopColor='black' stopOpacity='.3' />
        </linearGradient>
      </defs>
      <path
        d={collar}
        fill={spec.collar === 2 ? 'var(--sh-twill)' : 'var(--lk-white)'}
        fillOpacity={spec.collar ? (fabric ? 0.83 : 1) : 0}
        stroke={fabric ? 'var(--sh-twill)' : 'var(--lk-ink)'}
        strokeOpacity={fabric ? 0.12 : 1}
        strokeWidth='2.5'
      />
      {!fabric && (
        <path
          d='M450 82Q457 131 474 166L528 104M670 82Q667 132 654 165L602 104'
          fill='none'
          stroke={spec.collar === 2 ? 'white' : 'var(--lk-ink)'}
          strokeWidth='1.5'
          strokeDasharray='5 4'
        />
      )}
      {frontButtons.map(([x, y]) => (
        <g transform={`translate(${x} ${y}) scale(${(spec.diameter ?? 11) / 11})`} key={y}>
          <circle
            r='10.5'
            stroke={fabric ? 'var(--sh-rim)' : 'var(--lk-ink)'}
            strokeWidth={fabric ? 1 : 3}
            fill={trim}
          />
          {fabric && <circle r='9' fill={`url(#${id})`} />}
          <path
            d='M-3 -3h.1M3 -3h.1M-3 3h.1M3 3h.1'
            stroke={spec.buttons === 1 ? 'white' : 'var(--lk-ink)'}
            strokeWidth='3.2'
            strokeLinecap='round'
          />
        </g>
      ))}
      <g
        fill='none'
        stroke={
          spec.stitch === 2
            ? 'var(--lk-highlight)'
            : fabric
              ? 'var(--sh-topstitch)'
              : 'var(--lk-ink)'
        }
        strokeDasharray='6 4'
        strokeWidth={spec.stitch === 2 ? 5 : 2}
      >
        <path d={hem} />
        <path d={hem} transform='translate(0 10)' opacity={spec.stitch === 1 ? 1 : 0} />
      </g>
    </g>
  );
}

function Flat({ spec }: { spec: ShirtSpec }) {
  return (
    <g>
      <g stroke='var(--lk-ink)' strokeWidth='3' fill='var(--lk-white)'>
        <path d={outline} />
        <path d='M481 16Q476 48 534 107L562 136L596 106Q645 53 638 18Z' />
        <path d='M277 170Q298 280 277 723M839 170Q818 293 826 723' fill='none' />
        <path
          d='M193 302Q244 315 285 355M916 302Q870 310 826 355M534 107Q598 133 538 164V1224M584 140V1224'
          fill='none'
        />
        <path
          d='M446 92Q320 142 282 178Q239 225 201 293M676 92Q810 139 836 177Q874 222 908 293M198 293Q238 302 284 345M910 293Q864 304 829 345M546 162V1224M576 162V1224M496 60Q564 51 630 60M263 1198Q555 1206 849 1198'
          fill='none'
          strokeWidth='1.8'
          strokeDasharray='7 5'
        />
      </g>
      <Details spec={spec} />
    </g>
  );
}

const artworkScale = 0.84;

const preferenceKey = 'landing.sh01.first-pack.v1';

function readSelection(): ShirtSpec | null {
  try {
    const raw = wsLocal.getItem(preferenceKey);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    const spec = { ...initialSpec };
    for (const { key, options } of details) {
      const index = saved[key];
      if (!Number.isInteger(index) || index < 0 || index >= options.length) return null;
      spec[key] = index;
    }
    return spec;
  } catch {
    return null;
  }
}

export function useShirtSelection() {
  const [selection, setSelection] = useState(readSelection);
  function choose(spec: ShirtSpec) {
    setSelection(spec);
    const { mark, collar, buttons, stitch } = spec;
    try {
      wsLocal.setItem(preferenceKey, JSON.stringify({ mark, collar, buttons, stitch }));
    } catch {
      // The preview still works in memory when browser storage is disabled.
    }
  }
  return {
    spec: selection ?? initialSpec,
    firstVisit: selection === null,
    choose,
  };
}

type PackProps = ReturnType<typeof useShirtSelection>;
// The first reveal belongs to this page view. Only the garment choices persist.
type Stage = 'waiting' | 'flat' | 'fade' | 0 | 1 | 'photo';

function Comparison({ spec, firstVisit, choose }: PackProps) {
  const id = useId();
  const board = useRef<HTMLDivElement>(null);
  const [params] = useSearchParams();
  const [stage, setStage] = useState<Stage>(() =>
    params.get('preview') === 'still' ? 'flat' : 'waiting',
  );
  const photo = stage !== 'flat' && stage !== 'waiting';
  const showGuides = photo && stage !== 'fade';
  const [picked, setPicked] = useState<Partial<Record<Detail, boolean>>>({});
  const width = spec.width * artworkScale;

  useEffect(() => {
    if (stage !== 'waiting' || !board.current) return;
    let timer: number | undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        window.clearTimeout(timer);
        if (entry.intersectionRatio >= 0.5) {
          timer = window.setTimeout(() => setStage('fade'), 950);
        }
      },
      { threshold: 0.5 },
    );
    observer.observe(board.current);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [stage]);

  useEffect(() => {
    if (stage !== 0 && stage !== 1) return;
    const timer = window.setTimeout(() => setStage(stage === 0 ? 1 : 'photo'), 950);
    return () => window.clearTimeout(timer);
  }, [stage]);

  // Preview alternatives together. Only explicit choices change the shared tech pack.
  const shown = { ...spec };
  if (stage === 0 || stage === 1) {
    for (const { key, options } of details) {
      if (!picked[key]) shown[key] = (spec[key] + options.length - 2 + stage) % options.length;
    }
  }
  function toggle() {
    setStage(photo ? 'flat' : stage === 'waiting' ? 'fade' : 'photo');
  }
  function cycle({ key, options }: (typeof details)[number]) {
    if (stage !== 'photo') setPicked((prev) => ({ ...prev, [key]: true }));
    choose({ ...spec, [key]: (shown[key] + 1) % options.length });
  }
  return (
    <div ref={board} className='lk-study-stage lp-comparison'>
      <Button className='lp-paper-toggle' onClick={toggle}>
        <span className='sr-only'>
          {photo ? 'Show the SH–01 technical flat' : 'Show the SH–01 fabric photo'}
        </span>
      </Button>
      <svg viewBox='-87 -60 1296 926' aria-label='SH–01 short-sleeve shirt' role='group'>
        <defs>
          <clipPath id={id}>
            <path d={outline} />
          </clipPath>
          <marker
            id={id + '-arrow'}
            viewBox='0 0 24 24'
            markerWidth='21'
            markerHeight='21'
            markerUnits='userSpaceOnUse'
            refX='22'
            refY='12'
            orient='auto'
          >
            <path d='M2 2L22 12L2 22' fill='none' stroke='currentColor' strokeWidth='2.5' />
          </marker>
        </defs>
        {/* An opaque backing keeps the dotted board out of the crossfade. */}
        <path d={outline} fill='var(--lk-white)' />
        <g className='lp-flat-layer' opacity={photo ? 0 : 1}>
          <Flat spec={spec} />
        </g>
        <g
          className='lp-photo-layer'
          clipPath={`url(#${id})`}
          opacity={photo ? 1 : 0}
          onTransitionEnd={(event) => {
            if (event.target !== event.currentTarget || stage !== 'fade') return;
            setStage(firstVisit ? 0 : 'photo');
            if (firstVisit) choose(spec);
          }}
        >
          <image href={sample} width='1122' height='1402' />
          <path
            d='M470 0L481 16Q476 48 534 107L563 132L596 106Q645 53 638 18L651 0Z'
            fill='var(--sh-facing)'
          />
          <path d='M496 60Q564 51 630 60' fill='none' stroke='var(--sh-thread)' strokeWidth='3' />
          <Details spec={shown} fabric />
        </g>
        {details[0].options.map((name, index) => (
          <image
            key={name}
            className='lp-fabric-mark'
            href={artworkFor(index)}
            opacity={shown.mark === index ? 1 : 0}
            x={428 - width / 2}
            y={445 - width / 2}
            width={width}
            height={width}
          />
        ))}
        <g className='lp-detail-guides' aria-hidden={!showGuides} opacity={showGuides ? 1 : 0}>
          {details.map((detail) => {
            const { key, label, options, x, lineY, leader } = detail;
            const y = lineY < 400 ? lineY - 20 : lineY + 54;
            const line = `M${x} ${lineY}${leader}`;
            const value = options[shown[key]];
            const right = x > 0;
            return (
              <g
                key={key}
                className='lp-detail-guide'
                role='button'
                tabIndex={showGuides ? 0 : -1}
                aria-label={`${label}: ${value}. Next option`}
                onClick={() => cycle(detail)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' && e.key !== ' ') return;
                  e.preventDefault();
                  if (!e.repeat) cycle(detail);
                }}
              >
                <path className='lp-guide-line' d={line} markerEnd={`url(#${id}-arrow)`} />
                <path
                  d={line}
                  fill='transparent'
                  stroke='transparent'
                  strokeWidth='40'
                  vectorEffect='non-scaling-stroke'
                />
                <rect
                  x={right ? x - 352 : x - 20}
                  y={y - 80}
                  width='372'
                  height='132'
                  fill='transparent'
                />
                <text key={value} x={x} y={y} textAnchor={right ? 'end' : 'start'}>
                  {value}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}

export function FirstPack(props: PackProps) {
  return (
    <section
      className='lp-chapter lp-first-pack'
      id='first-pack'
      aria-labelledby='first-pack-heading'
    >
      <div className='lp-copy'>
        <h2 id='first-pack-heading'>From moodboard to first tech pack.</h2>
        <p>
          Lekalo turns your sketches and references into a technical flat and a fabric preview.
          Decide on artwork, fabrics, buttons and stitching before drafting patterns or planning the
          sewing sequence.
        </p>
        <small>
          Click the shirt to switch between flat and photo. Select a label or arrow to change a
          detail.
        </small>
      </div>
      <Comparison {...props} />
    </section>
  );
}
