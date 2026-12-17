import { Mesh, MeshStandardMaterial, Raycaster, Texture, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';

import {
  buttonHoles,
  buttonMaterialCatalog,
  buttonSewingOptions,
} from 'components/managers/lekalo/vendor/lib/cloth/material/button-look-v1';
import { createSurfaceButton, releaseSurfaceButton } from './measurement-surface-cloth-button-v1';
import {
  cottonWeaveRepeatMmV1,
  createMeasurementSurfaceCottonMapsV1,
  createMeasurementSurfaceCottonMaterialV1,
  syncMeasurementSurfaceCottonColorV1,
} from './measurement-surface-cotton-v1';

describe('cloth button attachments', () => {
  const attachment = {
    positionM: [0, 0, 0],
    normal: [0, 1, 0],
    tangent: [1, 0, 0],
    radiusM: 0.008,
  } as const;

  it('wraps the selected yarns around the head at the same scale for different diameters', () => {
    const maps = createMeasurementSurfaceCottonMapsV1();
    const source = createMeasurementSurfaceCottonMaterialV1(0x171717, maps);
    const print = (source.map = new Texture());
    const released: string[] = [];
    for (const texture of [print, ...Object.values(maps)])
      texture.addEventListener('dispose', () => released.push(texture.uuid));
    try {
      for (const radiusM of [0.005, 0.008]) {
        syncMeasurementSurfaceCottonColorV1(source, 0x171717, radiusM > 0.006);
        const button = createSurfaceButton(
          {
            ...attachment,
            radiusM,
            style: 'covered',
            color: 0x234567,
            look: { material: 'cloth', clothPieceId: 'cut' },
          },
          { source, finish: source.onBeforeCompile },
        )!;
        try {
          const head = button.getObjectByName('Button head') as Mesh;
          const material = head.material as MeshStandardMaterial;
          expect(material.color.getHex()).toBe(0x234567);
          expect(material.normalMap).toBe(maps.normalMap);
          expect(material.roughnessMap).toBe(maps.roughnessMap);
          expect(material.aoMap).toBe(maps.aoMap);
          expect(material.map).toBeNull();
          const p = head.geometry.getAttribute('position');
          const uv = head.geometry.getAttribute('uv1');
          const height = Math.max(...Array.from({ length: p.count }, (_, i) => p.getY(i)));
          let error = 0;
          for (let i = 0; i < p.count; i++) {
            const onCloth = (Math.hypot(uv.getX(i), uv.getY(i)) * cottonWeaveRepeatMmV1) / 1000;
            const onHead = Math.hypot(p.getX(i), p.getZ(i)) + height - p.getY(i);
            error = Math.max(error, Math.abs(onCloth - onHead));
          }
          expect(error).toBeLessThan(1e-8);
          expect((button.getObjectByName('Button shank') as Mesh).material).not.toBe(material);
        } finally {
          releaseSurfaceButton(button);
        }
      }
      expect(released).toEqual([]);
    } finally {
      print.dispose();
      source.dispose();
      for (const texture of Object.values(maps)) texture.dispose();
    }
  });

  it('uses the cut finish only on cloth, without adding yarns to a smooth material', () => {
    const source = new MeshStandardMaterial({ roughness: 0.39 });
    try {
      for (const material of ['cloth', 'matt-resin'] as const) {
        const button = createSurfaceButton(
          {
            ...attachment,
            style: 'covered',
            look: { material, clothPieceId: 'cut' },
          },
          { source, finish: source.onBeforeCompile },
        )!;
        try {
          const head = button.getObjectByName('Button head') as Mesh;
          expect(head.material).toMatchObject({
            map: null,
            normalMap: null,
            roughness: material === 'cloth' ? 0.39 : buttonMaterialCatalog[material].roughness,
          });
          expect(head.geometry.hasAttribute('uv1')).toBe(false);
        } finally {
          releaseSurfaceButton(button);
        }
      }
    } finally {
      source.dispose();
    }
  });

  it('cuts physical holes and uses the selected thread paths and surface material', () => {
    const expectedStitches = [2, 4, 3, 2, 2, 3];
    for (const [index, sewing] of buttonSewingOptions('four-hole').entries()) {
      const button = createSurfaceButton({
        ...attachment,
        style: 'four-hole',
        look: { material: 'shell', sewing },
      })!;
      try {
        expect(button.userData).toMatchObject({ material: 'Shell', sewing });
        expect(button.children.filter(({ name }) => name.startsWith('Button stitch'))).toHaveLength(
          expectedStitches[index]!,
        );
        const cap = button.getObjectByName('Button head') as Mesh;
        expect(cap.material).toMatchObject({
          roughness: buttonMaterialCatalog.shell.roughness,
          metalness: buttonMaterialCatalog.shell.metalness,
        });
        button.updateMatrixWorld(true);
        const rayAt = (x: number, y: number) =>
          new Raycaster(
            new Vector3(x * attachment.radiusM, 0.03, -y * attachment.radiusM),
            new Vector3(0, -1, 0),
          );
        expect(rayAt(0, 0).intersectObject(cap).length).toBeGreaterThan(0);
        for (const [x, y] of buttonHoles('four-hole'))
          expect(rayAt(x, y).intersectObject(cap)).toHaveLength(0);
      } finally {
        releaseSurfaceButton(button);
      }
    }
  });

  it('cuts the three-hole head and renders both triangular stitch patterns', () => {
    for (const [sewing, count] of [
      ['Triangle', 3],
      ['V', 2],
    ] as const) {
      const button = createSurfaceButton({ ...attachment, style: 'three-hole', look: { sewing } })!;
      try {
        expect(button.userData.sewing).toBe(sewing);
        expect(button.children.filter(({ name }) => name.startsWith('Button stitch'))).toHaveLength(
          count,
        );
        const cap = button.getObjectByName('Button head') as Mesh;
        button.updateMatrixWorld(true);
        expect(buttonHoles('three-hole')).toHaveLength(3);
        for (const [x, y] of buttonHoles('three-hole')) {
          const ray = new Raycaster(
            new Vector3(x * attachment.radiusM, 0.03, -y * attachment.radiusM),
            new Vector3(0, -1, 0),
          );
          expect(ray.intersectObject(cap)).toHaveLength(0);
        }
      } finally {
        releaseSurfaceButton(button);
      }
    }
  });

  it('keeps only the straight pair on a two-hole button and no top thread on a shank', () => {
    const two = createSurfaceButton({
      ...attachment,
      style: 'two-hole',
      look: { material: 'wood', sewing: 'Arrow' },
    })!;
    const shank = createSurfaceButton({
      ...attachment,
      style: 'shank',
      look: { material: 'antique-brass', sewing: 'Square' },
    })!;
    try {
      expect(two.children.filter(({ name }) => name.startsWith('Button stitch'))).toHaveLength(1);
      expect(shank.children.map(({ name }) => name)).toEqual(['Button head', 'Button shank']);
      expect(shank.userData.sewing).toBeUndefined();
      expect(createSurfaceButton({ ...attachment, style: 'zip-slider' })).toBeUndefined();
    } finally {
      [two, shank].forEach(releaseSurfaceButton);
    }
  });
});
