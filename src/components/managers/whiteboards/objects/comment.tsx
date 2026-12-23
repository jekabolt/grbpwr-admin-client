import { Frame, Caption, type ViewProps } from './frame';
export const commentDefaults = () => ({ width: 240, height: 48 });
export function CommentView(props: ViewProps) {
  return (
    <Frame {...props}>
      <Caption {...props} className='border border-textColor bg-bgColor' />
    </Frame>
  );
}
