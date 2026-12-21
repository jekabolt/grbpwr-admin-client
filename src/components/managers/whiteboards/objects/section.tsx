import { Frame, Caption, type ViewProps } from './frame';
export const sectionDefaults = () => ({ width: 640, height: 400, text: 'Section' });
export function SectionView(props: ViewProps) {
  return (
    <Frame {...props} outlined fill={props.item.fill}>
      <Caption {...props} />
    </Frame>
  );
}
