// Own code (not from FashionCraft), appended to vbd.wgsl. The engine's `probe` publishes the
// local force and energy only; this one also publishes the 3x3 matrix the step inverts, four
// vec4f per vertex: (force, energy), then the three matrix columns.
@compute @workgroup_size(32)
fn probe_system(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) lane:u32){
    let v=group.x;if v>=config.moving{return;}
    assemble(v,lane);
    if lane==0u {
        let h=hessians[0];
        probes[4u*v]=vec4f(gradients[0],energies[0]);
        probes[4u*v+1u]=vec4f(h[0],0.0);probes[4u*v+2u]=vec4f(h[1],0.0);probes[4u*v+3u]=vec4f(h[2],0.0);
    }
}
