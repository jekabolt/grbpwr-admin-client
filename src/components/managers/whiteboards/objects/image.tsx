import type { ViewProps } from './frame';
export const imageDefaults = () => ({ width: 240, height: 48 });
export function ImageView(props: ViewProps) {
  const { item } = props;
  const { width, height } = item;
  return (
    <image
      data-object={item.id}
      aria-label='Image'
      x={item.x}
      y={item.y}
      width={width}
      height={height}
      href={item.imageSrc}
    />
  );
}
