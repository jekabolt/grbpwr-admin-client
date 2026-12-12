import { ptsAttr } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import { lerp } from 'lib/grade-map/geom';
import { planAuthoredYoke } from './fashioncraft-authored-yoke';
import type { ShirtFixture, ShirtPoint } from './fixture';
import type { ShirtReference, ShirtReferenceRole } from './shirt-reference';

export function readCanvasBackPleat(fixture: ShirtFixture, reference?: ShirtReference) {
  const pieceId = (role: ShirtReferenceRole) =>
    reference?.find((entry) => entry.role === role)?.pieceId ??
    (fixture.canonicalShirt ? role : undefined);
  const back = pieceId('BP_1');
  const yoke = pieceId('BP');
  const facing = pieceId('BP_2');
  if (!back || !yoke || !facing) return;
  try {
    const fold = planAuthoredYoke(fixture, { back, yoke, facing })?.finishedPattern;
    if (fold) return { back, yoke, ...fold };
  } catch {
    // When the saved guides and sewing no longer agree, there is no verified match to show.
  }
}

type BackPleat = NonNullable<ReturnType<typeof readCanvasBackPleat>>;

export function CanvasBackPleat({
  pleat,
  pieceId,
  unit,
  selected,
  interactive,
  onToggle,
}: {
  pleat: BackPleat;
  pieceId: string;
  unit: number;
  selected: boolean;
  interactive: boolean;
  onToggle: () => void;
}) {
  const { first, last, yokeCatch } = pleat.plan.pleat;
  const paper = 'var(--color-bgColor)';
  const accent = 'var(--color-highlightColor)';
  if (pieceId === pleat.yoke && selected) {
    const { x, y } = yokeCatch.sewing;
    const r = 5 * unit;
    return (
      <polygon
        data-back-pleat-yoke-catch=''
        points={ptsAttr([
          { x: x - r, y },
          { x, y: y + r },
          { x: x + r, y },
          { x, y: y - r },
        ])}
        fill={paper}
        stroke={accent}
        strokeWidth={2}
        vectorEffect='non-scaling-stroke'
        pointerEvents='none'
      />
    );
  }
  if (pieceId !== pleat.back) return null;

  const { outer, inner } = pleat;
  const creaseLength = Math.hypot(outer[1].x - outer[0].x, outer[1].y - outer[0].y);
  const inset = Math.min(0.35, (22 * unit) / creaseLength);
  const anchor = lerp(lerp(outer[1], outer[0], inset), lerp(inner[1], inner[0], inset), 0.5);
  // The moving outer notch lands on the fixed notch at the outer crease.
  const dx = last.cut.x - first.cut.x;
  const dy = last.cut.y - first.cut.y;
  const length = Math.hypot(dx, dy);
  const along = { x: dx / length, y: dy / length };
  const at = (forward: number, across = 0): ShirtPoint => ({
    x: anchor.x + unit * (along.x * forward - along.y * across),
    y: anchor.y + unit * (along.y * forward + along.x * across),
  });
  const arrow = [at(-13), at(13), at(7, 5), at(13), at(7, -5)];
  const guides = [outer, inner];
  const guideHits = guides.map(([foot, crown]) => [
    foot,
    lerp(crown, foot, Math.min(0.35, (12 * unit) / creaseLength)),
  ]);
  const ink = selected ? accent : 'var(--color-textColor)';

  return (
    <g
      data-back-pleat=''
      role={interactive ? 'button' : undefined}
      aria-label={interactive ? 'Back pleat' : undefined}
      aria-pressed={interactive ? selected : undefined}
      tabIndex={interactive ? 0 : undefined}
      className={interactive ? 'group cursor-pointer outline-none' : undefined}
      onKeyDown={
        interactive
          ? (event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              event.stopPropagation();
              onToggle();
            }
          : undefined
      }
    >
      {guides.map((guide, index) => (
        <polyline
          key={index}
          points={ptsAttr(guide)}
          fill='none'
          stroke={ink}
          strokeWidth={selected ? 2 : 1.4}
          strokeDasharray={index === 0 ? '6 3' : '2 3'}
          vectorEffect='non-scaling-stroke'
          pointerEvents='none'
        />
      ))}
      <g fill='none' strokeLinecap='round' strokeLinejoin='round' pointerEvents='none'>
        <polyline
          points={ptsAttr(arrow)}
          stroke={paper}
          strokeWidth={6}
          vectorEffect='non-scaling-stroke'
        />
        <polyline
          data-back-pleat-arrow=''
          points={ptsAttr(arrow)}
          stroke={ink}
          strokeWidth={2}
          className='group-hover:stroke-[var(--color-highlightColor)] group-focus-visible:stroke-[var(--color-highlightColor)] group-focus-visible:stroke-[3]'
          vectorEffect='non-scaling-stroke'
        />
      </g>
      {interactive &&
        [arrow, ...guideHits].map((line, index) => (
          <polyline
            key={index}
            data-back-pleat-hit=''
            points={ptsAttr(line)}
            fill='none'
            stroke='transparent'
            strokeWidth={index === 0 ? 18 : 12}
            vectorEffect='non-scaling-stroke'
            pointerEvents='stroke'
          />
        ))}
      {selected &&
        [first.cut, last.cut].map(({ x, y }, index) => (
          <circle
            key={index}
            data-back-pleat-notch=''
            cx={x}
            cy={-y}
            r={4.5 * unit}
            fill='none'
            stroke={accent}
            strokeWidth={2.25}
            vectorEffect='non-scaling-stroke'
            pointerEvents='none'
          />
        ))}
    </g>
  );
}
