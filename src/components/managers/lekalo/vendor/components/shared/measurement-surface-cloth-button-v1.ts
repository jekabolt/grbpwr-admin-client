import {
  CanvasTexture,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Path,
  Shape,
  SRGBColorSpace,
  Vector3,
} from 'three';
import {
  buttonHoleRadius,
  buttonHoles,
  buttonMaterialCatalog,
  buttonSewingRoutes,
  resolveButtonSewing,
  buttonThreadColor,
  type ButtonMaterial,
} from 'components/managers/lekalo/vendor/lib/cloth/material/button-look-v1';
import { createSurfaceZipHardware } from './measurement-surface-zip-hardware-v1';
import type { MeasurementSurfaceClothButtonV1 } from './measurement-watertight-surface-v1-stage';

function createSurfaceTexture(material: ButtonMaterial, color: number) {
  if (
    typeof document === 'undefined' ||
    material === 'matt-resin' ||
    material === 'glossy-resin' ||
    material === 'polished-metal'
  )
    return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const texturePixels = context.createImageData(canvas.width, canvas.height);
  const channels = [color >> 16, (color >> 8) & 255, color & 255];
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const px = x / canvas.width,
        py = y / canvas.height;
      const wave = Math.sin(px * 74 + 1.8 * Math.sin(py * 9));
      const noise = Math.sin(17.91 * x + 113.31 * y) * Math.sin(91.23 * x - 5.79 * y);
      let value = 1;
      let pearl = 0;
      switch (material) {
        case 'brushed-metal':
          value = 1 + 0.11 * Math.sin(y * 2.45) + 0.05 * noise;
          break;
        case 'antique-brass':
          value = 0.9 + 0.08 * Math.cos(px * 18 + py * 31) + 0.1 * noise;
          break;
        case 'horn':
          value = 1 + 0.27 * Math.sin(px * 16 + py * 8 + Math.sin(py * 12)) + 0.07 * noise;
          break;
        case 'shell':
          pearl = 0.085 * Math.sin((px + py) * 13 + 1.8 * Math.sin(px * 8));
          value = 0.99 + 0.08 * Math.sin(py * 35 + px * 8) + 0.04 * noise;
          break;
        case 'corozo':
          value = 0.99 + 0.11 * Math.cos(px * 54 + py * 39 + Math.sin(py * 6)) + 0.08 * noise;
          break;
        case 'wood':
          value = 0.97 + 0.19 * wave + 0.065 * Math.cos(px * 149 + py * 8);
          break;
        case 'cloth':
          value =
            0.94 + 0.095 * Math.cos((x * Math.PI) / 2) * Math.cos((y * Math.PI) / 2 + x * 0.08);
          break;
      }
      const offset = (y * canvas.width + x) * 4;
      for (let channel = 0; channel < 3; channel++)
        texturePixels.data[offset + channel] =
          channels[channel]! * value * (1 + pearl * (channel - 1));
      texturePixels.data[offset + 3] = 255;
    }
  }
  context.putImageData(texturePixels, 0, 0);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

const up = new Vector3(0, 1, 0);

export function positionSurfaceButton(group: Group, button: MeasurementSurfaceClothButtonV1) {
  const normal = new Vector3(...button.normal).normalize();
  group.position
    .set(...button.positionM)
    .addScaledVector(normal, button.zipperHardware ? 0.00115 : 0.00055);
  const tangent = button.tangent && new Vector3(...button.tangent);
  if (tangent) {
    tangent.addScaledVector(normal, -tangent.dot(normal)).normalize();
    if (tangent.lengthSq() > 0) {
      const depth = new Vector3().crossVectors(tangent, normal);
      group.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(tangent, normal, depth));
      return;
    }
  }
  group.quaternion.setFromUnitVectors(up, normal);
}

export function createSurfaceButton(button: MeasurementSurfaceClothButtonV1) {
  const { radiusM, style, look } = button;
  if (
    radiusM <= 0 ||
    ![...button.positionM, ...button.normal, radiusM].every(Number.isFinite) ||
    Math.hypot(...button.normal) < 1e-8
  )
    return undefined;
  if (button.zipperHardware) {
    const hardware = createSurfaceZipHardware(button);
    if (hardware) positionSurfaceButton(hardware, button);
    return hardware;
  }
  if (!look) return undefined;
  const material = look.material ?? 'glossy-resin';
  const preset = buttonMaterialCatalog[material];
  const color = button.color ?? Number.parseInt(preset.color.slice(1), 16);
  const texture = createSurfaceTexture(material, color);
  const surface = new MeshStandardMaterial({
    color: texture ? 0xffffff : color,
    map: texture,
    roughness: preset.roughness,
    metalness: preset.metalness,
  });
  surface.name = preset.label;

  const outline = new Shape();
  const extended = style === 'toggle' || style === 'frog';
  const capDepth = Math.max(0.0007, Math.min(0.0045, radiusM * (style === 'shank' ? 0.53 : 0.29)));
  const baseHeight = style === 'shank' || style === 'covered' ? 0.0008 : 0;
  outline.absellipse(
    0,
    0,
    radiusM * (extended ? 1.45 : 1),
    radiusM * (extended ? 0.52 : 1),
    0,
    2 * Math.PI,
    false,
    0,
  );
  const holes = buttonHoles(style);
  for (const [x, y] of holes) {
    const opening = new Path();
    opening.absarc(x * radiusM, y * radiusM, buttonHoleRadius * radiusM, 0, 2 * Math.PI, true);
    outline.holes.push(opening);
  }
  const capGeometry = new ExtrudeGeometry(outline, {
    depth: capDepth,
    curveSegments: 12,
    bevelEnabled: !holes.length,
    bevelSegments: 2,
    bevelSize: radiusM * 0.035,
    bevelThickness: capDepth * 0.14,
    steps: 1,
  });
  // ExtrudeGeometry uses object distances as cap UVs. Map the texture to the whole button face.
  const positions = capGeometry.getAttribute('position');
  const uv = capGeometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(
      i,
      positions.getX(i) / (radiusM * (extended ? 3 : 2.1)) + 0.5,
      positions.getY(i) / (radiusM * (extended ? 1.1 : 2.1)) + 0.5,
    );
  }
  capGeometry.rotateX(-Math.PI / 2);
  const cap = new Mesh(capGeometry, surface);
  cap.name = 'Button head';
  cap.position.y = baseHeight;
  const group = new Group();
  group.name = 'Button';
  group.userData = {
    buttonId: button.id,
    style,
    material: preset.label,
    ...(resolveButtonSewing(style, look.sewing)
      ? { sewing: resolveButtonSewing(style, look.sewing) }
      : {}),
  };
  group.add(cap);
  const routes = buttonSewingRoutes(style, look.sewing);
  if (routes.length) {
    const thread = new MeshStandardMaterial({
      color: buttonThreadColor(color),
      roughness: 0.93,
    });
    thread.name =
      style === 'two-hole'
        ? 'Straight button thread'
        : resolveButtonSewing(style, look.sewing) + ' button thread';
    const threadRadius = Math.min(0.00037, radiusM * 0.054);
    routes.forEach(([a, b], index) => {
      const lift = baseHeight + capDepth + (index + 1) * threadRadius * 0.41;
      const start = new Vector3(a[0] * radiusM, lift, -a[1] * radiusM);
      const end = new Vector3(b[0] * radiusM, lift, -b[1] * radiusM);
      const direction = end.clone().sub(start);
      const bridge = new Mesh(
        new CylinderGeometry(threadRadius, threadRadius, direction.length(), 7),
        thread,
      );
      bridge.name = 'Button stitch ' + (index + 1);
      bridge.position.copy(start).lerp(end, 0.5);
      bridge.quaternion.setFromUnitVectors(up, direction.normalize());
      group.add(bridge);
    });
  }
  if (baseHeight) {
    const stem = new Mesh(
      new CylinderGeometry(radiusM * 0.19, radiusM * 0.15, baseHeight, 12),
      surface,
    );
    stem.name = 'Button shank';
    stem.position.y = baseHeight / 2;
    group.add(stem);
  }
  positionSurfaceButton(group, button);
  return group;
}

export function releaseSurfaceButton(group: Group) {
  group.removeFromParent();
  const materials = new Set<MeshStandardMaterial>();
  for (const child of group.children) {
    if (!(child instanceof Mesh)) continue;
    child.geometry.dispose();
    materials.add(child.material);
  }
  for (const material of materials) {
    material.map?.dispose();
    material.dispose();
  }
}
