import { Frame, Caption, type ViewProps } from './frame';
import { colors } from '../model/objects';
export const stickyDefaults = () => ({ width: 240, height: 240 });
export function StickyView(props: ViewProps) {
  return (
    <Frame {...props} raised fill={colors[props.item.color]}>
      <Caption
        {...props}
        footer={
          !props.item.authorHidden && (
            <small className='mt-auto pt-2 text-micro'>{props.item.author}</small>
          )
        }
      />
    </Frame>
  );
}
