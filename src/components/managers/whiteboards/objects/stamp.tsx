import { Frame, Caption, type ViewProps } from './frame';
import { stampPaints } from '../model/objects';
import { monsterStamp, stampContent, stampSize, type StampChoice } from '../model/stamps';
import { MonsterStampArt } from './monster-stamp';

export function StampBurst({ x, y, stamp }: { x: number; y: number; stamp: StampChoice }) {
  const content = stampContent(stamp);
  const monster = monsterStamp(stamp.id);
  return (
    <g transform={`translate(${x} ${y})`} pointerEvents='none'>
      <g className='motion-safe:animate-bounce [transform-box:fill-box]'>
        {monster ? (
          <g transform={`translate(${-stampSize / 2} ${-stampSize / 2})`}>
            <MonsterStampArt
              outline
              stamp={monster}
              size={stampSize}
              text={content.text}
              look={stamp.look}
            />
          </g>
        ) : (
          <text className='text-statBig'>{content.text}</text>
        )}
      </g>
    </g>
  );
}

export function StampView(props: ViewProps) {
  const { item } = props;
  const monster = monsterStamp(item.monsterStamp);
  const c = item.width / 2;
  const special = monster ? (
    <MonsterStampArt
      outline
      stamp={monster}
      size={item.width}
      text={item.text}
      look={item.stampLook}
    />
  ) : item.text === '•' ? (
    <circle cx={c} cy={c} r={c * 0.55} fill={stampPaints.dot} />
  ) : item.text === '+1' ? (
    <text
      x={c}
      y={c}
      textAnchor='middle'
      dominantBaseline='central'
      fill={stampPaints.plus}
      className='text-statBig font-bold'
    >
      +1
    </text>
  ) : item.text?.startsWith('@') ? (
    <>
      <circle cx={c} cy={c} r={c * 0.8} fill={stampPaints.profile} />
      <text
        x={c}
        y={c}
        textAnchor='middle'
        dominantBaseline='central'
        className='fill-bgColor font-bold'
      >
        {item.text.slice(1)}
      </text>
    </>
  ) : undefined;
  return (
    <Frame {...props}>
      <g
        data-stamp-art={item.width}
        style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
        pointerEvents='none'
      >
        {special ?? <Caption {...props} className='text-statBig' />}
      </g>
    </Frame>
  );
}
