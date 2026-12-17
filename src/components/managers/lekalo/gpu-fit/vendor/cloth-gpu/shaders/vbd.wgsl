// Copied from FashionCraft (MIT), revision c887aff, file src/vbd.wgsl, with one addition of
// ours: term kind 14 (two blocks marked `kind 14`) and the body as a distance field (the block
// and four lines marked `body field`, with friction against it), and cloth against cloth (the block
// and the lines marked `self contact`), and exact material attachments (kind 15). The `triangle` measure of kind 14 does not hold a layer yet (report, section G9).
// Copyright (c) 2026 erythrofr and ClothCraft contributors
// Copyright (c) 2026 Ricardo Rivadeneira and FashionCraft contributors
// License text: ../LICENSE-FashionCraft.
// Independent VBD implementation. Exact energy/gradient; SPD Gauss-Newton
// local Hessians. OGC candidates and conservative radii are supplied by f64 CPU.
struct Term { ids:vec4u, info:vec4u, a:vec4f, b:vec4f, c:vec4f }
// inverse_dt: f32 bits of 1/dt, for internal damping.
struct Config { offset:u32, count:u32, moving:u32, inverse_dt:u32 }
@group(0) @binding(0) var<storage,read_write> positions:array<vec4f>;
@group(0) @binding(1) var<storage,read> targets:array<vec4f>;
@group(0) @binding(2) var<storage,read> ranges:array<vec4u>;
@group(0) @binding(3) var<storage,read> terms:array<Term>;
@group(0) @binding(4) var<storage,read> incident:array<u32>;
struct Ball { center_radius:vec4f, guess:vec4f }
@group(0) @binding(5) var<storage,read> balls:array<Ball>;
@group(0) @binding(6) var<storage,read> order:array<u32>;
@group(0) @binding(7) var<uniform> config:Config;
@group(0) @binding(8) var<storage,read_write> probes:array<vec4f>;
const I=mat3x3f(vec3f(1,0,0),vec3f(0,1,0),vec3f(0,0,1));
struct Result { e:f32,g:vec3f,h:mat3x3f }
// body field (ours): the body is a baked grid of signed distances (metres, negative inside),
// read with eight loads and blended by hand, the outward normal from the same eight values
// (or, with a version-2 field, from the stored node gradients; the texel's w is then the distance
// minus that node's own interpolation error, so `gap` is the skin alone).
// A vertex closer than `gap` gets the penalty 0.5*k*(gap-d)^2. Outside the grid: no contact.
// smooth_normal: 1 = normal from central differences, 2 = from the stored node gradients
struct Body { low_step:vec4f, size:vec4u, gap:f32, stiffness:f32, friction:f32, slip:f32, smooth_normal:u32, bend_damping:f32, bend_cap:f32, bend_ratio:f32, bend_scale:f32, squeeze:f32, stretch_scale:f32, self_base:u32, strain_limit:f32, strain_stiffness:f32, edge_contact:f32, pad1:f32 }
// stretch_scale (ours): multiplies the triangles' whole membrane energy (1 = the package's)
// squeeze (ours): when >= 0, replaces the triangles' compression share (package: 0.15)
// bend_scale (ours): multiplies every bend weight (1 = the package's)
// bend_cap (ours): upper limit of a bend term's weight, 0 = none. The weight 3|e|^2/(A1+A2) is
// large on small uneven triangles; those few edges keep the settled cloth moving.
// bend_ratio (ours): the same, relative to the vertices' inertia: a wing vertex at height h from
// the hinge edge feels a bend stiffness of about W/h^2; it is kept under bend_ratio times the
// smallest inertia weight m(1+c dt)/dt^2 of the term's vertices, i.e. W <= ratio * h^2 * w_min.
// a.z holds the term's smallest rest wing height squared (filled on load, `bendWings`).
fn bend_weight(t:Term)->f32 {
    var w=t.a.x*body.bend_scale;
    if body.bend_cap>0.0 {w=min(w,body.bend_cap);}
    if body.bend_ratio>0.0 && t.a.z>0.0 {
        var least=1e30;
        for(var k=0u;k<4u;k++){let m=targets[t.ids[k]].w;if m>0.0 {least=min(least,m);}}
        w=min(w,body.bend_ratio*t.a.z*least);
    }
    return w;
}
// bend_damping (ours): seconds; the bend term then also resists the change of its fold since the
// start of the step, 0.5*W*(bend_damping/dt)*|d-d0|^2 with d = difference of the two unit normals.
fn bend_start(t:Term)->vec3f {
    let s0=balls[t.ids[0]].center_radius.xyz;let e=balls[t.ids[1]].center_radius.xyz-s0;
    let na=cross(e,balls[t.ids[2]].center_radius.xyz-s0);let nb=cross(balls[t.ids[3]].center_radius.xyz-s0,e);
    return na/max(length(na),1e-20)-nb/max(length(nb),1e-20);
}
@group(0) @binding(9) var body_field:texture_3d<f32>;
@group(0) @binding(10) var<uniform> body:Body;
// Outward normal (xyz) and depth past the gap (w, positive in contact); w<0 outside the grid.
fn body_sample(p:vec3f)->vec4f {
    let g=(p-body.low_step.xyz)/body.low_step.w;
    if any(g<vec3f(0.0)) || any(g>vec3f(body.size.xyz-vec3u(1u))) {return vec4f(0,0,0,-1);}
    let i=vec3i(min(vec3u(g),body.size.xyz-vec3u(2u)));let f=g-vec3f(i);
    let c000=textureLoad(body_field,i,0);let c100=textureLoad(body_field,i+vec3i(1,0,0),0);
    let c010=textureLoad(body_field,i+vec3i(0,1,0),0);let c110=textureLoad(body_field,i+vec3i(1,1,0),0);
    let c001=textureLoad(body_field,i+vec3i(0,0,1),0);let c101=textureLoad(body_field,i+vec3i(1,0,1),0);
    let c011=textureLoad(body_field,i+vec3i(0,1,1),0);let c111=textureLoad(body_field,i+vec3i(1,1,1),0);
    let v=mix(mix(mix(c000,c100,f.x),mix(c010,c110,f.x),f.y),mix(mix(c001,c101,f.x),mix(c011,c111,f.x),f.y),f.z);
    let d=v.w;
    // smooth_normal = 2: the normal is the blend of the stored node gradients (texel xyz)
    if body.smooth_normal==2u {return vec4f(v.xyz/max(length(v.xyz),1e-12),body.gap-d);}
    let slope=vec3f(
        mix(mix(c100.w-c000.w,c110.w-c010.w,f.y),mix(c101.w-c001.w,c111.w-c011.w,f.y),f.z),
        mix(mix(c010.w-c000.w,c110.w-c100.w,f.x),mix(c011.w-c001.w,c111.w-c101.w,f.x),f.z),
        mix(mix(c001.w-c000.w,c101.w-c100.w,f.x),mix(c011.w-c010.w,c111.w-c110.w,f.x),f.y));
    return vec4f(slope/max(length(slope),1e-12),body.gap-d);
}
// The same depth, with the normal from central differences half a cell apart: continuous across
// cell faces, at the price of six more samples.
fn body_smooth(p:vec3f)->vec4f {
    let o=body_sample(p);if body.smooth_normal!=1u || o.w<=-0.5 {return o;}
    let h=0.5*body.low_step.w;
    let n=vec3f(body_sample(p-vec3f(h,0,0)).w-body_sample(p+vec3f(h,0,0)).w,body_sample(p-vec3f(0,h,0)).w-body_sample(p+vec3f(0,h,0)).w,body_sample(p-vec3f(0,0,h)).w-body_sample(p+vec3f(0,0,h)).w);
    return vec4f(n/max(length(n),1e-12),o.w);
}
// Penalty at `p`, plus friction against the body: the same smoothed Coulomb law as term kind 3,
// with the normal and the pressure taken where the vertex stood at the start of the step.
fn body_contact(p:vec3f,start:vec3f)->Result {
    var r=Result(0,vec3f(0),mat3x3f());
    if body.stiffness<=0.0 {return r;}
    let now=body_smooth(p);
    if now.w>0.0 {r.e=0.5*body.stiffness*now.w*now.w;r.g=-body.stiffness*now.w*now.xyz;r.h=body.stiffness*outer(now.xyz,now.xyz);}
    if body.friction<=0.0 {return r;}
    let was=body_smooth(start);
    if was.w<=0.0 {return r;}
    let force=body.friction*body.stiffness*was.w;let n=was.xyz;
    let u=p-start;let ut=u-n*dot(n,u);let y=length(ut);let eps=body.slip;
    var f0=y;var f1y=1/max(y,1e-20);
    if y<eps {f0=y*y/eps-y*y*y/(3*eps*eps)+eps/3;f1y=2/eps-y/(eps*eps);}
    r.e+=force*f0;r.g+=force*f1y*ut;r.h+=force*f1y*(I-outer(n,n));
    return r;
}
fn outer(a:vec3f,b:vec3f)->mat3x3f{return mat3x3f(a*b.x,a*b.y,a*b.z);}
fn skew(v:vec3f)->mat3x3f{return mat3x3f(vec3f(0,v.z,-v.y),vec3f(-v.z,0,v.x),vec3f(v.y,-v.x,0));}
fn point(id:u32,v:u32,p:vec3f)->vec3f {if id==v{return p;}return positions[id].xyz;}
// Axial value, first and second derivatives with the same smooth strain split.
fn axial(s:f32,k:f32,c:f32,delta:f32)->vec3f {
    let root=sqrt(s*s+delta*delta);let positive=0.5*(s+root-delta);
    let first=0.5*(1+s/root);let second=0.5*delta*delta/(root*root*root);
    return vec3f(0.5*k*(c*s*s+(1-c)*positive*positive),k*(c*s+(1-c)*positive*first),k*(c+(1-c)*(first*first+positive*second)));
}
fn barrier(d:f32,r:f32,k:f32)->vec3f {
    if d>=r{return vec3f(0);}
    if d<=1e-12{return vec3f(1e30,-1e25,1e30);}
    let tau=0.5*r;
    if d>=tau{return vec3f(0.5*k*(r-d)*(r-d),k*(d-r),k);}
    let b=k*tau*tau;return vec3f(0.5*b-b*log(d/tau),-b/d,b/(d*d));
}
// Internal damping scales a fabric's elastic terms by 1 + k_d/dt (info.z holds k_d bits); the
// constant part rides on the inertia target, as on the CPU.
fn damping_scale(t:Term)->f32 {return 1+bitcast<f32>(t.info.z)*bitcast<f32>(config.inverse_dt);}
fn damped(r:Result,t:Term)->Result {
    let s=damping_scale(t);
    return Result(r.e*s,r.g*s,r.h*s);
}
// kind 14 (ours): how much of the gap is missing (s), the direction it opens in, and the
// weights of the point and the triangle's corners in the measured distance.
struct Layer { s:f32, n:vec3f, weights:vec4f }
// kind 14 (ours): share of the stiffness in force, 0..1, raised over the first steps (soft start);
// it rides in the spare word of the body's uniform.
fn layer_scale()->f32 {return bitcast<f32>(body.size.w);}
fn layer_edge(x0:vec3f,p:vec3f,q:vec3f)->vec4f {
    let d=q-p;let u=clamp(dot(x0-p,d)/max(dot(d,d),1e-25),0.0,1.0);
    return vec4f(x0-(p+u*d),u);
}
fn layer_gap(t:Term,x:array<vec3f,4>)->Layer {
    let e=x[2]-x[1];let f=x[3]-x[1];let n=t.b.w*normalize(cross(e,f));
    let w=x[0]-x[1];
    let ee=dot(e,e);let ff=dot(f,f);let ef=dot(e,f);let den=max(ee*ff-ef*ef,1e-25);
    let b=(dot(w,e)*ff-dot(w,f)*ef)/den;let c=(dot(w,f)*ee-dot(w,e)*ef)/den;
    var out=Layer(t.a.x-dot(w,n),n,vec4f(1,b+c-1,-b,-c));
    if t.b.x<0.5 || (b>=0.0 && c>=0.0 && b+c<=1.0) {return out;}
    out.s=0.0;
    if dot(w,n)<=0.0 {return out;}
    let k=layer_edge(x[0],x[1],x[2]);let l=layer_edge(x[0],x[2],x[3]);let m=layer_edge(x[0],x[3],x[1]);
    var best=k;out.weights=vec4f(1,k.w-1,-k.w,0);
    if dot(l.xyz,l.xyz)<dot(best.xyz,best.xyz) {best=l;out.weights=vec4f(1,0,l.w-1,-l.w);}
    if dot(m.xyz,m.xyz)<dot(best.xyz,best.xyz) {best=m;out.weights=vec4f(1,-m.w,0,m.w-1);}
    let far=length(best.xyz);
    out.s=t.a.x-far;out.n=best.xyz/max(far,1e-12);
    return out;
}
// self contact (ours): cloth against cloth. Every vertex has SELF_SLOTS term slots from
// `body.self_base` on (0 = off), filled once per step by selfcontact.wgsl with the triangles near
// it: kind 15, ids = point and triangle, info.y = 1 when the slot is used. The gap is measured as in
// kind 14 (a.x gap, a.y stiffness, b.x = 1, b.w = the side the point keeps). Point and corners all
// take their share, so the pair pushes both layers apart and adds no momentum: after the point
// slots, every vertex has a list of the slots where it is a corner (2 terms read as 40 words:
// count, then slot indices). Friction: lagged smoothed Coulomb as in kind 3, a.z = mu * normal
// force at the step start, the triangle's material point fixed by its weights b.y, b.z and
// c.xyz = point minus that material point at the step start.
const SELF_SLOTS=8u;
const SELF_CORNERS=39u;
fn self_eval(t:Term,v:u32,p:vec3f)->Result {
    var r=Result(0,vec3f(0),mat3x3f());
    if t.info.y==0u {return r;}
    var x:array<vec3f,4>;var local=4u;
    for(var j=0u;j<4u;j++){if t.ids[j]==v {x[j]=p;local=j;} else {x[j]=positions[t.ids[j]].xyz;}}
    if local==4u {return r;}
    let l=layer_gap(t,x);
    if l.s>0.0 {let w=l.weights[local];r.e=0.5*t.a.y*l.s*l.s;r.g=-t.a.y*l.s*w*l.n;r.h=t.a.y*w*w*outer(l.n,l.n);}
    if t.a.z>0.0 {
        let bary=vec4f(1.0,-(1.0-t.b.y-t.b.z),-t.b.y,-t.b.z);let w=bary[local];
        let u=x[0]-((1.0-t.b.y-t.b.z)*x[1]+t.b.y*x[2]+t.b.z*x[3])-t.c.xyz;
        let n=l.n;let ut=u-n*dot(n,u);let y=length(ut);let eps=max(body.slip,1e-9);
        var f0=y;var f1y=1/max(y,1e-20);
        if y<eps {f0=y*y/eps-y*y*y/(3*eps*eps)+eps/3;f1y=2/eps-y/(eps*eps);}
        r.e+=t.a.z*f0;r.g+=t.a.z*f1y*w*ut;r.h+=t.a.z*f1y*w*w*(I-outer(n,n));
    }
    return r;
}
fn term_word(t:Term,k:u32)->u32 {
    if k<4u {return t.ids[k];} if k<8u {return t.info[k-4u];}
    if k<12u {return bitcast<u32>(t.a[k-8u]);} if k<16u {return bitcast<u32>(t.b[k-12u]);}
    return bitcast<u32>(t.c[k-16u]);
}
fn self_corners(v:u32)->u32 {return body.self_base+config.moving*SELF_SLOTS+2u*v;}
fn self_count(v:u32)->u32 {return SELF_SLOTS+min(terms[self_corners(v)].ids.x,SELF_CORNERS);}
// i-th self-contact term of v: its own slots, then the slots where it is a corner
fn self_term(v:u32,i:u32)->Term {
    if i<SELF_SLOTS {return terms[body.self_base+v*SELF_SLOTS+i];}
    let w=1u+i-SELF_SLOTS;
    return terms[term_word(terms[self_corners(v)+w/20u],w%20u)];
}
// The share of lane `lane` in the self-contact energy of `v` at `p`.
fn self_energy(v:u32,p:vec3f,lane:u32)->f32 {
    var e=0.0;if body.self_base==0u {return e;}
    for(var k=lane;k<self_count(v);k+=32u){e+=self_eval(self_term(v,k),v,p).e;}
    return e;
}
// Same six-point attachment as the core's portable solver. Kind 15
// here is in the material incidence list. Dynamic contacts use self_eval.
fn exact_tack(t:Term,v:u32,p:vec3f)->vec4f {
    let first=point(t.ids.x,v,p);
    var delta=vec3f(0);var first_weight=0.0;var weight=0.0;
    for(var i=1u;i<t.info.y;i++){
        var id:u32;var coefficient:f32;
        if i<4u {id=t.ids[i];coefficient=t.a[i];}
        else {id=t.info[i-2u];coefficient=t.b[i-3u];}
        delta+=coefficient*(point(id,v,p)-first);
        first_weight-=coefficient;
        if id==v {weight=coefficient;}
    }
    if t.ids.x==v {weight=first_weight;}
    return vec4f(delta,weight);
}
// A fastening inside a face connects the two material points, offset
// along the face normal by the layer clearance. c.xyz refers only to
// corners already in this term. The order follows the original mesh.
struct TackOffset { d:vec3f, jac:mat3x3f }
fn tack_offset(t:Term,v:u32,p:vec3f,tack:vec4f)->TackOffset {
    var jac=I*tack.w;
    if t.b.w==0.0 {return TackOffset(tack.xyz-t.c.xyz,jac);}
    let ids=vec3u(t.c.xyz);
    let a=point(ids.x,v,p);let b=point(ids.y,v,p);let c=point(ids.z,v,p);
    let area=cross(b-a,c-a);
    let span=length(area);
    if span<=1e-20 {return TackOffset(tack.xyz,jac);}
    let n=area/span;
    // d(normal)/dx = (I-n*n') [opposite edge]x / double area.
    var e=vec3f(0);
    if v==ids.x {e=c-b;}
    if v==ids.y {e=a-c;}
    if v==ids.z {e=b-a;}
    jac-=(t.b.w/span)*(I-outer(n,n))*skew(e);
    return TackOffset(tack.xyz-t.b.w*n,jac);
}
// Each interior edge has one hinge. Its endpoints can both clear
// the body while the chord still cuts through it. Test the midpoint
// against the body surface itself. The vertex terms already supply
// the skin margin and friction. The field includes interpolation error.
fn chord_contact(local:u32,a:vec3f,b:vec3f)->Result {
    var r=Result(0,vec3f(0),mat3x3f());
    if local>1u || body.stiffness<=0.0 || body.edge_contact<=0.0 {return r;}
    let s=body_sample(0.5*(a+b));
    let depth=s.w-body.gap;
    if depth>0.0 {
        let k=body.stiffness;
        r.e=0.5*k*depth*depth;
        r.g=-0.5*k*depth*s.xyz;
        r.h=0.25*k*outer(s.xyz,s.xyz);
    }
    return r;
}
fn evaluate(t:Term,v:u32,p:vec3f)->Result {
    if t.info.x==15u {
        let tack=exact_tack(t,v,p);let k=t.b.x;
        let r=tack_offset(t,v,p,tack);
        let jt=transpose(r.jac);
        return Result(0.5*k*dot(r.d,r.d),k*(jt*r.d),k*(jt*r.jac));
    }
    var x:array<vec3f,4>;var local=4u;
    for(var j=0u;j<4u;j++){x[j]=point(t.ids[j],v,p);if j<t.info.y && t.ids[j]==v{local=j;}}
    var r=Result(0,vec3f(0),mat3x3f());
    if local==4u{return r;}
    if t.info.x==0u {
        let e1=x[1]-x[0];let e2=x[2]-x[0];
        let w=t.a.y*e1+t.a.z*e2;let f=t.b.y*e1+t.b.z*e2;
        let ew=0.5*(dot(w,w)-1);let ef=0.5*(dot(f,f)-1);let shear=dot(w,f);
        let cz=select(t.c.z,body.squeeze,body.squeeze>=0.0);let aw=axial(ew,t.b.w,cz,t.c.w);let af=axial(ef,t.c.x,cz,t.c.w);
        let cw=select(t.a[local],-t.a.y-t.a.z,local==0u);let cf=select(t.b[local],-t.b.y-t.b.z,local==0u);
        let gw=cw*w;let gf=cf*f;let gs=cw*f+cf*w;
        r.e=t.a.w*body.stretch_scale*(aw.x+af.x+0.5*t.c.y*shear*shear);
        r.g=t.a.w*body.stretch_scale*(aw.y*gw+af.y*gf+t.c.y*shear*gs);
        r.h=t.a.w*body.stretch_scale*(max(aw.z,0)*outer(gw,gw)+max(af.z,0)*outer(gf,gf)+t.c.y*outer(gs,gs)
            +I*(max(aw.y,0)*cw*cw+max(af.y,0)*cf*cf+max(2*t.c.y*shear*cw*cf,0)));
        r=damped(r,t);
        // Ours, not the engine's: stretch limit. Each edge of the triangle longer than strain_limit
        // times its pattern length (from the term's inverse rest shape) adds
        // 0.5 k s^2, s = length/rest - strain_limit, k = a.w * strain_stiffness * warp stiffness.
        if body.strain_limit>0.0 {
            let det=abs(t.a.y*t.b.z-t.b.y*t.a.z);
            let rest=vec3f(length(vec2f(t.b.z,t.a.z)),length(vec2f(t.b.y,t.a.y)),length(vec2f(t.b.y+t.b.z,t.a.y+t.a.z)))/max(det,1e-20);
            let k=t.a.w*body.strain_stiffness*t.b.w;
            for(var e=0u;e<3u;e++){
                let p=select(select(1u,0u,e<2u),0u,e==0u);let q=select(select(2u,2u,e<2u),1u,e==0u);
                if local!=p && local!=q {continue;}
                let d=x[q]-x[p];let span=length(d);let s=span/rest[e]-body.strain_limit;
                if s<=0.0 || span<1e-12 {continue;}
                let n=d/span;let side=select(-1.0,1.0,local==q);
                r.e+=0.5*k*s*s;r.g+=k*s/rest[e]*side*n;
                r.h+=k/(rest[e]*rest[e])*outer(n,n)+k*s/(rest[e]*span)*(I-outer(n,n));
            }
        }
    } else if t.info.x==1u {
        let e=x[1]-x[0];let u=x[2]-x[0];let w=x[3]-x[0];
        let na=cross(e,u);let nb=cross(w,e);let la=length(na);let lb=length(nb);
        if min(la,lb)<1e-12 {return Result(1e30,vec3f(0),I);}
        let a=na/la;let b=nb/lb;var da=mat3x3f();var db=mat3x3f();
        if local==0u {da=skew(u-e);db=skew(e-w);}
        if local==1u {da=skew(-u);db=skew(w);}
        if local==2u {da=skew(e);}
        if local==3u {db=skew(-e);}
        let jac=(I-outer(a,a))*da*(1/la)-(I-outer(b,b))*db*(1/lb);let d=a-b;
        r.e=0.5*bend_weight(t)*dot(d,d);r.g=bend_weight(t)*transpose(jac)*d;r.h=bend_weight(t)*transpose(jac)*jac;
        if body.bend_damping>0.0 && t.a.y==0.0 {
            let c=bend_weight(t)*body.bend_damping*bitcast<f32>(config.inverse_dt);let dd=d-bend_start(t);
            r.e+=0.5*c*dot(dd,dd);r.g+=c*transpose(jac)*dd;r.h+=c*transpose(jac)*jac;
        }
        if t.a.y!=0.0 {
            // Folded rest (a.y = rest angle θ₀): W·(1 − cos θ·cos θ₀ − sin θ·sin θ₀), with
            // cos θ = a·b and sin θ = (a×b)·ê. The Hessian is a PSD Gauss–Newton estimate.
            let ja=(I-outer(a,a))*da*(1/la);let jb=(I-outer(b,b))*db*(1/lb);
            let le=length(e);let eh=e/le;let pe=(I-outer(eh,eh))*(1/le);
            var je=mat3x3f();if local==0u {je=pe*(-1.0);} if local==1u {je=pe;}
            let c0=cos(t.a.y);let s0=sin(t.a.y);let cr=cross(a,b);
            r.e=bend_weight(t)*(1-dot(a,b)*c0-dot(cr,eh)*s0);
            r.g=-bend_weight(t)*(c0*(transpose(ja)*b+transpose(jb)*a)
                +s0*(transpose(ja)*cross(b,eh)+transpose(jb)*cross(eh,a)+transpose(je)*cr));
            r.h=bend_weight(t)*(transpose(ja)*ja+transpose(jb)*jb);
        }
        r=damped(r,t);
        let contact=chord_contact(local,x[0],x[1]);
        r.e+=contact.e;r.g+=contact.g;r.h+=contact.h;
    } else if t.info.x==2u {
        // c.w is the exact weight sum: zero for seams, one for a mouse grab.
        var d=t.c.w*x[0]-t.c.xyz;var first_weight=t.c.w;
        for(var j=1u;j<t.info.y;j++){d+=t.a[j]*(x[j]-x[0]);first_weight-=t.a[j];}
        let weight=select(t.a[local],first_weight,local==0u);
        r.e=0.5*t.b.x*dot(d,d);r.g=t.b.x*weight*d;r.h=I*(t.b.x*weight*weight);
    } else if t.info.x==4u {
        // Elastic or tape: tension-only spring, a = (rest length, stiffness).
        let d=x[0]-x[1];let l=length(d);let rest=t.a.x;let k=t.a.y;
        if l>rest && l>1e-12 {
            let u=d/l;let s=select(-1.0,1.0,local==0u);let stretch=l-rest;
            r.e=0.5*k*stretch*stretch;r.g=k*stretch*s*u;
            r.h=k*(outer(u,u)+(stretch/l)*(I-outer(u,u)));
        }
    } else if t.info.x==3u {
        // Lagged smoothed Coulomb friction (IPC f0): a = side weights, b = (normal, mu*lambda),
        // c = (sum of weight * start position, epsilon). PSD Hessian mu*lambda*f1/y*w^2*P.
        var u=-t.c.xyz;for(var j=0u;j<t.info.y;j++){u+=t.a[j]*x[j];}
        let n=t.b.xyz;let ut=u-n*dot(n,u);let y=length(ut);let eps=t.c.w;
        var f0=y;var f1y=1/max(y,1e-20);
        if y<eps {f0=y*y/eps-y*y*y/(3*eps*eps)+eps/3;f1y=2/eps-y/(eps*eps);}
        let w=t.a[local];
        r.e=t.b.w*f0;r.g=t.b.w*f1y*w*ut;r.h=t.b.w*f1y*w*w*(I-outer(n,n));
    } else {
        var d=0.0;var gd=vec3f(0);var moll=1.0;var gm=vec3f(0);
        if t.info.x==10u {
            let q=x[0]-x[1];d=length(q);if d>=t.a.x{return r;}
            gd=select(-q,q,local==0u)/max(d,1e-20);
        } else if t.info.x==11u {
            let e=x[2]-x[1];let s=dot(x[0]-x[1],e)/max(dot(e,e),1e-20);let q=x[0]-x[1]-s*e;d=length(q);
            if d>=t.a.x{return r;}
            let weights=vec3f(1,s-1,-s);gd=weights[local]*q/max(d,1e-20);
        } else if t.info.x==12u {
            let e=x[2]-x[1];let f=x[3]-x[1];let n=normalize(cross(e,f));let h=dot(x[0]-x[1],n);d=abs(h);
            if d>=t.a.x{return r;}
            let w=x[0]-x[1];let ee=dot(e,e);let ff=dot(f,f);let ef=dot(e,f);let den=max(ee*ff-ef*ef,1e-25);
            let b=(dot(w,e)*ff-dot(w,f)*ef)/den;let c=(dot(w,f)*ee-dot(w,e)*ef)/den;
            let weights=vec4f(1,b+c-1,-b,-c);gd=weights[local]*sign(h)*n;
        } else if t.info.x==14u {
            // kind 14 (ours): gap of a layer over a layer that keeps its side. ids = point and the
            // triangle under it, a = (gap, stiffness), b.w = side of the triangle's normal the
            // point belongs to. info.y = 1 moves the point only, 4 moves the triangle too.
            // b.x = 1 measures to the triangle itself: beside it the point is kept off the
            // nearest point of its edge, and only from its own side (no support from the plane).
            let l=layer_gap(t,x);
            if l.s<=0.0{return r;}
            let weight=l.weights[local];
            let k=t.a.y*layer_scale(); // soft start
            r.e=0.5*k*l.s*l.s;r.g=-k*l.s*weight*l.n;r.h=k*weight*weight*outer(l.n,l.n);return r;
        } else {
            let e=x[1]-x[0];let f=x[3]-x[2];let n=cross(e,f);let n2=dot(n,n);
            if n2<1e-24{return r;}
            let w=x[0]-x[2];let h=dot(w,n)/sqrt(n2);d=abs(h);
            if d>=t.a.x{return r;}
            let ee=dot(e,e);let ff=dot(f,f);let ef=dot(e,f);let den=max(ee*ff-ef*ef,1e-25);
            let s=(ef*dot(f,w)-ff*dot(e,w))/den;let z=(ee*dot(f,w)-ef*dot(e,w))/den;
            let weights=vec4f(1-s,s,z-1,-z);gd=weights[local]*sign(h)*n/sqrt(n2);
            let q=n2/t.a.z;
            if q<1 {moll=q*(2-q);var derivative=vec3f(0);
                if local==0u {derivative=-2*cross(f,n);}if local==1u{derivative=2*cross(f,n);}
                if local==2u {derivative=-2*cross(n,e);}if local==3u{derivative=2*cross(n,e);}
                gm=2*(1-q)*derivative/t.a.z;
            }
        }
        let b=barrier(d,t.a.x,t.a.y);r.e=moll*b.x;r.g=moll*b.y*gd+b.x*gm;
        r.h=moll*b.z*outer(gd,gd); // SPD local approximation, exact gradient above.
    }
    return r;
}
// Line search needs energy only. Keep the same scalar expressions/guards as
// evaluate, without constructing gradients, bending Jacobians or Hessians.
fn energy_value(t:Term,v:u32,p:vec3f)->f32 {
    if t.info.x==15u {
        let delta=tack_offset(t,v,p,exact_tack(t,v,p)).d;
        return 0.5*t.b.x*dot(delta,delta);
    }
    var x:array<vec3f,4>;var local=4u;
    for(var j=0u;j<4u;j++){x[j]=point(t.ids[j],v,p);if j<t.info.y && t.ids[j]==v{local=j;}}
    if local==4u{return 0.0;}
    if t.info.x==0u {
        let e1=x[1]-x[0];let e2=x[2]-x[0];
        let w=t.a.y*e1+t.a.z*e2;let f=t.b.y*e1+t.b.z*e2;
        let ew=0.5*(dot(w,w)-1);let ef=0.5*(dot(f,f)-1);let shear=dot(w,f);
        let cz=select(t.c.z,body.squeeze,body.squeeze>=0.0);let aw=axial(ew,t.b.w,cz,t.c.w);let af=axial(ef,t.c.x,cz,t.c.w);
        return damping_scale(t)*t.a.w*body.stretch_scale*(aw.x+af.x+0.5*t.c.y*shear*shear);
    }
    if t.info.x==1u {
        let e=x[1]-x[0];let u=x[2]-x[0];let w=x[3]-x[0];
        let na=cross(e,u);let nb=cross(w,e);let la=length(na);let lb=length(nb);
        if min(la,lb)<1e-12 {return 1e30;}
        let a=na/la;let b=nb/lb;let d=a-b;
        let contact=chord_contact(local,x[0],x[1]).e;
        if t.a.y!=0.0 {
            let eh=e/length(e);
            return contact+damping_scale(t)*bend_weight(t)*(1-dot(a,b)*cos(t.a.y)-dot(cross(a,b),eh)*sin(t.a.y));
        }
        var bend=0.5*bend_weight(t)*dot(d,d);
        if body.bend_damping>0.0 {let dd=d-bend_start(t);bend+=0.5*bend_weight(t)*body.bend_damping*bitcast<f32>(config.inverse_dt)*dot(dd,dd);}
        return contact+damping_scale(t)*bend;
    }
    if t.info.x==2u {
        var d=t.c.w*x[0]-t.c.xyz;
        for(var j=1u;j<t.info.y;j++){d+=t.a[j]*(x[j]-x[0]);}
        return 0.5*t.b.x*dot(d,d);
    }
    if t.info.x==4u {
        let l=length(x[0]-x[1]);let stretch=max(l-t.a.x,0.0);
        return 0.5*t.a.y*stretch*stretch;
    }
    if t.info.x==3u {
        var u=-t.c.xyz;for(var j=0u;j<t.info.y;j++){u+=t.a[j]*x[j];}
        let n=t.b.xyz;let ut=u-n*dot(n,u);let y=length(ut);let eps=t.c.w;
        if y<eps {return t.b.w*(y*y/eps-y*y*y/(3*eps*eps)+eps/3);}
        return t.b.w*y;
    }
    if t.info.x==14u { // kind 14 (ours), as in evaluate
        let s=max(layer_gap(t,x).s,0.0);
        return 0.5*t.a.y*layer_scale()*s*s;
    }
    var d=0.0;var moll=1.0;
    if t.info.x==10u {
        let q=x[0]-x[1];d=length(q);
    } else if t.info.x==11u {
        let e=x[2]-x[1];let s=dot(x[0]-x[1],e)/max(dot(e,e),1e-20);let q=x[0]-x[1]-s*e;d=length(q);
    } else if t.info.x==12u {
        let e=x[2]-x[1];let f=x[3]-x[1];let n=normalize(cross(e,f));let h=dot(x[0]-x[1],n);d=abs(h);
    } else {
        let e=x[1]-x[0];let f=x[3]-x[2];let n=cross(e,f);let n2=dot(n,n);
        if n2<1e-24{return 0.0;}
        let w=x[0]-x[2];let h=dot(w,n)/sqrt(n2);d=abs(h);
        let q=n2/t.a.z;
        if q<1 {moll=q*(2-q);}
    }
    if d>=t.a.x{return 0.0;}
    return moll*barrier(d,t.a.x,t.a.y).x;
}
fn objective(v:u32,p:vec3f)->f32 {
    let q=p-targets[v].xyz;var e=0.5*targets[v].w*dot(q,q);
    for(var i=0u;i<incident_count(v);i++){e+=energy_value(terms[incident_at(v,i)],v,p);}return e;
}
// A virtual concatenation preserves the previous per-lane summation order.
// The static prefix stays resident; only contact/grab incidence is uploaded.
fn incident_count(v:u32)->u32 {let r=ranges[v];return r.y-r.x+r.w-r.z;}
fn incident_at(v:u32,i:u32)->u32 {
    let r=ranges[v];let rest=r.y-r.x;
    if i<rest {return incident[r.x+i];}
    return incident[r.z+i-rest];
}
// Adaptive initialization from the previous accepted acceleration. The inertia
// target still contains full gravity. Keep the ORIGINAL OGC balls and fixed pins.
@compute @workgroup_size(64)
fn predict(@builtin(global_invocation_id) id:vec3u) {
    let v=id.x;
    if v>=config.moving {return;}
    if positions[v].w>0.5 {return;}
    let ball=balls[v].center_radius;
    let d=balls[v].guess.xyz-ball.xyz;
    let scale=min(1.0,ball.w/max(length(d),1e-20));
    positions[v]=vec4f(ball.xyz+scale*d,positions[v].w);
}

// One 32-lane workgroup per vertex, rather than one serial invocation.
// Coloring still prevents all inter-group energy dependencies. Reductions are
// explicitly synchronized, portable to devices without subgroup extensions.
var<workgroup> energies:array<f32,32>;
var<workgroup> gradients:array<vec3f,32>;
var<workgroup> hessians:array<mat3x3f,32>;
var<workgroup> direction:vec3f;
var<workgroup> candidate:vec3f;
var<workgroup> initial_energy:f32;
var<workgroup> finished:u32;
fn assemble(v:u32,lane:u32) {
    let p=positions[v].xyz;
    var e=0.0;var g=vec3f(0);var h=mat3x3f();
    for(var i=lane;i<incident_count(v);i+=32u) {
        let a=evaluate(terms[incident_at(v,i)],v,p);e+=a.e;g+=a.g;h+=a.h;
    }
    if body.self_base!=0u {for(var k=lane;k<self_count(v);k+=32u){let a=self_eval(self_term(v,k),v,p);e+=a.e;g+=a.g;h+=a.h;}} // self contact
    if lane==0u {let q=p-targets[v].xyz;e+=0.5*targets[v].w*dot(q,q);g+=q*targets[v].w;h+=I*targets[v].w;}
    if lane==0u {let c=body_contact(p,balls[v].center_radius.xyz);e+=c.e;g+=c.g;h+=c.h;} // body field
    reduce_system(e,g,h,lane);
}
@compute @workgroup_size(32)
fn probe(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) lane:u32){
    let v=group.x;if v>=config.moving{return;}
    assemble(v,lane);
    var e=0.0;
    for(var i=lane;i<incident_count(v);i+=32u){e+=energy_value(terms[incident_at(v,i)],v,positions[v].xyz);}
    if lane==0u {let q=positions[v].xyz-targets[v].xyz;e+=0.5*targets[v].w*dot(q,q);}
    if lane==0u {e+=body_contact(positions[v].xyz,balls[v].center_radius.xyz).e;} // body field
    e+=self_energy(v,positions[v].xyz,lane); // self contact
    reduce_energy(e,lane);
    if lane==0u {probes[v]=vec4f(gradients[0],energies[0]);}
}
@compute @workgroup_size(32)
fn iterate(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) lane:u32){
    if group.x>=config.count{return;}let v=order[config.offset+group.x];let old=positions[v].xyz;
    assemble(v,lane);
    if lane==0u {
        let h=hessians[0];let g=gradients[0];
        let a=cross(h[1],h[2]);let b=cross(h[2],h[0]);let c=cross(h[0],h[1]);let det=dot(h[0],a);
        finished=select(0u,1u,det<=1e-20 || positions[v].w>0.5);
        direction=-vec3f(dot(a,g),dot(b,g),dot(c,g))/max(det,1e-20);
        initial_energy=energies[0];
    }
    if workgroupUniformLoad(&finished)!=0u {return;}
    var alpha=1.0;
    for(var attempt=0u;attempt<8u;attempt++) {
        if lane==0u {
            let ball=balls[v].center_radius;
            candidate=old+alpha*direction;let d=candidate-ball.xyz;let len=length(d);
            if len>ball.w {candidate=ball.xyz+d*(ball.w/max(len,1e-20));}
        }
        workgroupBarrier();
        var e=0.0;
        for(var i=lane;i<incident_count(v);i+=32u){e+=energy_value(terms[incident_at(v,i)],v,candidate);}
        if lane==0u {let q=candidate-targets[v].xyz;e+=0.5*targets[v].w*dot(q,q);}
        if lane==0u {e+=body_contact(candidate,balls[v].center_radius.xyz).e;} // body field
        e+=self_energy(v,candidate,lane); // self contact
        reduce_energy(e,lane);
        if lane==0u && energies[0]<=initial_energy+1e-9 && energies[0]<1e25 {
            positions[v]=vec4f(candidate,positions[v].w);finished=1u;
        }
        if workgroupUniformLoad(&finished)!=0u {break;}
        alpha*=0.5;
    }
}
