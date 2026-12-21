import { Frame, Caption, type ViewProps } from './frame';
export const stampDefaults = () => ({ width: 52, height: 52 });
export function StampView(props: ViewProps) {
  return (
    <Frame {...props}>
      <Caption {...props} className='text-statBig' />
    </Frame>
  );
}
