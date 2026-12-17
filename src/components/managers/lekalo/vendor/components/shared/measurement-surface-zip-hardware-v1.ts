import { ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, Path, Shape } from 'three';
import { zipperHardwareParts } from 'components/managers/lekalo/vendor/lib/cloth/material/zipper-hardware-v1';
import type { MeasurementSurfaceClothButtonV1 } from './measurement-watertight-surface-v1-stage';

type Triple = readonly [number, number, number];
type Track = NonNullable<MeasurementSurfaceClothButtonV1['slidePath']>;
type SliderPose = Readonly<{
  positionM: Triple;
  normal: Triple;
  tangent?: Triple;
}>;

function between(a: Triple, b: Triple, t: number): Triple {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function pickClothSliderTarget(
  stations: readonly Readonly<{ x: number; y: number; fraction: number; span?: number }>[],
  x: number,
  y: number,
) {
  let nearest: { fraction: number; span?: number } | undefined;
  let smallestDistance = Infinity;
  for (const [index, start] of stations.entries()) {
    const next = stations[index + 1];
    // Runs can share an arclength at a junction while their endpoints lie on different plies.
    const end = next && next.span === start.span && next.fraction > start.fraction ? next : start;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared > 0
      ? Math.max(0, Math.min(1, ((x - start.x) * dx + (y - start.y) * dy) / lengthSquared))
      : 0;
    const distance = (x - start.x - t * dx) ** 2 + (y - start.y - t * dy) ** 2;
    if (distance >= smallestDistance) continue;
    smallestDistance = distance;
    nearest = { fraction: start.fraction + t * (end.fraction - start.fraction), span: start.span };
  }
  return nearest;
}

export function sampleClothSlider(
  button: MeasurementSurfaceClothButtonV1,
  fraction: number,
  span?: number,
): SliderPose {
  const path = button.slidePath;
  if (!path?.length || !Number.isFinite(fraction)) return button;
  let pair: readonly [Track[number], Track[number]] | undefined;
  let nearest: Track[number] | undefined;
  let distance = Infinity;
  for (const [index, a] of path.entries()) {
    if (span !== undefined && a.span !== span) continue;
    const b = path[index + 1];
    const delta = Math.abs(fraction - a.fraction);
    if (delta < distance) {
      nearest = a;
      distance = delta;
    }
    if (!b || b.span !== a.span || b.fraction <= a.fraction) continue;
    if (fraction >= a.fraction && fraction <= b.fraction) {
      pair = [a, b];
      break;
    }
  }
  if (!pair) {
    if (!nearest) return button;
    const index = path.indexOf(nearest);
    const before = path[index - 1], after = path[index + 1];
    if (after && after.span === nearest.span && after.fraction > nearest.fraction) pair = [nearest, after];
    else if (before && before.span === nearest.span && before.fraction < nearest.fraction) pair = [before, nearest];
    else return { positionM: nearest.positionM, normal: nearest.normal ?? button.normal };
  }
  const [a, b] = pair;
  const progress = Math.max(0, Math.min(1, (fraction - a.fraction) / (b.fraction - a.fraction)));
  const normal = between(a.normal ?? button.normal, b.normal ?? button.normal, progress);
  const reverse = button.zipperHardware?.kind === 'slider' && button.zipperHardware.reversed;
  const from = reverse ? b.positionM : a.positionM;
  const to = reverse ? a.positionM : b.positionM;
  const tangent = [to[0] - from[0], to[1] - from[1], to[2] - from[2]] as const;
  return { positionM: between(a.positionM, b.positionM, progress), normal, tangent };
}

export function createSurfaceZipHardware(button: MeasurementSurfaceClothButtonV1) {
  const { zipperHardware, radiusM } = button;
  if (!zipperHardware) return;
  const asset = new Group();
  asset.name = 'Zipper ' + (zipperHardware.kind === 'slider' ? 'slider' : 'stop');
  asset.userData = { zipperHandleId: button.id, ...zipperHardware };
  const metal = new MeshStandardMaterial({
    color: button.color ?? 0xb3a493,
    roughness: 0.39,
    metalness: 0.42,
  });
  metal.name = 'Zipper hardware';
  let textile: MeshStandardMaterial | undefined;
  for (const part of zipperHardwareParts(zipperHardware)) {
    const outline = new Shape();
    const [head, ...rest] = part.outline;
    outline.moveTo(head![0] * radiusM, head![1] * radiusM);
    for (const [x, y] of rest) outline.lineTo(x * radiusM, y * radiusM);
    outline.closePath();
    if (part.hole?.length) {
      const hole = new Path();
      const [head, ...rest] = part.hole;
      hole.moveTo(head![0] * radiusM, head![1] * radiusM);
      for (const [x, y] of rest) hole.lineTo(x * radiusM, y * radiusM);
      hole.closePath();
      outline.holes.push(hole);
    }
    const geometry = new ExtrudeGeometry(outline, {
      depth: part.thickness * radiusM,
      steps: 1,
      bevelEnabled: !part.hole,
      bevelSegments: 1,
      bevelThickness: radiusM * 0.027,
      bevelSize: radiusM * 0.032,
    });
    geometry.rotateX(-Math.PI / 2);
    if (part.textile && !textile) {
      textile = new MeshStandardMaterial({ color: metal.color, roughness: 0.92 });
      textile.name = 'Zipper woven puller';
    }
    const mesh = new Mesh(geometry, part.textile ? textile! : metal);
    mesh.name = part.name;
    mesh.position.y = part.lift * radiusM;
    asset.add(mesh);
  }
  return asset;
}
