import * as T from 'three';

// Project the patch onto the assembled left front so the top edge follows
// the chest and the side seams stay attached when the form turns.
function chestPocket(front: T.Mesh) {
  const shape = new T.PlaneGeometry(1, 1, 24, 28);
  const position = shape.getAttribute('position');
  const ray = new T.Raycaster();
  const down = new T.Vector3(0, 0, -1);
  function point(u: number, v: number) {
    const x = 0.044 + 0.139 * u;
    const corner = Math.max(0, Math.abs(u - 0.5) - 0.4) * Math.max(0, (v - 0.91) / 0.09);
    const y = 1.275 - 0.161 * v + 0.139 * corner - 0.006 * u;
    ray.set(new T.Vector3(x, y, 0.4), down);
    const z = ray.intersectObject(front, false)[0]?.point.z ?? 0;
    const lift = 0.003 + 0.011 * Math.sin(Math.PI * u) * (1 - v);
    return new T.Vector3(x, y, z + lift);
  }
  for (let i = 0; i < position.count; i++) {
    const p = point(position.getX(i) + 0.5, 0.5 - position.getY(i));
    position.setXYZ(i, p.x, p.y, p.z);
  }
  shape.computeVertexNormals();
  const pocket = new T.Mesh(
    shape,
    new T.MeshStandardMaterial({ color: '#25262b', side: T.DoubleSide }),
  );
  pocket.castShadow = pocket.receiveShadow = true;
  function seam(points: [number, number][], thickness: number, color: string) {
    const path = points.map(([u, v]) => {
      const p = point(u, v);
      p.z += 0.001;
      return p;
    });
    pocket.add(
      new T.Mesh(
        new T.TubeGeometry(new T.CatmullRomCurve3(path), path.length * 2, thickness, 5),
        new T.MeshStandardMaterial({ color }),
      ),
    );
  }
  const along = Array.from({ length: 25 }, (_, i) => i / 24);
  seam(
    along.map((u) => [u, 0]),
    0.002,
    '#101116',
  );
  seam(
    along.map((u) => [u, 0.12]),
    0.001,
    '#66676c',
  );
  seam(
    [
      ...along.map((v): [number, number] => [0.02, v * 0.91]),
      ...along.map((u): [number, number] => [0.1 + 0.8 * u, 0.98]),
      ...along.map((v): [number, number] => [0.98, 0.91 * (1 - v)]),
    ],
    0.001,
    '#606064',
  );
  return pocket;
}

export function prepareTailoring(scene: T.Group) {
  const sleeves: ((amount: number) => void)[] = [];
  const dyes: ((amount: number) => void)[] = [];
  const black = new T.Color('#1b1a19');
  scene.traverse((part) => {
    if (!(part instanceof T.Mesh)) return;
    const geometry: T.BufferGeometry = part.geometry;
    const grain = geometry.getAttribute('uv1');
    const hem = part.name.startsWith('hem');
    if (grain || hem) {
      const color: T.Color = part.material.color;
      const blue = color.clone();
      dyes.push((amount) => color.lerpColors(blue, black, amount));
    }
    if (!part.name.startsWith('SL_') && !part.name.startsWith('hemSL_')) return;
    // Extend by 12 cm along the arm below the cap. The separate hem
    // topstitch moves the full distance, without stretching its width.
    const delta = new T.Vector3(part.name.endsWith('_L') ? 0.758 : -0.758, -0.65, -0.1)
      .normalize()
      .multiplyScalar(0.12);
    const pos = geometry.getAttribute('position');
    const original = pos.clone();
    const weights = Array.from({ length: pos.count }, (_, i) =>
      hem ? 1 : T.MathUtils.clamp((grain.getY(i) * 164 - 130) / 196, 0, 1),
    );
    sleeves.push((amount) => {
      for (let i = 0; i < pos.count; i++) {
        const t = weights[i] * amount;
        pos.setXYZ(
          i,
          original.getX(i) + delta.x * t,
          original.getY(i) + delta.y * t,
          original.getZ(i) + delta.z * t,
        );
      }
      pos.needsUpdate = true;
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
    });
  });
  const front = scene.getObjectByName('FP_L');
  if (!(front instanceof T.Mesh)) throw new Error('Missing shirt front');
  const pocket = chestPocket(front);
  pocket.visible = false;
  scene.add(pocket);
  let length = 0;
  return (extension: number, dye: number) => {
    if (length !== extension) {
      sleeves.forEach((update) => update(extension));
      length = extension;
    }
    dyes.forEach((update) => update(dye));
    pocket.visible = dye >= 0.8;
  };
}
