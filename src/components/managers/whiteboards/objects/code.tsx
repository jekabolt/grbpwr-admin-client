import { Frame, Caption, type ViewProps } from './frame';
export const codeDefaults = () => ({ width: 240, height: 48 });
export function CodeView(props: ViewProps) {
  return (
    <Frame {...props} outlined>
      <Caption {...props} className='font-mono' />
    </Frame>
  );
}
