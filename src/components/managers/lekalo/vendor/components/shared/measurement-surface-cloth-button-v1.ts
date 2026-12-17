import {
  BufferAttribute,
  CanvasTexture,
  CubicBezierCurve3,
  CurvePath,
  CylinderGeometry,
  ExtrudeGeometry,
  FrontSide,
  Group,
  InstancedMesh,
  LineCurve3,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Path,
  QuadraticBezierCurve3,
  Quaternion,
  Shape,
  SRGBColorSpace,
  TubeGeometry,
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
import { cottonCoverV1, cottonWeaveChartV1 } from './measurement-surface-cotton-v1';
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
const oval = { width: 1.45, depth: 0.52 } as const;

export function surfaceButtonOval(style: string | undefined) {
  return style === 'toggle' || style === 'frog' ? oval : undefined;
}

// The front stitches pass through the holes and meet at the attachment
// on the fabric. One draw for the bundle, including the changing gap.
type ButtonThrough = MeasurementSurfaceClothButtonV1['through'];
const tieThreads = new WeakMap<Group, (rise: number, through: ButtonThrough) => void>();

function attachThreads(
  group: Group,
  holes: readonly Vector3[],
  radius: number,
  material: MeshStandardMaterial,
  height: number,
) {
  const bundle = new InstancedMesh(
    new CylinderGeometry(radius, radius, 1, holes.length ? 7 : 10),
    material,
    Math.max(1, holes.length * 2) + 1,
  );
  bundle.name = holes.length ? 'Button threads' : 'Button attachment';
  const origin = new Vector3(),
    sewn = new Vector3(),
    inverse = new Quaternion();
  const pose = new Matrix4(),
    direction = new Vector3(),
    middle = new Vector3();
  const rotation = new Quaternion(),
    size = new Vector3(1, 1, 1),
    knot = new Vector3();
  function connect(index: number, a: Vector3, b: Vector3) {
    direction.subVectors(b, a);
    size.y = direction.length();
    rotation.setFromUnitVectors(up, direction.normalize());
    middle.copy(a).lerp(b, 0.5);
    bundle.setMatrixAt(index, pose.compose(middle, rotation, size));
  }
  holes.forEach((point, i) => connect(2 * i + 1, point, point.clone().setY(height)));
  group.add(bundle);
  tieThreads.set(group, (rise, through) => {
    knot.y = -rise;
    holes.forEach((point, i) => connect(2 * i, knot, point));
    bundle.count = holes.length * 2;
    if (!holes.length && rise > 0) connect(bundle.count++, knot, origin);
    // When fastened, the stitch passes through the eye to the other panel.
    // The two anchors coincide if the outer panel is hidden.
    if (through) {
      sewn
        .fromArray(through.sewnPositionM)
        .sub(group.position)
        .applyQuaternion(inverse.copy(group.quaternion).invert());
      if (knot.distanceToSquared(sewn) > 1e-16) connect(bundle.count++, knot, sewn);
    }
    bundle.visible = bundle.count > 0;
    bundle.instanceMatrix.needsUpdate = true;
    bundle.computeBoundingSphere();
  });
}

export function positionSurfaceButton(group: Group, button: MeasurementSurfaceClothButtonV1) {
  const normal = new Vector3(...button.normal).normalize();
  const rise = button.standOffM ?? (button.zipperHardware ? 0.00115 : 0.00055);
  group.position.set(...button.positionM).addScaledVector(normal, rise);
  const tangent = button.tangent && new Vector3(...button.tangent);
  if (tangent) tangent.addScaledVector(normal, -tangent.dot(normal)).normalize();
  if (tangent && tangent.lengthSq() > 0) {
    const depth = new Vector3().crossVectors(tangent, normal);
    group.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(tangent, normal, depth));
  } else {
    group.quaternion.setFromUnitVectors(up, normal);
  }
  tieThreads.get(group)?.(rise, button.through);
}

// The extruder duplicates corners for every flat face. Give the rim and
// each bore the normal of a rounded cylinder, including both bevels.
function smoothButtonRim(
  geometry: ExtrudeGeometry,
  holes: readonly (readonly [number, number])[],
  radius: number,
  height: number,
  rounding: number,
) {
  const p = geometry.getAttribute('position');
  const normals = geometry.getAttribute('normal');
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    const axial =
      z < rounding ? (z - rounding) / rounding : Math.max(0, (z - height + rounding) / rounding);
    if (Math.abs(axial) >= 1 - 1e-6) {
      normals.setXYZ(i, 0, 0, Math.sign(axial));
      continue;
    }
    const x = p.getX(i),
      y = p.getY(i);
    let dx = x,
      dy = y;
    for (const [u, v] of holes) {
      const hx = radius * u - x,
        hy = radius * v - y;
      if (Math.hypot(hx, hy) < buttonHoleRadius * radius + rounding) {
        dx = hx;
        dy = hy;
        break;
      }
    }
    const radial = Math.sqrt(1 - axial * axial) / Math.hypot(dx, dy);
    normals.setXYZ(i, dx * radial, dy * radial, axial);
  }
}

// Round the thread into the bore, then lay it against the face. Only the
// upper diagonal of a cross needs to clear the thickness of another stitch.
function buttonStitch(
  start: Vector3,
  end: Vector3,
  bend: number,
  radius: number,
  crossing: boolean,
) {
  const path = new CurvePath<Vector3>();
  const along = end.clone().sub(start).normalize();
  const a = start.clone().addScaledVector(along, bend);
  const b = end.clone().addScaledVector(along, -bend);
  path.add(new QuadraticBezierCurve3(start.clone().addScaledVector(up, -bend), start, a));
  if (crossing) {
    const mid = a
      .clone()
      .lerp(b, 0.5)
      .addScaledVector(up, 2 * radius);
    const run = a.distanceTo(b) / 6;
    path.add(
      new CubicBezierCurve3(
        a,
        a.clone().addScaledVector(along, run),
        mid.clone().addScaledVector(along, -run),
        mid,
      ),
    );
    path.add(
      new CubicBezierCurve3(
        mid,
        mid.clone().addScaledVector(along, run),
        b.clone().addScaledVector(along, -run),
        b,
      ),
    );
  } else {
    path.add(new LineCurve3(a, b));
  }
  path.add(new QuadraticBezierCurve3(b, end, end.clone().addScaledVector(up, -bend)));
  return new TubeGeometry(path, 24, radius, 10);
}

type ButtonCover = Readonly<{
  source: MeshStandardMaterial;
  finish: MeshStandardMaterial['onBeforeCompile'];
}>;

function wrapButtonWeave(geometry: ExtrudeGeometry, height: number) {
  const point = geometry.getAttribute('position');
  const chart = new Float32Array(point.count * 2);
  const weave = cottonWeaveChartV1();
  for (let i = 0; i < point.count; i++) {
    // The top keeps the material repeat in metres. Continue the chart
    // outwards as the cloth turns down the rim, so it cannot smear into bands.
    const x = point.getX(i),
      y = point.getY(i);
    const depth = Math.max(0, height - point.getZ(i));
    const scale = 1 + depth / Math.max(1e-8, Math.hypot(x, y));
    weave(chart, i, x * scale, y * scale);
  }
  geometry.setAttribute('uv1', new BufferAttribute(chart, 2));
}

export function createSurfaceButton(button: MeasurementSurfaceClothButtonV1, cover?: ButtonCover) {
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
  const source = material === 'cloth' ? cover?.source : undefined;
  const weave = source instanceof MeshPhysicalMaterial ? cottonCoverV1(source, color) : undefined;
  const texture = source ? null : createSurfaceTexture(material, color);
  const surface =
    weave ??
    new MeshStandardMaterial({
      color: texture ? 0xffffff : color,
      map: texture,
      roughness: source?.roughness ?? preset.roughness,
      metalness: preset.metalness,
    });
  if (source && cover) surface.onBeforeCompile = cover.finish;
  surface.name = preset.label;
  // The head is thin enough for the shadow bias to swallow the back face.
  // Cast from its illuminated surface so the cloth sees the actual rim.
  surface.shadowSide = FrontSide;

  const outline = new Shape();
  const extended = surfaceButtonOval(style);
  const capDepth = Math.max(0.0007, Math.min(0.0045, radiusM * (style === 'shank' ? 0.53 : 0.29)));
  const baseHeight = style === 'shank' || style === 'covered' ? 0.0008 : 0;
  const holes = buttonHoles(style);
  const rounding = Math.min(radiusM * 0.05, capDepth * 0.18);
  const segments = 48;
  // ExtrudeGeometry triangulates the input before adding the bevel. Start
  // with the wider mouths on the flat face or a triangle can span the lip.
  const circle = (path: Path, x: number, y: number, radius: number) => {
    path.moveTo(x + radius, y);
    for (let i = 1; i < segments; i++) {
      const angle = (i * 2 * Math.PI) / segments;
      path.lineTo(x + radius * Math.cos(angle), y + radius * Math.sin(angle));
    }
  };
  circle(outline, 0, 0, radiusM - rounding);
  for (const [x, y] of holes) {
    const opening = new Path();
    circle(opening, x * radiusM, y * radiusM, buttonHoleRadius * radiusM + rounding);
    outline.holes.push(opening);
  }
  const capGeometry = new ExtrudeGeometry(outline, {
    depth: capDepth - 2 * rounding,
    curveSegments: 12,
    bevelEnabled: true,
    bevelSegments: 2,
    // Bevels offset polygon edges. Match the radial change at each corner.
    bevelSize: rounding * Math.cos(Math.PI / segments),
    bevelThickness: rounding,
    steps: 1,
  });
  capGeometry.translate(0, 0, rounding);
  smoothButtonRim(capGeometry, holes, radiusM, capDepth, rounding);
  if (extended) capGeometry.scale(extended.width, extended.depth, 1);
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
  if (weave) wrapButtonWeave(capGeometry, capDepth);
  capGeometry.rotateX(-Math.PI / 2);
  const cap = new Mesh(capGeometry, surface);
  cap.name = 'Button head';
  cap.receiveShadow = !!source;
  cap.position.y = baseHeight;
  const group = new Group();
  group.name = 'Button';
  const sewing = resolveButtonSewing(style, look.sewing);
  group.userData = {
    buttonId: button.id,
    style,
    material: preset.label,
    ...(sewing ? { sewing } : {}),
  };
  group.add(cap);
  if (button.standOffM !== undefined && !holes.length) {
    attachThreads(
      group,
      [],
      radiusM * 0.14,
      new MeshStandardMaterial({ color: buttonThreadColor(color), roughness: 0.93 }),
      0,
    );
  }
  const routes = buttonSewingRoutes(style, look.sewing);
  if (routes.length) {
    const thread = new MeshStandardMaterial({
      color: buttonThreadColor(color),
      roughness: 0.93,
    });
    thread.name = style === 'two-hole' ? 'Straight button thread' : sewing + ' button thread';
    const threadRadius = Math.min(0.00037, radiusM * 0.054);
    const lift = baseHeight + capDepth + threadRadius;
    const bend = Math.min(buttonHoleRadius * radiusM, capDepth / 2);
    if (button.standOffM !== undefined)
      attachThreads(
        group,
        holes.map(([x, y]) => new Vector3(x * radiusM, 0, -y * radiusM)),
        threadRadius,
        thread,
        lift - bend,
      );
    routes.forEach(([a, b], index) => {
      const start = new Vector3(a[0] * radiusM, lift, -a[1] * radiusM);
      const end = new Vector3(b[0] * radiusM, lift, -b[1] * radiusM);
      const crossing = sewing === 'Cross' && index === 1;
      const bridge = new Mesh(buttonStitch(start, end, bend, threadRadius, crossing), thread);
      bridge.name = 'Button stitch ' + (index + 1);
      group.add(bridge);
    });
  }
  if (baseHeight) {
    const stem = new Mesh(
      new CylinderGeometry(radiusM * 0.19, radiusM * 0.15, baseHeight, 12),
      weave ? new MeshStandardMaterial({ color, roughness: surface.roughness }) : surface,
    );
    stem.name = 'Button shank';
    stem.position.y = baseHeight / 2;
    group.add(stem);
  }
  positionSurfaceButton(group, button);
  return group;
}

export function releaseSurfaceButton(group: Group) {
  tieThreads.delete(group);
  group.removeFromParent();
  const materials = new Set<MeshStandardMaterial>();
  for (const child of group.children) {
    if (!(child instanceof Mesh)) continue;
    if (child instanceof InstancedMesh) child.dispose();
    child.geometry.dispose();
    materials.add(child.material);
  }
  for (const material of materials) {
    material.map?.dispose();
    material.dispose();
  }
}
