import type { SVGProps } from 'react';

export function BezierCurveIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg width='16' height='16' viewBox='0 0 16 16' fill='none' {...props}>
      <path d='M3 12V6m10-2v6' stroke='currentColor' strokeWidth='.9' />
      <path d='M3 12C3 6 13 10 13 4' stroke='currentColor' strokeWidth='1.3' />
      <path d='M1.8 10.8h2.4v2.4H1.8zm10-8h2.4v2.4h-2.4z' fill='currentColor' />
      <circle cx='3' cy='6' r='1' fill='currentColor' />
      <circle cx='13' cy='10' r='1' fill='currentColor' />
    </svg>
  );
}
