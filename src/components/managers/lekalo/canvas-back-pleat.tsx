import { ptsAttr } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import { lerp } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { foldedCourses } from './seam-course-measurements';

export function canvasPleats(fixture: ShirtFixture) {
  const courses = foldedCourses(fixture);
  return fixture.seams.flatMap((seam) => {
    const folded = courses.get(seam.id)?.backing;
    if (!folded) return [];
    const panel = folded.side === 0 ? seam.sideA : seam.sideB;
    const mate = folded.side === 0 ? seam.sideB : seam.sideA;
    return folded.guides.map((guide, index) => ({
      ...guide,
      id: seam.id + ':' + index,
      panel: panel.pieceId,
      mate: mate.pieceId,
    }));
  });
}

type Pleat = ReturnType<typeof canvasPleats>[number];

export function CanvasPleat({
  pleat,
  pieceId,
  unit,
  selected,
  interactive,
  onToggle,
}: {
  pleat: Pleat;
  pieceId: string;
  unit: number;
  selected: boolean;
  interactive: boolean;
  onToggle: () => void;
}) {
  const { from, to, catchPoint } = pleat;
  const paper = 'var(--color-bgColor)';
  const accent = 'var(--color-highlightColor)';
  if (pieceId === pleat.mate && selected) {
    const { x, y } = catchPoint;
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
  if (pieceId !== pleat.panel) return null;

  const { outer, inner } = pleat;
  const inset = (line: readonly ShirtPoint[], distance: number) => {
    const crown = line.at(-1)!;
    const foot = line[0]!;
    const length = Math.hypot(crown.x - foot.x, crown.y - foot.y);
    return lerp(crown, foot, Math.min(0.35, (distance * unit) / length));
  };
  const anchor = lerp(inset(outer, 22), inset(inner, 22), 0.5);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  const along = { x: dx / length, y: dy / length };
  const at = (forward: number, across = 0): ShirtPoint => ({
    x: anchor.x + unit * (along.x * forward - along.y * across),
    y: anchor.y + unit * (along.y * forward + along.x * across),
  });
  const arrow = [at(-13), at(13), at(7, 5), at(13), at(7, -5)];
  const guides = [outer, inner];
  const guideHits = guides.map((guide) => [guide[0]!, inset(guide, 12)]);
  const ink = selected ? accent : 'var(--color-textColor)';

  return (
    <g
      data-back-pleat=''
      role={interactive ? 'button' : undefined}
      aria-label={interactive ? 'pleat' : undefined}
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
            data-back-pleat-hit={pleat.id}
            points={ptsAttr(line)}
            fill='none'
            stroke='transparent'
            strokeWidth={index === 0 ? 18 : 12}
            vectorEffect='non-scaling-stroke'
            pointerEvents='stroke'
          />
        ))}
      {selected &&
        [from, to].map(({ x, y }, index) => (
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
