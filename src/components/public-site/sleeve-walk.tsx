import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

// Front armhole and the front half of a short sleeve cap, shoulder to underarm.
const armhole = 'M177 122 C166 165 181 201 222 210';
const cap = 'M0 0 C0 38 38 55 60 92';

function sampleEdge(d: string) {
  const edge = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  edge.setAttribute('d', d);
  const length = edge.getTotalLength();
  const points = Array.from({ length: 101 }, (_, index) => {
    const distance = (length * index) / 100;
    const { x, y } = edge.getPointAtLength(distance);
    const before = edge.getPointAtLength(Math.max(0, distance - 0.5));
    const after = edge.getPointAtLength(Math.min(length, distance + 0.5));
    const angle = (Math.atan2(after.y - before.y, after.x - before.x) * 180) / Math.PI;
    return { x, y, angle };
  });
  return { length, points };
}

function pose({ x, y, angle }: { x: number; y: number; angle: number }) {
  return `translate(${x} ${y}) rotate(${angle})`;
}

export function SleeveWalk() {
  const body = useMemo(() => sampleEdge(armhole), []);
  const sleeve = useMemo(() => sampleEdge(cap), []);
  const [progress, setProgress] = useState(0);
  const drag = useRef<{ id: number; x: number; y: number; start: number; onEdge: boolean } | null>(
    null,
  );
  // A fixed scale matches the two seam lengths. At each step align both
  // points and their tangents so the sleeve rolls without deforming.
  const a = body.points[progress];
  const b = sleeve.points[progress];

  function nearest(event: PointerEvent<SVGSVGElement>) {
    const matrix = event.currentTarget.getScreenCTM()!;
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    let index = 0;
    let distance = Infinity;
    body.points.forEach(({ x, y }, i) => {
      const gap = Math.hypot(p.x - x, p.y - y);
      if (gap < distance) {
        index = i;
        distance = gap;
      }
    });
    // Let a finger land exactly on the shoulder, notch or underarm.
    const mark = Math.round(index / 50) * 50;
    return { index: Math.abs(index - mark) <= 2 ? mark : index, distance: distance * matrix.a };
  }

  function start(event: PointerEvent<SVGSVGElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    const { index, distance } = nearest(event);
    const onEdge = distance <= 22;
    if (onEdge) setProgress(index);
    drag.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      start: progress,
      onEdge,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent<SVGSVGElement>) {
    const current = drag.current;
    if (current?.id !== event.pointerId) return;
    if (current.onEdge) {
      setProgress(nearest(event).index);
      return;
    }
    const scale = event.currentTarget.getScreenCTM()!.a;
    const delta = event.clientX - current.x + event.clientY - current.y;
    setProgress(
      Math.max(0, Math.min(100, Math.round(current.start + (delta * 100) / (body.length * scale)))),
    );
  }

  function step(event: KeyboardEvent<SVGSVGElement>) {
    const positions: Record<string, number> = {
      ArrowRight: progress + 5,
      ArrowUp: progress + 5,
      ArrowLeft: progress - 5,
      ArrowDown: progress - 5,
      Home: 0,
      End: 100,
    };
    if (!Object.hasOwn(positions, event.key)) return;
    event.preventDefault();
    setProgress(Math.max(0, Math.min(100, positions[event.key])));
  }

  return (
    <svg
      className='lk-pattern-plate lk-walk'
      viewBox='0 0 405 360'
      role='slider'
      tabIndex={0}
      aria-label='Walk the sleeve cap along the armhole'
      aria-valuenow={progress}
      aria-valuetext={progress === 100 ? 'Underarm matched' : `${progress}%`}
      onKeyDown={step}
      onPointerDown={start}
      onPointerMove={move}
      onLostPointerCapture={() => {
        drag.current = null;
      }}
    >
      <path className='lk-plate-grid' d='M25 25H380V335H25ZM25 180H380M202.5 25V335' />
      <path className='lk-plate-edge' d='M16 25H34M25 16V34M371 335H389M380 326V344' />
      <path
        className='lk-plate-cut'
        d={`${armhole} Q209 263 215 311 L51 311 V148 Q98 142 102 98 Z`}
      />
      <path
        className='lk-plate-echo'
        d='M59 304V155Q100 149 108 108L167 127M213 219Q203 255 207 304H59'
      />
      <path className='lk-plate-edge' d='M115 173V269 M110 180l5-7 5 7 M110 262l5 7 5-7' />
      <path className='lk-walk-edge' d={armhole} />
      <path className='lk-walk-edge' transform={pose(body.points[50])} d='M0 0v14' />
      <g
        transform={`${pose(a)} scale(${body.length / sleeve.length}) rotate(${-b.angle}) translate(${-b.x} ${-b.y})`}
      >
        <path className='lk-plate-cut' d={`${cap} L155 66V-66L60-92C42-55 0-46 0 0Z`} />
        <path className='lk-plate-echo' d='M67 82L147 60V-60L66-83C47-49 8-41 8 0' />
        <path className='lk-plate-edge' d='M49 0H120 M56-5l-7 5 7 5 M113-5l7 5-7 5' />
        <path className='lk-walk-edge' d={cap} />
        <path className='lk-walk-edge' transform={pose(sleeve.points[50])} d='M0 0v-14' />
      </g>
      <path
        className='lk-walk-trace'
        d={armhole}
        pathLength='100'
        strokeDasharray={`${progress} 101`}
      />
      <g transform={`translate(${a.x} ${a.y})`} className='lk-walk-contact'>
        <circle r='8' />
        {progress === 100 ? <path d='M-4 0l3 3 5-6' /> : <circle r='2.5' />}
      </g>
    </svg>
  );
}
