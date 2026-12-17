import { readFile } from 'node:fs/promises';
import { strict as assert } from 'node:assert';

// A unit right triangle, one moving corner, unit warp/weft moduli.
// Exercise the same evaluate and trial energy functions as iterate.
// No garment, fit state, or extra browser instance is required.
export async function checkStretch(page) {
  const read = (name) =>
    readFile(new URL('./vendor/cloth-gpu/shaders/' + name + '.wgsl', import.meta.url), 'utf8');
  const shader = [await read('vbd'), await read('reduce_portable')].join('\n');
  const result = await page.evaluate(async (src) => {
    const adapter = await navigator.gpu.requestAdapter(),
      device = await adapter.requestDevice();

    try {
      const code =
        src +
        `
@compute @workgroup_size(1)
fn check_sewn_edge(@builtin(global_invocation_id) id:vec3u){
    let t=Term(vec4u(0,1,2,0),vec4u(0,3,0,0),vec4f(-1,1,0,0.5),vec4f(-1,0,1,1),vec4f(1,1,1,0.001));
    let p=vec3f(1.0+f32(id.x)*0.05,0,0);
    let r=evaluate(t,1u,p);
    let e=energy_value(t,1u,p);
    let dx=vec3f(0.0001,0,0);
    let g=(energy_value(t,1u,p+dx)-energy_value(t,1u,p-dx))/(2.0*dx.x);
    probes[id.x]=vec4f(r.e,e,r.g.x,g);
}`;
      const module = device.createShaderModule({ code });
      const msg = (await module.getCompilationInfo()).messages;
      if (msg.length) throw Error(msg.map((m) => m.lineNum + ': ' + m.message).join('\n'));
      device.pushErrorScope('validation');
      const pipe = await device.createComputePipelineAsync({
        layout: 'auto',
        compute: { module, entryPoint: 'check_sewn_edge' },
      });
      const buf = (size, usage, init) => {
        const b = device.createBuffer({ size, usage: usage | GPUBufferUsage.COPY_DST });
        if (init) device.queue.writeBuffer(b, 0, new Float32Array(init));
        return b;
      };
      const v = buf(48, GPUBufferUsage.STORAGE, [0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0]),
        output = buf(80, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const tex = device.createTexture({
        size: [2, 2, 2],
        dimension: '3d',
        format: 'rgba8unorm',
        usage: GPUTextureUsage.TEXTURE_BINDING,
      });
      const u = buf(96, GPUBufferUsage.UNIFORM, [...Array(18).fill(0), 1, 0, 1.1, 100, 0, 0]);
      const buffers = {
        0: v,
        1: buf(48, GPUBufferUsage.STORAGE),
        5: buf(96, GPUBufferUsage.STORAGE),
        7: buf(16, GPUBufferUsage.UNIFORM),
        8: output,
        10: u,
      };
      const group = device.createBindGroup({
        layout: pipe.getBindGroupLayout(0),
        entries: [
          ...Object.entries(buffers).map(([k, buffer]) => ({ binding: +k, resource: { buffer } })),
          { binding: 9, resource: tex.createView() },
        ],
      });
      const enc = device.createCommandEncoder(),
        pass = enc.beginComputePass();
      pass.setPipeline(pipe);
      pass.setBindGroup(0, group);
      pass.dispatchWorkgroups(5);
      pass.end();
      const out = buf(80, GPUBufferUsage.MAP_READ);
      enc.copyBufferToBuffer(output, 0, out, 0, 80);
      device.queue.submit([enc.finish()]);
      const e = await device.popErrorScope();
      if (e) throw Error(e.message);
      await out.mapAsync(GPUMapMode.READ);
      const values = [...new Float32Array(out.getMappedRange())];
      out.unmap();
      return values;
    } finally {
      device.destroy();
    }
  }, shader);
  for (let i = 0; i < 5; i++) {
    const [energy, trial, g, numerical] = result.slice(i * 4, i * 4 + 4);
    const x = 1 + i * 0.05;
    // The other incident edge has length sqrt(1+x^2). Up to 20%,
    // its relative extension is less than 10.5%, so include both.
    const excess = Math.max(0, x - 1.1);
    const diagonal = Math.max(0, Math.hypot(1, x) / Math.SQRT2 - 1.1);
    const reference = ((x * x - 1) / 2) ** 2 / 4 + 25 * (excess ** 2 + diagonal ** 2);
    const eps = 2 ** -23;
    assert.ok(Math.abs(energy - reference) < Math.sqrt(eps), 'stretch energy at ' + x);
    assert.ok(Math.abs(trial - energy) < Math.sqrt(eps), 'trial energy at ' + x);
    // A central difference divides the f32 roundoff by its displacement.
    // Skip the non-smooth transition where only one sample exceeds the limit.
    if (i !== 2)
      assert.ok(
        Math.abs(numerical - g) <= (eps / 0.0001) * Math.max(1, Math.abs(g)),
        'stretch gradient at ' + x,
      );
  }
}
