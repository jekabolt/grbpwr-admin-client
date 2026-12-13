// A baked field is immutable. A new contact graph on the same device can keep its texture.
// Weak keys keep neither a retired device nor a field evicted from the page cache alive.
const fieldsByDevice = new WeakMap();

function upload(device, { dimensions, data, nodes }) {
  // rgba32float: unit gradient (zero for a plain field), distance less the local error.
  // Avoid allocating a four-element JS array for each voxel.
  const texels = new Float32Array(4 * data.length);
  if (nodes) {
    texels.set(nodes);
    for (let i = 0, w = 3; i < data.length; i++, w += 4) texels[w] = data[i] - nodes[w];
  } else {
    for (let i = 0, w = 3; i < data.length; i++, w += 4) texels[w] = data[i];
  }
  const texture = device.createTexture({
    label: 'body field',
    size: dimensions,
    dimension: '3d',
    format: 'rgba32float',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  try {
    device.queue.writeTexture(
      { texture },
      texels,
      { bytesPerRow: 16 * dimensions[0], rowsPerImage: dimensions[1] },
      dimensions,
    );
  } catch (error) {
    texture.destroy();
    throw error;
  }
  return texture;
}

// Callers without a resource list own a private texture. With a list, release the
// lease along with the solver's buffers. Either solver may be disposed first.
export function bodyFieldTexture(device, field, owned) {
  if (!owned) return upload(device, field);
  let entries = fieldsByDevice.get(device);
  if (!entries) fieldsByDevice.set(device, (entries = new WeakMap()));
  let entry = entries.get(field);
  if (!entry) {
    entry = { texture: upload(device, field), users: 0 };
    entries.set(field, entry);
  }
  entry.users++;
  let released = false;
  owned.push({
    destroy() {
      if (released) return;
      released = true;
      if (--entry.users === 0) {
        entries.delete(field);
        entry.texture.destroy();
      }
    },
  });
  return entry.texture;
}
