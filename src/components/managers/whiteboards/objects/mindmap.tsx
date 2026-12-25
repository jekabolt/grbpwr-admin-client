import { Frame, Caption, type ViewProps } from './frame';
export const mindmapDefaults = () => ({ width: 240, height: 48 });
export function MindmapView(props: ViewProps) {
  return (
    <Frame {...props} outlined>
      <Caption {...props} />
    </Frame>
  );
}
