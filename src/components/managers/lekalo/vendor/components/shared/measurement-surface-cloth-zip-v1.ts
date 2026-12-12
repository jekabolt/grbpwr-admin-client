import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Mesh,
  MeshStandardMaterial,
} from 'three';

export type MeasurementSurfaceClothZipMeshV1 = Readonly<{
  key: string;
  zipperId: string;
  installation: string;
  teeth: string;
  name: string;
  part: 'tape' | 'teeth' | 'cover' | 'topstitch' | 'bartack' | 'retainer' | 'pin';
  positionsM: Float32Array;
  color: number;
  metalness: number;
  roughness: number;
  clothPieceId?: string;
}>;

export type ClothZipMeshV1 = Mesh<BufferGeometry, MeshStandardMaterial>;

export function updateClothZipMesh(
  mesh: ClothZipMeshV1,
  surface: MeasurementSurfaceClothZipMeshV1,
) {
  const position = mesh.geometry.getAttribute('position');
  if (position.array.length !== surface.positionsM.length) return false;
  position.array.set(surface.positionsM);
  position.needsUpdate = true;
  mesh.geometry.computeVertexNormals();
  mesh.geometry.computeBoundingSphere();
  mesh.material.color.setHex(surface.color);
  mesh.material.roughness = surface.roughness;
  mesh.material.metalness = surface.metalness;
  return true;
}

export function makeClothZipMesh(surface: MeasurementSurfaceClothZipMeshV1): ClothZipMeshV1 {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array(surface.positionsM.length), 3).setUsage(DynamicDrawUsage),
  );
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ side: DoubleSide }));
  mesh.name = 'Zipper ' + surface.name;
  mesh.material.name = mesh.name;
  mesh.userData = {
    zipperId: surface.zipperId,
    installation: surface.installation,
    teeth: surface.teeth,
    component: surface.part,
  };
  updateClothZipMesh(mesh, surface);
  return mesh;
}

export function releaseClothZipMesh(mesh: ClothZipMeshV1) {
  mesh.removeFromParent();
  mesh.geometry.dispose();
  mesh.material.dispose();
}
