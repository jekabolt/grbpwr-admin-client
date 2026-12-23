import { Frame, Caption, type ViewProps } from './frame';
export const textDefaults = () => ({ width: 240, height: 48 });
export function TextView(props: ViewProps) {
  return (
    <Frame {...props}>
      <Caption {...props} />
    </Frame>
  );
}
