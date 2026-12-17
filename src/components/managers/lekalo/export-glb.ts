import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CanvasTexture,
  CylinderGeometry,
  DoubleSide,
  FrontSide,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  Vector3,
  type Texture,
} from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

import { makeClothZipMesh } from 'components/managers/lekalo/vendor/components/shared/measurement-surface-cloth-zip-v1';
import { createSurfaceButton, releaseSurfaceButton } from 'components/managers/lekalo/vendor/components/shared/measurement-surface-cloth-button-v1';
import { createMeasurementSurfaceClothLabelV1 } from 'components/managers/lekalo/vendor/components/shared/measurement-surface-cloth-label-v1';
import type { MeasurementSurfaceAcceptedClothV1 } from 'components/managers/lekalo/vendor/components/shared/measurement-watertight-surface-v1-stage';

import type { ShirtFixture } from './fixture';
import type { ShirtClothFrame } from './simulation';

export function canExportShirtGlb(
  frame: MeasurementSurfaceAcceptedClothV1 | undefined,
): frame is MeasurementSurfaceAcceptedClothV1 {
  if (
    !frame?.isCurrent() ||
    !Number.isSafeInteger(frame.frameNumber) ||
    frame.frameNumber < 0 ||
    !frame.ranges.length ||
    !frame.positionsM.length ||
    !frame.positionsM.every(Number.isFinite)
  )
    return false;

  let end = 0;
  for (const { triangleOffset, triangleCount, color } of frame.ranges) {
    if (
      triangleOffset !== end ||
      !Number.isSafeInteger(triangleCount) ||
      triangleCount <= 0 ||
      !Number.isInteger(color) ||
      color < 0 ||
      color > 0xffffff
    )
      return false;
    end += triangleCount;
  }
  return end * 9 === frame.positionsM.length;
}

/**
 * GLB cannot carry the fitting viewer's custom print blending shader. Flatten its PNG over
 * the fabric colour in cut-chart UV space so transparency and the uncovered cut stay cloth.
 */
function bakeShirtGlbPrint(input: Texture, fabricColor: number) {
  const image: unknown = input.image;
  if (!(image instanceof HTMLImageElement || image instanceof HTMLCanvasElement)) return null;
  const imageWidth = image instanceof HTMLImageElement ? image.naturalWidth : image.width;
  const imageHeight = image instanceof HTMLImageElement ? image.naturalHeight : image.height;
  if (!imageWidth || !imageHeight) return null;
  const scaleU = input.repeat.x;
  const scaleV = input.repeat.y;
  if (!(scaleU > 0) || !(scaleV > 0)) return null;
  const width = imageWidth * scaleU;
  const height = imageHeight * scaleV;
  const factor = Math.min(1, 2048 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * factor));
  canvas.height = Math.max(1, Math.round(height * factor));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('The printable texture could not be prepared for 3D export.');
  ctx.fillStyle = `#${fabricColor.toString(16).padStart(6, '0')}`;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(
    image,
    (-input.offset.x / scaleU) * canvas.width,
    (1 - (1 - input.offset.y) / scaleV) * canvas.height,
    canvas.width / scaleU,
    canvas.height / scaleV,
  );
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export async function makeShirtGlbDownload(
  fixture: ShirtFixture,
  frame: Omit<MeasurementSurfaceAcceptedClothV1, 'ranges'> & Pick<ShirtClothFrame, 'ranges'>,
) {
  if (!canExportShirtGlb(frame)) throw new Error('An accepted, current cloth frame is required.');

  const size = fixture.projection.sizeToken;
  const group = new Group();
  group.name = `Lekalo Shirt ${size}`;
  group.userData = { size, frameNumber: frame.frameNumber, sourceSha256: fixture.sha256 };

  const artwork =
    frame.artwork?.uvsInDrawOrder.length === (frame.positionsM.length / 3) * 2 &&
    frame.artwork.texturesInRangeOrder.length === frame.ranges.length &&
    frame.artwork.uvsInDrawOrder.every(Number.isFinite)
      ? frame.artwork
      : undefined;

  try {
    for (const [index, range] of frame.ranges.entries()) {
      const { triangleOffset, triangleCount, color, sourcePiece } = range;
      const inputTexture = artwork?.texturesInRangeOrder[index];
      const map = inputTexture ? bakeShirtGlbPrint(inputTexture, color) : null;
      const geometry = new BufferGeometry();
      const mesh = new Mesh(
        geometry,
        new MeshStandardMaterial({
          color: map ? 0xffffff : color,
          map,
          roughness: 0.75,
          metalness: 0,
          side: frame.showBackside === false ? FrontSide : DoubleSide,
        }),
      );
      mesh.name = sourcePiece?.pieceId ?? range.patternPieceId ?? `Cloth ${index + 1}`;
      group.add(mesh);
      geometry.setAttribute(
        'position',
        new BufferAttribute(
          frame.positionsM.slice(triangleOffset * 9, (triangleOffset + triangleCount) * 9),
          3,
        ),
      );
      if (map && artwork) {
        const firstCorner = triangleOffset * 3;
        geometry.setAttribute(
          'uv',
          new BufferAttribute(
            artwork.uvsInDrawOrder.slice(firstCorner * 2, (firstCorner + triangleCount * 3) * 2),
            2,
          ),
        );
      }
      if (frame.normals?.length === frame.positionsM.length && frame.normals.every(Number.isFinite))
        geometry.setAttribute(
          'normal',
          new BufferAttribute(
            frame.normals.slice(triangleOffset * 9, (triangleOffset + triangleCount) * 9),
            3,
          ),
        );
      else geometry.computeVertexNormals();
    }

    for (const surface of frame.zippers ?? []) group.add(makeClothZipMesh(surface));

    for (const [index, button] of (frame.buttons ?? []).entries()) {
      const rich = createSurfaceButton(button);
      if (rich) {
        rich.name = button.zipperHardware?.kind === 'slider'
          ? 'Zipper slider · ' + button.zipperHardware.slider + ' · ' + button.zipperHardware.puller
          : button.zipperHardware ? rich.name :
            button.id?.endsWith(':underbutton') ? 'Underbutton' : `Button ${index + 1}`;
        group.add(rich);
        continue;
      }
      const { positionM, normal, radiusM, style, color } = button;
      if (![...positionM, ...normal, radiusM].every(Number.isFinite) || radiusM <= 0) continue;
      const axis = new Vector3(...normal);
      if (axis.lengthSq() < 1e-8) continue;
      axis.normalize();
      const depth = radiusM * (style === 'shank' ? 0.45 : 0.3);
      const mesh = new Mesh(
        new CylinderGeometry(radiusM, radiusM, depth, 24),
        new MeshStandardMaterial({ color: color ?? 0x4c423b, roughness: style === 'jeans' || style === 'stud' ? 0.3 : 0.55 }),
      );
      mesh.name = `Button ${index + 1}`;
      if (style === 'toggle' || style === 'frog') mesh.scale.set(1.6, 1, 0.55);
      mesh.position.set(...positionM).addScaledVector(axis, depth / 2);
      mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), axis);
      group.add(mesh);
    }

    if (
      'threadSegmentsM' in frame &&
      frame.threadSegmentsM instanceof Float32Array &&
      frame.threadSegmentsM.length &&
      frame.threadSegmentsM.length % 6 === 0 &&
      frame.threadSegmentsM.every(Number.isFinite)
    ) {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(frame.threadSegmentsM, 3));
      const threadColors = 'threadColors' in frame && frame.threadColors instanceof Uint32Array
        ? frame.threadColors : undefined;
      const styled = threadColors?.length === frame.threadSegmentsM.length / 3;
      if (styled) {
        const color = new Color();
        const rgb = new Float32Array(frame.threadSegmentsM.length);
        threadColors!.forEach((value, index) => color.setHex(value).toArray(rgb, index * 3));
        geometry.setAttribute('color', new BufferAttribute(rgb, 3));
      }
      const thread = new LineSegments(geometry, new LineBasicMaterial({
        color: styled ? 0xffffff : 0x3c302b, vertexColors: styled,
      }));
      thread.name = 'Topstitch';
      group.add(thread);
    }

    for (const label of frame.labels ?? []) {
      const patch = createMeasurementSurfaceClothLabelV1(label);
      if (patch) group.add(patch);
    }
    const bytes = await new GLTFExporter().parseAsync(group, { binary: true });
    if (!(bytes instanceof ArrayBuffer)) throw new Error('Three.js did not produce a binary GLB.');
    if (!frame.isCurrent()) throw new Error('The cloth frame changed during export.');
    return {
      blob: new Blob([bytes], { type: 'model/gltf-binary' }),
      fileName: `lekalo-shirt-${size}-frame-${frame.frameNumber}.glb`,
    };
  } finally {
    for (const object of [...group.children]) {
      if (object instanceof Group) {
        releaseSurfaceButton(object);
        continue;
      }
      if (object instanceof LineSegments) {
        object.geometry.dispose();
        object.material.dispose();
        continue;
      }
      if (!(object instanceof Mesh)) continue;
      object.geometry.dispose();
      object.material.map?.dispose();
      object.material.dispose();
      for (const child of object.children) if (child instanceof LineSegments) {
        child.geometry.dispose();
        child.material.dispose();
      }
    }
  }
}
