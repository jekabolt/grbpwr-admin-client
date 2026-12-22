import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import model from './drape.glb?url';
import cut from './front.json';
import type { ShirtSpec } from './first-pack';
import type { Print } from './design';
import { prepareTailoring } from './tailor-mesh';

import {
  cottonWeaveRepeatMmV1,
  createMeasurementSurfaceCottonMapsV1,
  createMeasurementSurfaceCottonMaterialV1,
} from 'components/managers/lekalo/vendor/components/shared/measurement-surface-cotton-v1';

// Use the editor's cotton charts. The first UV set carries print placement. The
// second is the grain of each cut, exported in units of 164 mm.
function shirtCotton(color: string) {
  const maps = createMeasurementSurfaceCottonMapsV1();
  const repeat = 164 / cottonWeaveRepeatMmV1;
  for (const texture of Object.values(maps)) texture.repeat.multiplyScalar(repeat);
  const dye = new T.Color(color).getHex();
  function material() {
    const fabric = createMeasurementSurfaceCottonMaterialV1(dye, maps);
    fabric.side = T.DoubleSide;
    fabric.vertexColors = true;
    // At thumbnail scale, filter the fine yarns and retain the longer variations
    // in the dye. Both samples follow the cloth through rotation and zoom.
    fabric.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        vec2 yarn = vNormalMapUv;
        float pixelSpan = max(length(dFdx(yarn)), length(dFdy(yarn)));
        float distant = smoothstep(0.20, 0.90, pixelSpan);
        float fibre = texture2D(aoMap, vAoMapUv).g - 0.5;
        float threads = texture2D(aoMap, yarn / 160.0).b - 0.5;
        float slub = texture2D(aoMap, yarn / vec2(116.0, 440.0)).b - 0.5;
        diffuseColor.rgb *= 1.0 + mix(0.48 * fibre, 0.34 * threads, distant) + 0.13 * slub;
      `,
      );
    };
    return fabric;
  }
  return { material, dispose: () => Object.values(maps).forEach((texture) => texture.dispose()) };
}

// The fitted shirt keeps the flat coordinates of both front panels as UVs.
// Units in the scene are metres. Placement and tech-pack measurements are in mm.
export async function prepareDrape() {
  const { scene } = await new GLTFLoader().loadAsync(model);
  const disposeModel = () =>
    scene.traverse((o) => {
      if (o instanceof T.Mesh) {
        o.geometry.dispose();
        o.material.dispose();
      }
    });
  function mount(canvas: HTMLCanvasElement, mode: 'placement' | 'tailor') {
    const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true });
    const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
    camera.position.z = 2;
    const key = new T.DirectionalLight('#fffaf5', 2.15);
    key.position.set(-1.65, 3.65, 3.3);
    key.target.position.y = 1.2;
    key.castShadow = true;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, {
      left: -0.83,
      right: 0.83,
      top: 0.83,
      bottom: -0.83,
      near: 2,
      far: 6,
    });
    key.shadow.normalBias = 0.0018;
    key.shadow.bias = -0.00034;
    key.shadow.camera.updateProjectionMatrix();
    const rim = new T.DirectionalLight('#eef2ff', 1.45);
    rim.position.set(2, 2, -2);
    const world = new T.Scene();
    world.add(scene, key.target, key, rim, new T.HemisphereLight('#fcfcff', '#d2d7e4', 1.82));
    const panels: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>[] = [];
    const paper = document.createElement('canvas');
    paper.width = Math.ceil(2 * cut.width);
    paper.height = Math.ceil(2 * cut.height);
    const ctx = paper.getContext('2d')!;
    const map = new T.CanvasTexture(paper);
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    map.flipY = false;
    const styles = getComputedStyle(canvas);
    const color = (key: string) => styles.getPropertyValue(key).trim();
    const cotton = color('--shirt-cotton');
    const buttons = ['--sh-pearl', '--sh-horn', '--sh-metal'].map(color);
    const collars = [cotton, color('--sh-pearl'), color('--sh-twill')];
    const weave = shirtCotton(cotton);
    scene.traverse((o) => {
      if (!(o instanceof T.Mesh)) return;
      const fabric = o.geometry.hasAttribute('uv1');
      o.castShadow = fabric || o.name === 'form';
      o.receiveShadow = fabric || o.name === 'form';
      if (fabric) {
        o.material.dispose();
        o.material = weave.material();
      } else {
        o.material.color.set(
          o.name === 'form'
            ? '#ededeb'
            : o.name.startsWith('hem')
              ? '#304775'
              : o.name.startsWith('eye')
                ? '#403b37'
                : '#e0dbca',
        );
      }
      if (o.name === 'FP_R' || o.name === 'FP_L') panels.push(o);
    });
    const tailor = mode === 'tailor' ? prepareTailoring(scene) : null;
    let frame = 0;
    function draw() {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          renderer.render(world, camera);
        });
    }
    let detail = true;
    function frameShirt() {
      const { clientWidth: w, clientHeight: h } = canvas;
      if (!w || !h) return;
      // Keep the 1.72 m crown in frame. The transparent top of the canvas
      // extends above the dotted board so the head rotates in the margin.
      const width = tailor ? Math.max(1.43, (1.06 * w) / h) : detail ? 0.73 : 1.32;
      camera.left = (tailor ? -0.5 : -0.63) * width;
      camera.right = camera.left + width;
      camera.top = tailor ? 1.765 : 1.745;
      camera.bottom = camera.top - (h / w) * width;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      draw();
    }
    const observer = new ResizeObserver(() => {
      const w = canvas.clientWidth,
        h = canvas.clientHeight;
      if (!w || !h) return;
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
      renderer.setSize(w, h, false);
      frameShirt();
    });
    observer.observe(canvas);
    const ray = new T.Raycaster();
    function pick(x: number, y: number) {
      const rect = canvas.getBoundingClientRect();
      ray.setFromCamera(
        new T.Vector2(
          ((x - rect.left) / rect.width) * 2 - 1,
          1 - ((y - rect.top) / rect.height) * 2,
        ),
        camera,
      );
      const hit = ray.intersectObject(scene, true)[0];
      if (!hit?.uv || !panels.some((panel) => panel === hit.object)) return null;
      return {
        left: hit.object.name === 'FP_L',
        x: hit.uv.x * cut.width,
        y: hit.uv.y * cut.height,
      };
    }
    function paint(p: Print, image: HTMLImageElement) {
      const { x, y, width, left } = p;
      ctx.setTransform(paper.width / cut.width, 0, 0, paper.height / cut.height, 0, 0);
      ctx.fillStyle = cotton;
      ctx.fillRect(0, 0, cut.width, cut.height);
      const ratio = width / Math.max(image.naturalWidth, image.naturalHeight);
      const w = image.naturalWidth * ratio,
        h = image.naturalHeight * ratio;
      ctx.drawImage(image, x - w / 2, y - h / 2, w, h);
      map.needsUpdate = true;
      for (const panel of panels) {
        const selected = (panel.name === 'FP_L') === left;
        if (!!panel.material.map !== selected) {
          panel.material.map = selected ? map : null;
          panel.material.color.set(selected ? '#ffffff' : cotton);
          panel.material.needsUpdate = true;
        }
      }
      draw();
    }
    function setTrims({ buttons: finish, collar, diameter, stitch }: ShirtSpec) {
      scene.traverse((o) => {
        if (!(o instanceof T.Mesh)) return;
        if (o.name.startsWith('CLR_')) o.material.color.set(collars[collar]);
        if (o.name.startsWith('hemSL_'))
          o.material.color.set(stitch === 2 ? buttons[0] : color('--sh-topstitch'));
        if (o.name.startsWith('placket-button-')) {
          // The model's discs have a 10 mm diameter and local Z faces out.
          o.scale.set(diameter / 10, diameter / 10, 1);
          o.material.color.set(buttons[finish]);
          o.material.metalness = finish === 2 ? 0.6 : 0;
        }
        if (o.name.startsWith('eyeplacket-button-'))
          o.material.color.set(buttons[finish === 1 ? 0 : 1]);
      });
      draw();
    }
    function rotate(angle: number) {
      scene.rotation.y = angle;
      scene.updateMatrixWorld();
      draw();
    }
    function dispose() {
      observer.disconnect();
      cancelAnimationFrame(frame);
      key.shadow.dispose();
      weave.dispose();
      map.dispose();
      renderer.dispose();
      disposeModel();
    }
    function zoom(closeUp: boolean) {
      detail = closeUp;
      frameShirt();
    }
    function edit(extension: number, dye: number) {
      tailor?.(extension, dye);
      draw();
    }
    return { rotate, pick, paint, setTrims, zoom, edit, dispose };
  }
  return { mount, disposeModel };
}
