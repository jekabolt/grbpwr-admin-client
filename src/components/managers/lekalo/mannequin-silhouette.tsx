import { useMemo } from 'react';
import { renderMannequinOrthographicProjection } from 'components/managers/lekalo/vendor/components/shared/mannequin-orthographic-projection';
import {
  projectCurrentModelDisplayedTriangleBodyInputV1,
  type ModelDisplayedTriangleBodyOwnedInputV1,
} from 'components/cloth-simulation-spike/model-displayed-triangle-body-input-v1';
import type { BoxMm } from 'lib/pattern-import/types';

export function ShirtMannequinSilhouette({
  body,
  bounds,
}: {
  body: ModelDisplayedTriangleBodyOwnedInputV1 | null;
  bounds: BoxMm;
}) {
  const image = useMemo(() => {
    const mesh = projectCurrentModelDisplayedTriangleBodyInputV1(body);
    return mesh ? renderMannequinOrthographicProjection(mesh, 0) : undefined;
  }, [body]);
  if (!image) return null;
  const x = (bounds.minX + bounds.maxX - image.width) / 2;
  const y = -bounds.minY - image.height;
  return (
    <image
      data-mannequin-silhouette=''
      aria-label='Mannequin silhouette'
      href={image.url}
      x={x}
      y={y}
      width={image.width}
      height={image.height}
      opacity={0.19}
      pointerEvents='none'
    />
  );
}
