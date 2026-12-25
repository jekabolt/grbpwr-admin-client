import { Frame, Caption, type ViewProps } from './frame';
export const stampDefaults = () => ({ width: 52, height: 52 });
// FigJam's wheel has three stamps that are not emoji: +1, a pink dot and the author's initials
// (stored as '@AB'); the rest are emoji drawn as text.
export function StampView(props: ViewProps) {
  const { item } = props;
  const c = item.width / 2;
  const special =
    item.text === '•' ? (
      <circle cx={c} cy={c} r={c * 0.55} className='fill-(--fj-pink)' />
    ) : item.text === '+1' ? (
      <text
        x={c}
        y={c}
        textAnchor='middle'
        dominantBaseline='central'
        className='fill-(--fj-accent) text-statBig font-bold'
      >
        +1
      </text>
    ) : item.text?.startsWith('@') ? (
      <>
        <circle cx={c} cy={c} r={c * 0.8} className='fill-(--fj-select)' />
        <text
          x={c}
          y={c}
          textAnchor='middle'
          dominantBaseline='central'
          className='fill-(--fj-surface) font-bold'
        >
          {item.text.slice(1)}
        </text>
      </>
    ) : undefined;
  return <Frame {...props}>{special ?? <Caption {...props} className='text-statBig' />}</Frame>;
}
