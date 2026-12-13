// Own code (not from FashionCraft): finds cloth-against-cloth pairs once per step, at the step
// start, and writes them as kind-15 terms into each vertex's SELF_SLOTS slots (see vbd.wgsl,
// `self contact`). Every vertex keeps the SELF_SLOTS nearest triangles closer than `query`, except
// triangles with a corner among its own neighbours (`near`: closer than `selfExclude` along the
// cloth, seams and joins at length 0). The side a pair keeps is the one it had when first found; a pair found again
// keeps its old side, so a point that slipped through is pushed back, not on.
// After the slots, `scatter` lists for every vertex the slots where it is a triangle's corner
// (2 terms per vertex read as 40 words: count, then up to SELF_CORNERS slot indices), so the
// corners take the reaction. Brute force over all triangles when `find.grid` is 0. With a grid
// (1): every few steps `grid_clear`, `grid_count`, `grid_scan`, `grid_fill` sort the triangles into
// hashed cells, each into every cell its box grown by `reach` touches, and `grid_gather` keeps for
// each vertex the SELF_CANDIDATES nearest triangles of its own cell closer than `reach`; between
// rebuilds `find_pairs` looks only at that list.
struct Term { ids:vec4u, info:vec4u, a:vec4f, b:vec4f, c:vec4f }
struct Find { n:u32, tris:u32, base:u32, grid:u32, gap:f32, stiffness:f32, query:f32, mu:f32, cell:f32, reach:f32, cells:u32, cap:u32 }
const SELF_SLOTS=8u;
const SELF_CORNERS=39u;
const SELF_CANDIDATES=24u;
const NONE=0xffffffffu;
@group(0) @binding(0) var<storage,read> positions:array<vec4f>;
@group(0) @binding(1) var<storage,read_write> terms:array<Term>;
@group(0) @binding(1) var<storage,read_write> words:array<atomic<u32>>; // the same buffer, for `scatter`
@group(0) @binding(2) var<storage,read> tris:array<vec4u>;
@group(0) @binding(3) var<storage,read> near:array<u32>; // n+1 offsets, then the lists
@group(0) @binding(4) var<uniform> find:Find;
// counting sort of the triangles by cell: counts (cells), starts (cells+1), cursors (cells), then
// up to `cap` triangle ids in cell order, then the count of those that did not fit
@group(0) @binding(5) var<storage,read_write> grid:array<atomic<u32>>;
@group(0) @binding(6) var<storage,read_write> candidates:array<u32>; // SELF_CANDIDATES per vertex
var<workgroup> sums:array<u32,256>;

fn cell_of(p:vec3f)->vec3i {return vec3i(floor(p/find.cell));}
fn hash(c:vec3i)->u32 {
    let h=(u32(c.x)*73856093u)^(u32(c.y)*19349663u)^(u32(c.z)*83492791u);
    return h%find.cells;
}
// the cells of a triangle's box grown by `reach`, at most 16 a side
fn box_of(t:u32)->array<vec3i,2> {
    let f=tris[t];let a=positions[f.x].xyz;let b=positions[f.y].xyz;let c=positions[f.z].xyz;
    let lo=cell_of(min(a,min(b,c))-vec3f(find.reach));
    return array<vec3i,2>(lo,min(cell_of(max(a,max(b,c))+vec3f(find.reach)),lo+vec3i(15)));
}
@compute @workgroup_size(64)
fn grid_clear(@builtin(global_invocation_id) id:vec3u) {
    if id.x<find.cells {atomicStore(&grid[id.x],0u);}
    if id.x==0u {atomicStore(&grid[3u*find.cells+1u+find.cap],0u);}
}
@compute @workgroup_size(64)
fn grid_count(@builtin(global_invocation_id) id:vec3u) {
    if id.x>=find.tris {return;}
    let box=box_of(id.x);
    for(var x=box[0].x;x<=box[1].x;x++){for(var y=box[0].y;y<=box[1].y;y++){for(var z=box[0].z;z<=box[1].z;z++){
        atomicAdd(&grid[hash(vec3i(x,y,z))],1u);
    }}}
}
// one workgroup: starts = exclusive sums of counts, cursors = starts
@compute @workgroup_size(256)
fn grid_scan(@builtin(local_invocation_index) i:u32) {
    let chunk=(find.cells+255u)/256u;let lo=min(i*chunk,find.cells);let hi=min(lo+chunk,find.cells);
    var sum=0u;for(var c=lo;c<hi;c++){sum+=atomicLoad(&grid[c]);}
    sums[i]=sum;workgroupBarrier();
    if i==0u {var run=0u;for(var k=0u;k<256u;k++){let s=sums[k];sums[k]=run;run+=s;}}
    workgroupBarrier();
    var run=sums[i];
    for(var c=lo;c<hi;c++){
        atomicStore(&grid[find.cells+c],run);atomicStore(&grid[2u*find.cells+1u+c],run);run+=atomicLoad(&grid[c]);
    }
    if i==255u {atomicStore(&grid[2u*find.cells],run);}
}
@compute @workgroup_size(64)
fn grid_fill(@builtin(global_invocation_id) id:vec3u) {
    if id.x>=find.tris {return;}
    let box=box_of(id.x);
    for(var x=box[0].x;x<=box[1].x;x++){for(var y=box[0].y;y<=box[1].y;y++){for(var z=box[0].z;z<=box[1].z;z++){
        let at=atomicAdd(&grid[2u*find.cells+1u+hash(vec3i(x,y,z))],1u);
        if at<find.cap {atomicStore(&grid[3u*find.cells+1u+at],id.x);} else {atomicAdd(&grid[3u*find.cells+1u+find.cap],1u);}
    }}}
}
@compute @workgroup_size(64)
fn grid_gather(@builtin(global_invocation_id) id:vec3u) {
    let v=id.x;if v>=find.n {return;}
    var best:array<f32,SELF_CANDIDATES>;var which:array<u32,SELF_CANDIDATES>;
    for(var k=0u;k<SELF_CANDIDATES;k++){best[k]=1e30;which[k]=NONE;}
    let p=positions[v].xyz;
    if positions[v].w<=0.5 {
        let h=hash(cell_of(p));
        let r2=find.reach*find.reach;
        let to=min(atomicLoad(&grid[find.cells+h+1u]),find.cap);
        for(var i=atomicLoad(&grid[find.cells+h]);i<to;i++){
            let t=atomicLoad(&grid[3u*find.cells+1u+i]);
            let f=tris[t];
            let a=positions[f.x].xyz;let b=positions[f.y].xyz;let c=positions[f.z].xyz;
            let low=min(a,min(b,c))-vec3f(find.reach);let high=max(a,max(b,c))+vec3f(find.reach);
            if any(p<low) || any(p>high) {continue;}
            let w=closest(p,a,b,c);let o=p-(a+w.x*(b-a)+w.y*(c-a));let d=dot(o,o);
            if d>=r2 || d>=best[SELF_CANDIDATES-1u] {continue;}
            if is_near(v,f.x) || is_near(v,f.y) || is_near(v,f.z) {continue;}
            var k=SELF_CANDIDATES-1u;
            while k>0u && best[k-1u]>d {k--;}
            // two cells of one box may share a hash: the second copy lands right after the first
            if k>0u && which[k-1u]==t {continue;}
            for(var j=SELF_CANDIDATES-1u;j>k;j--){best[j]=best[j-1u];which[j]=which[j-1u];}
            best[k]=d;which[k]=t;
        }
    }
    for(var k=0u;k<SELF_CANDIDATES;k++){candidates[v*SELF_CANDIDATES+k]=which[k];}
}

fn is_near(v:u32,w:u32)->bool {
    if v==w {return true;}
    var lo=near[v];var hi=near[v+1u]; // sorted by id
    while lo<hi {let mid=(lo+hi)/2u;let m=near[mid];if m==w {return true;} if m<w {lo=mid+1u;} else {hi=mid;}}
    return false;
}
// Weights (b, c) of the triangle point closest to p, as p ~ a + b (q-a) + c (r-a) (Ericson 5.1.5).
fn closest(p:vec3f,a:vec3f,q:vec3f,r:vec3f)->vec2f {
    let ab=q-a;let ac=r-a;let ap=p-a;
    let d1=dot(ab,ap);let d2=dot(ac,ap);if d1<=0.0 && d2<=0.0 {return vec2f(0,0);}
    let bp=p-q;let d3=dot(ab,bp);let d4=dot(ac,bp);if d3>=0.0 && d4<=d3 {return vec2f(1,0);}
    let vc=d1*d4-d3*d2;if vc<=0.0 && d1>=0.0 && d3<=0.0 {return vec2f(d1/(d1-d3),0);}
    let cp=p-r;let d5=dot(ab,cp);let d6=dot(ac,cp);if d6>=0.0 && d5<=d6 {return vec2f(0,1);}
    let vb=d5*d2-d1*d6;if vb<=0.0 && d2>=0.0 && d6<=0.0 {return vec2f(0,d2/(d2-d6));}
    let va=d3*d6-d5*d4;if va<=0.0 && (d4-d3)>=0.0 && (d5-d6)>=0.0 {let w=(d4-d3)/((d4-d3)+(d5-d6));return vec2f(1.0-w,w);}
    let den=1.0/(va+vb+vc);return vec2f(vb*den,vc*den);
}

@compute @workgroup_size(64)
fn find_pairs(@builtin(global_invocation_id) id:vec3u) {
    let v=id.x;if v>=find.n {return;}
    let slot=find.base+v*SELF_SLOTS;
    terms[find.base+find.n*SELF_SLOTS+2u*v].ids.x=0u; // no corner refs yet
    // the sides of last step's pairs
    var was:array<vec4u,SELF_SLOTS>;var side:array<f32,SELF_SLOTS>;
    for(var k=0u;k<SELF_SLOTS;k++){let t=terms[slot+k];was[k]=vec4u(t.ids.yzw,t.info.y);side[k]=t.b.w;}
    var best:array<f32,SELF_SLOTS>;var which:array<u32,SELF_SLOTS>;
    for(var k=0u;k<SELF_SLOTS;k++){best[k]=1e30;which[k]=0xffffffffu;}
    let p=positions[v].xyz;
    if positions[v].w<=0.5 {
        let q2=find.query*find.query;
        let count=select(find.tris,SELF_CANDIDATES,find.grid==1u);
        for(var i=0u;i<count;i++){
            var t=i;
            if find.grid==1u {t=candidates[v*SELF_CANDIDATES+i];if t==NONE {break;}}
            let f=tris[t];
            let a=positions[f.x].xyz;let b=positions[f.y].xyz;let c=positions[f.z].xyz;
            let low=min(a,min(b,c))-vec3f(find.query);let high=max(a,max(b,c))+vec3f(find.query);
            if any(p<low) || any(p>high) {continue;}
            let w=closest(p,a,b,c);let o=p-(a+w.x*(b-a)+w.y*(c-a));let d=dot(o,o);
            if d>=q2 || d>=best[SELF_SLOTS-1u] {continue;}
            if find.grid==0u && (is_near(v,f.x) || is_near(v,f.y) || is_near(v,f.z)) {continue;}
            var k=SELF_SLOTS-1u;
            while k>0u && best[k-1u]>d {best[k]=best[k-1u];which[k]=which[k-1u];k--;}
            best[k]=d;which[k]=t;
        }
    }
    for(var k=0u;k<SELF_SLOTS;k++){
        var term=Term(vec4u(v,0,0,0),vec4u(15u,0u,0u,0u),vec4f(0),vec4f(0),vec4f(0));
        if which[k]!=0xffffffffu {
            let f=tris[which[k]];
            let a=positions[f.x].xyz;let b=positions[f.y].xyz;let c=positions[f.z].xyz;
            let normal=normalize(cross(b-a,c-a));
            var s=select(-1.0,1.0,dot(p-a,normal)>=0.0);
            for(var j=0u;j<SELF_SLOTS;j++){if was[j].w==1u && all(was[j].xyz==f.xyz) {s=side[j];}}
            let w=closest(p,a,b,c);let m=a+w.x*(b-a)+w.y*(c-a);
            // normal force at the step start, as the term measures it on the triangle's face
            let push=max(find.gap-s*dot(p-a,normal),0.0);
            term.ids=vec4u(v,f.x,f.y,f.z);term.info=vec4u(15u,1u,0u,0u);
            term.a=vec4f(find.gap,find.stiffness,find.mu*find.stiffness*push,0.0);
            term.b=vec4f(1.0,w.x,w.y,s);term.c=vec4f(p-m,0.0);
        }
        terms[slot+k]=term;
    }
}

// After find_pairs: every used slot adds itself to the corner lists of its triangle's corners.
@compute @workgroup_size(64)
fn scatter(@builtin(global_invocation_id) id:vec3u) {
    let v=id.x;if v>=find.n {return;}
    for(var k=0u;k<SELF_SLOTS;k++){
        let slot=find.base+v*SELF_SLOTS+k;
        if atomicLoad(&words[20u*slot+5u])==0u {continue;}
        for(var j=1u;j<4u;j++){
            let c=atomicLoad(&words[20u*slot+j]);
            let list=20u*(find.base+find.n*SELF_SLOTS+2u*c);
            let at=atomicAdd(&words[list],1u);
            if at<SELF_CORNERS {atomicStore(&words[list+1u+at],slot);}
        }
    }
}
