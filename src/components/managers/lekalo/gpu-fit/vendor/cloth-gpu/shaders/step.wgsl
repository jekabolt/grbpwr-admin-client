// Own code (not from FashionCraft). The bookkeeping around a step that the engine does on the
// CPU in f64 (src/vbd.rs `inertia_target`, src/vbd/prediction.rs, the movement bound and the
// velocity update in `step_inner` of src/gpu_vbd.rs), done here on the GPU in f32 so that a
// step needs no readback. Uses its own bind group over the same buffers as vbd.wgsl.
struct Params {
    gravity:vec3f, dt:f32,
    damping:f32, radius:f32, count:u32, contact:f32, // contact: contact distance, 0 = use `radius`
    relaxation:f32, refresh:f32, quiet:f32, pad2:f32, // refresh: clipped vertices that re-centre the bounds; quiet: "at rest" move per step
    rest_damping:f32, rest_speed:f32, pad0:f32, pad1:f32, // ours: extra damping (1/s) of a slow vertex, fading to none at rest_speed (m/s)
}
struct Ball { center_radius:vec4f, guess:vec4f }
@group(0) @binding(0) var<storage,read_write> positions:array<vec4f>; // xyz, w>0.5 = pinned
@group(0) @binding(1) var<storage,read_write> targets:array<vec4f>;   // inertia target, weight
@group(0) @binding(2) var<storage,read_write> balls:array<Ball>;
@group(0) @binding(3) var<storage,read_write> start:array<vec4f>;     // position at step start, mass
@group(0) @binding(4) var<storage,read_write> velocity:array<vec4f>;
@group(0) @binding(5) var<storage,read_write> history:array<vec4f>;   // a + damping*v of the last step, w>0.5 = valid
@group(0) @binding(6) var<uniform> params:Params;
@group(0) @binding(7) var<storage,read_write> motion:array<atomic<u32>>; // [0]: f32 bits of the largest free move, [1]: vertices at their bound,
// [2]: bits of the largest move of the step being finished, [3]: steps in a row whose largest move stayed under `quiet`, [4]: bits of the last step's largest move

// Rest damping (ours): the engine's damping plus, for a vertex slower than `rest_speed`, a share
// of `rest_damping` that grows as it slows. Fast cloth (a fall, a drag) is left as it was.
fn damping_of(i:u32)->f32 {
    if params.rest_damping<=0.0 {return params.damping;}
    return params.damping+params.rest_damping*clamp(1.0-length(velocity[i].xyz)/params.rest_speed,0.0,1.0);
}
fn free_move(i:u32,factor:f32)->vec3f {
    let dt=params.dt;
    return (velocity[i].xyz*dt+factor*params.gravity*dt*dt)/(1.0+damping_of(i)*dt);
}

@compute @workgroup_size(1)
fn clear() {atomicStore(&motion[0],0u);atomicStore(&motion[1],0u);}

// Largest move a vertex would make under full gravity. Bit patterns of non-negative floats
// order like the floats, so an integer atomic max is enough.
@compute @workgroup_size(64)
fn measure(@builtin(global_invocation_id) id:vec3u) {
    let i=id.x;if i>=params.count {return;}
    atomicMax(&motion[0],bitcast<u32>(length(free_move(i,1.0))));
}

// Before the sweeps: inertia target with full gravity, adaptive first guess, movement ball.
@compute @workgroup_size(64)
fn begin(@builtin(global_invocation_id) id:vec3u) {
    let i=id.x;if i>=params.count {return;}
    let x=positions[i].xyz;let mass=start[i].w;
    let dt=params.dt;let damp=1.0+damping_of(i)*dt;let g=params.gravity;let g2=dot(g,g);
    var factor=1.0;
    if history[i].w>0.5 && g2>1e-20 {factor=clamp(dot(history[i].xyz,g)/g2,0.0,1.0);}
    targets[i]=vec4f(x+free_move(i,1.0),mass*damp/(dt*dt));
    // The engine's bound when nothing is near (src/gpu_vbd.rs, `rq`; src/ogc/world.rs, radii):
    // a share of the contact query distance, less the f32 margin. Contacts are not searched
    // here, so nearby cloth or body never shrinks it further.
    var radius=params.radius;
    if params.contact>0.0 {
        let r=params.contact;
        let rq=clamp(r+bitcast<f32>(atomicLoad(&motion[0])),2.0*r,4.0*r);
        let a=abs(x);
        radius=max(0.0,params.relaxation*rq-16.0*1.1920929e-7*max(1.0,max(a.x,max(a.y,a.z))));
    }
    balls[i]=Ball(vec4f(x,radius),vec4f(x+free_move(i,factor),0.0));
    start[i]=vec4f(x,mass);
}

// After the sweeps: velocity from the accepted move, and the acceleration the next guess uses.
@compute @workgroup_size(64)
fn finish(@builtin(global_invocation_id) id:vec3u) {
    let i=id.x;if i>=params.count {return;}
    var v=(positions[i].xyz-start[i].xyz)/params.dt;
    if positions[i].w>0.5 {v=vec3f(0.0);} else {atomicMax(&motion[2],bitcast<u32>(distance(positions[i].xyz,start[i].xyz)));}
    history[i]=vec4f((v-velocity[i].xyz)/params.dt+params.damping*v,1.0);
    velocity[i]=vec4f(v,0.0);
}

// Between sweeps, as the engine's CPU step does (src/vbd.rs `step_once`): when enough vertices
// sit on their movement bound, the bounds are taken again around where the cloth now is and
// the remaining sweeps go on from there. Only right while no contact search exists: with one,
// the contacts must be found again at the same moment.
@compute @workgroup_size(64)
fn clipped(@builtin(global_invocation_id) id:vec3u) {
    let i=id.x;if i>=params.count || positions[i].w>0.5 {return;}
    let ball=balls[i].center_radius;
    if distance(positions[i].xyz,ball.xyz)>=ball.w*(1.0-1e-3) {atomicAdd(&motion[1],1u);}
}
@compute @workgroup_size(64)
fn recentre(@builtin(global_invocation_id) id:vec3u) {
    let i=id.x;if i>=params.count {return;}
    if f32(atomicLoad(&motion[1]))>=params.refresh {balls[i].center_radius=vec4f(positions[i].xyz,balls[i].center_radius.w);}
}

// After `finish`: one number per step for the "cloth has come to rest" test, so the host reads
// a counter now and then instead of positions.
@compute @workgroup_size(1)
fn settle() {
    let moved=atomicExchange(&motion[2],0u);
    atomicStore(&motion[4],moved);
    if bitcast<f32>(moved)<params.quiet {atomicAdd(&motion[3],1u);} else {atomicStore(&motion[3],0u);}
}
