import * as THREE from 'three';
import { viewport, type Profile } from './mannequin-profiles';
import { loadMakeHumanTorsoShapeDeltaBundleV1 } from 'lib/cloth/body/makehuman-torso-shape-delta-bundle-v1';
import { createMakeHumanUniformWaistHipModesV1 } from 'lib/cloth/body/makehuman-uniform-waist-hip-modes-v1';
import { resolveMeasurementOpenReferenceChestPointYV1 } from 'lib/cloth/body/measurement-open-reference-chest-point-station-v1';
import { loadMakeHumanOpenReferenceBasisV1 } from 'lib/cloth/body/measurement-open-reference-display-v1';
import { measureMeshPlaneSectionPerimetersV1 } from 'lib/cloth/body/mesh-plane-section-perimeter-v1';

// Public reference meshes only. Use the same section planes as Models, without loading a workspace.
export async function loadMannequin({ name, heightMm }: Profile) {
  const [basis, bundle] = await Promise.all([
    loadMakeHumanOpenReferenceBasisV1(name),
    loadMakeHumanTorsoShapeDeltaBundleV1(),
  ]);
  const { uniformPositionsM, modes } = createMakeHumanUniformWaistHipModesV1({
    basis,
    bundle,
    heightMm,
  });
  const height = heightMm / 1000;
  const levels = [
    { label: 'chest', y: resolveMeasurementOpenReferenceChestPointYV1(uniformPositionsM) },
    ...modes.map(({ measurementKey, stationOriginM }) => ({
      label: measurementKey === 'waistCircumferenceMm' ? 'waist' : 'hip',
      y: stationOriginM[1],
    })),
  ];
  const rings = levels.map(({ label, y }) => {
    const section = measureMeshPlaneSectionPerimetersV1({
      positionsM: uniformPositionsM,
      triangleIndices: basis.indices,
      planeOriginM: [0, y, 0],
      planeNormal: [0, 1, 0],
      selection: { kind: 'nearest-seed', seedM: [0, y, 0] },
    });
    if (!section.ok || !section.selectedLoop) throw new Error('Missing torso section');
    const { pointsM, perimeterM } = section.selectedLoop;
    return { label, cm: Math.round(perimeterM * 100), pointsM };
  });

  function mount(canvas: HTMLCanvasElement) {
    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    const scene = new THREE.Scene();
    // In board coordinates, the crown sits 20 units above the top edge.
    const camera = new THREE.OrthographicCamera(
      -viewport.centreX,
      viewport.width - viewport.centreX,
      viewport.centreY,
      viewport.centreY - viewport.height,
      1,
      1200,
    );
    camera.position.z = 600;
    const figure = new THREE.Group();
    figure.position.y = -height / 2;
    const pivot = new THREE.Group();
    pivot.scale.setScalar(400 / height);
    pivot.add(figure);
    scene.add(pivot);
    const blue = getComputedStyle(canvas).color;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(uniformPositionsM, 3));
    geometry.setIndex(new THREE.BufferAttribute(basis.indices, 1));
    geometry.computeVertexNormals();
    const surface = new THREE.MeshLambertMaterial({
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const grid = new THREE.MeshBasicMaterial({
      color: blue,
      wireframe: true,
      transparent: true,
      opacity: 0.095,
      depthWrite: false,
    });
    const body = new THREE.Mesh(geometry, surface);
    figure.add(body, new THREE.Mesh(geometry, grid));
    const ray = new THREE.Raycaster();
    function onBody(x: number, y: number) {
      body.updateWorldMatrix(true, false);
      ray.set(new THREE.Vector3(x, -y, camera.position.z), new THREE.Vector3(0, 0, -1));
      return ray.intersectObject(body, false).length > 0;
    }
    const key = new THREE.DirectionalLight('white', 2.4);
    key.position.set(-2, 3, 3);
    scene.add(key, new THREE.AmbientLight('rgb(165,153,255)', 1.8));

    const tape = new THREE.MeshBasicMaterial({ color: blue });
    const inactiveTape = new THREE.MeshBasicMaterial({
      color: blue,
      transparent: true,
      opacity: 0.6,
    });
    const bands = rings.map(({ pointsM }) => {
      const curve = new THREE.CatmullRomCurve3(
        pointsM.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
        true,
      );
      const geometry = new THREE.TubeGeometry(curve, 128, height * 0.0016, 6, true);
      const mesh = new THREE.Mesh(geometry, tape);
      figure.add(mesh);
      return mesh;
    });
    let pending = 0;
    function draw() {
      pending = 0;
      renderer.render(scene, camera);
    }
    function invalidate() {
      if (!pending) pending = requestAnimationFrame(draw);
    }
    const point = new THREE.Vector3();
    function highlight(index: number) {
      bands.forEach((mesh, i) => {
        mesh.visible = index >= 0;
        mesh.material = i === index ? tape : inactiveTape;
      });
      invalidate();
      const ring = rings[index];
      if (!ring) return;
      // The leader always leaves the rightmost point of the projected tape.
      figure.updateWorldMatrix(true, false);
      let x = -Infinity;
      let y = 0;
      for (const xyz of ring.pointsM) {
        point.set(...xyz).applyMatrix4(figure.matrixWorld);
        if (point.x > x) {
          x = point.x;
          y = point.y;
        }
      }
      return { label: ring.label, cm: ring.cm, x: x + viewport.centreX, y: 180 - y };
    }

    // Project the actual tape paths so picking still works from the back and after a roll.
    function pick(x: number, y: number) {
      figure.updateWorldMatrix(true, false);
      let nearest = -1;
      let distance = 28;
      rings.forEach((ring, index) => {
        for (const xyz of ring.pointsM) {
          point.set(...xyz).applyMatrix4(figure.matrixWorld);
          const d = Math.hypot(point.x - x, point.y + y);
          if (d < distance) {
            distance = d;
            nearest = index;
          }
        }
      });
      return nearest;
    }

    // Rotate about the model's centre in camera space, independent of the current pose.
    const delta = new THREE.Quaternion();
    const axis = new THREE.Vector3();
    function rotate(x: number, y: number, z: number) {
      axis.set(x, y, z);
      const radians = axis.length();
      if (!radians) return;
      pivot.quaternion.premultiply(delta.setFromAxisAngle(axis.normalize(), radians)).normalize();
      invalidate();
    }
    function reset() {
      pivot.rotation.set(0, THREE.MathUtils.degToRad(-25), 0);
      invalidate();
    }
    reset();
    const observer = new ResizeObserver(() => {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
      invalidate();
    });
    observer.observe(canvas);
    function dispose() {
      observer.disconnect();
      cancelAnimationFrame(pending);
      bands.forEach((mesh) => mesh.geometry.dispose());
      inactiveTape.dispose();
      geometry.dispose();
      surface.dispose();
      grid.dispose();
      tape.dispose();
      renderer.dispose();
    }
    return { rotate, reset, highlight, pick, onBody, dispose };
  }
  return { mount, initialIndex: Math.floor(Math.random() * rings.length) };
}
