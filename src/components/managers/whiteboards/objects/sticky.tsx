import { stickyStrip } from '../model/text';
import { usePeopleDirectory } from 'components/people/directory';
import { HANDLE } from 'components/shared/markdown-editor/mention';
import { Frame, Caption, type ViewProps } from './frame';
import { colors } from '../model/objects';
export const stickyDefaults = () => ({ width: 240, height: 240, fontSize: 14 });
function MentionedCaption(props: Parameters<typeof Caption>[0]) {
  const { byHandle } = usePeopleDirectory();
  const { item } = props;
  const marks = [...(item.marks ?? [])];
  for (const match of item.text.matchAll(HANDLE)) {
    const handle = match[2].replace(/[.-]+$/, '').toLowerCase();
    if (!byHandle.has(handle)) continue;
    const from = match.index + match[1].length;
    marks.push({ kind: 'bold', from, to: from + handle.length + 1 });
  }
  return <Caption {...props} item={{ ...item, marks }} />;
}

export function StickyView(props: ViewProps) {
  const Body = !props.editing && props.item.text.includes('@') ? MentionedCaption : Caption;
  const { width: w, height: h, color, author, authorHidden } = props.item;
  const fold = stickyStrip(props.item);
  const signed = !authorHidden && !!author && !props.preview;
  const paper = (
    <g fill={colors[color]} style={{ filter: 'drop-shadow(0 2px 3px rgb(0 0 0 / 0.12))' }}>
      <path d={`M0 0H${w}V${h - fold}l${-fold} ${fold}H0Z`} />
      <path d={`M${w - fold} ${h}v${-fold}h${fold}Z`} className='fill-textColor opacity-15' />
      <path d={`M0 0H${w}V${fold}H0Z`} className='fill-textColor opacity-[0.04]' />
    </g>
  );
  return (
    <Frame {...props} background={paper}>
      {signed && props.selected && (
        <foreignObject width={w} height={fold + 8} pointerEvents='none'>
          <div
            data-sticky-author=''
            title={author}
            className='flex h-full items-center px-2 text-micro text-textColor/60'
          >
            <span className='truncate'>{author}</span>
          </div>
        </foreignObject>
      )}
      <Body
        {...props}
        footer={
          signed &&
          !props.selected && (
            <small
              className='mt-auto max-w-full truncate pt-2 text-micro text-textColor/60'
              style={{ paddingRight: fold }}
            >
              {author}
            </small>
          )
        }
      />
    </Frame>
  );
}
