// Path geometry shared with the approved grading workbench.
const symbols = {
  undo: 'M9 4L3 10L9 16M3 10H15Q21 10 21 15T15 20H11',
  redo: 'M15 4L21 10L15 16M21 10H9Q3 10 3 15T9 20H13',
  layers: 'M2 7L12 2L22 7L12 12L2 7ZM2 12L12 17L22 12M2 17L12 22L22 17',
  fit: 'M9 3H3V9M15 3H21V9M21 15V21H15M9 21H3V15M8 8H16V16H8Z',
  stack: 'M3 21V4H20M8 21V9H20M13 21V14H20',
  left: 'M15 5L8 12L15 19',
  right: 'M9 5L16 12L9 19',
  up: 'M5 15L12 8L19 15',
  down: 'M5 9L12 16L19 9',
  eye: 'M2 12Q12 -2 22 12Q12 26 2 12ZM15 12A3 3 0 1 0 9 12A3 3 0 1 0 15 12',
  hide: 'M3 3L21 21M3 10L2 12Q7 20 15 18M8 6Q16 3 22 12L19 15',
  lock: 'M5 10H19V21H5ZM8 10V7a4 4 0 0 1 8 0V10M12 14V17',
  open: 'M5 10H19V21H5ZM8 10V7a4 4 0 0 1 8 0M12 14V17',
  ghost: 'M3 12A9 9 0 1 0 21 12A9 9 0 1 0 3 12M12 3V21M9 4V20M6 6V18',
  table: 'M3 4H21V20H3ZM3 9H21M3 14H21M9 4V20M15 4V20',
  more: 'M4 12h2m5 0h2m5 0h2',
  close: 'M5 5L19 19M19 5L5 19',
  point: 'M5 12a7 7 0 1 0 14 0a7 7 0 1 0-14 0M12 1V5M12 19V23M1 12H5M19 12H23',
  lens: 'M2 10a8 8 0 1 0 16 0a8 8 0 1 0-16 0M16 16L22 22M6 10H14M10 6V14',
};
export function GradeIcon({ name, size = 17 }: { name: keyof typeof symbols; size?: number }) {
  return (
    <svg
      aria-hidden
      viewBox='0 0 24 24'
      width={size}
      height={size}
      fill='none'
      stroke='currentColor'
      strokeWidth={1.7}
      strokeLinejoin='round'
    >
      <path d={symbols[name]} />
    </svg>
  );
}
export function SizeSwatch({ color }: { color: string }) {
  return <span aria-hidden className='grade-swatch' style={{ backgroundColor: color }} />;
}
