import {
  CalloutBox,
  Pill,
  Placeholder,
  Progress,
  SkeletonBlocks,
  SkeletonLine,
  SkeletonRows,
} from 'ui';
import { headerWarningsDemo } from './header-warnings';
import { KitDemo, KitLines, KitMatrix } from './kit-entry';

function PillDemo() {
  const tones = ['ok', 'warn', 'attention', 'mut', 'ink', 'gap'] as const;
  return (
    <KitMatrix
      cols={[...tones]}
      rows={[
        { label: 'tone', cells: tones.map((t) => <Pill tone={t}>{t}</Pill>) },
        {
          label: 'lowercase',
          cells: tones.map((t) => (
            <Pill tone={t} lowercase>
              {t === 'warn' ? 'read only' : t}
            </Pill>
          )),
        },
      ]}
    />
  );
}

function CalloutDemo() {
  return (
    <KitLines
      lines={[
        { label: 'note', content: <CalloutBox>3 sizes open</CalloutBox> },
        { label: 'warning', content: <CalloutBox tone='warning'>round 2</CalloutBox> },
        { label: 'error', content: <CalloutBox tone='error'>trims missing</CalloutBox> },
      ]}
    />
  );
}

function ProgressDemo() {
  return (
    <KitLines
      lines={[0, 62, 100].map((v) => ({ label: `${v}%`, content: <Progress value={v} /> }))}
    />
  );
}

function SkeletonDemo() {
  return (
    <KitLines
      lines={[
        {
          label: 'line',
          content: (
            <div className='flex w-full flex-col gap-1.5'>
              <SkeletonLine width='70%' />
              <SkeletonLine width='50%' />
            </div>
          ),
        },
        {
          label: 'rows',
          content: (
            <table className='w-full'>
              <tbody>
                <SkeletonRows rows={2} widths={['60%', '30%', '40%']} />
              </tbody>
            </table>
          ),
        },
        {
          label: 'blocks',
          content: <SkeletonBlocks count={2} height={32} className='w-full' />,
        },
      ]}
    />
  );
}

function PlaceholderDemo() {
  return (
    <KitMatrix
      cols={['auto', 'square', '3/4', '4/3']}
      rows={[
        {
          label: 'default',
          cells: [
            <Placeholder key='d-auto' label='empty' className='h-16 w-full' />,
            <Placeholder key='d-square' label='square' aspect='square' className='w-24' />,
            <Placeholder key='d-3-4' label='3/4' aspect='3/4' className='w-24' />,
            <Placeholder key='d-4-3' label='4/3' aspect='4/3' className='w-24' />,
          ],
        },
        {
          label: 'no label',
          cells: [
            <Placeholder key='n-auto' className='h-16 w-full' />,
            <Placeholder key='n-square' aspect='square' className='w-24' />,
            <Placeholder key='n-3-4' aspect='3/4' className='w-24' />,
            <Placeholder key='n-4-3' aspect='4/3' className='w-24' />,
          ],
        },
        {
          label: 'dashed · error',
          cells: [
            <Placeholder key='e-auto' label='dashed' dashed className='h-16 w-full' />,
            <Placeholder
              key='e-square'
              label='error'
              tone='error'
              aspect='square'
              className='w-24'
            />,
            <Placeholder key='e-3-4' tone='error' aspect='3/4' className='w-24' />,
            <Placeholder
              key='e-4-3'
              label='error'
              tone='error'
              dashed
              aspect='4/3'
              className='w-24'
            />,
          ],
        },
      ]}
    />
  );
}

export const statusDemos: KitDemo[] = [
  { names: ['Pill'], Demo: PillDemo },
  { names: ['CalloutBox'], Demo: CalloutDemo },
  headerWarningsDemo,
  { names: ['Progress'], Demo: ProgressDemo },
  { names: ['SkeletonLine', 'SkeletonRows', 'SkeletonBlocks'], Demo: SkeletonDemo },
  { names: ['Placeholder'], Demo: PlaceholderDemo },
];
