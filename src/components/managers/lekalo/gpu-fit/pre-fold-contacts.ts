import type { SceneFoldLine } from './fold-terms';

// The energy-only path and the local solve use the same material law.
export function compressionResistance(shader: string) {
  const marker = '    return vec3f(0.5*k*(c*s*s+';
  const axial = 'fn axial(s:f32,k:f32,c:f32,delta:f32)';
  const warp = 'axial(ew,t.b.w,cz,t.c.w)';
  const weft = 'axial(ef,t.c.x,cz,t.c.w)';
  if (
    shader.split(marker).length !== 2 ||
    shader.split(axial).length !== 2 ||
    shader.split(warp).length !== 3 ||
    shader.split(weft).length !== 3
  )
    throw Error('Missing axial cloth energy');
  return shader
    .replace(axial, 'fn axial(s:f32,k:f32,c:f32,delta:f32,stretch2:f32)')
    .replace(
      marker,
      `    // For Green strain s=(stretch^2-1)/2 the compressive part
    // k*c*s^2/2 loses its restoring force as stretch approaches zero.
    // Continue at the force maximum (stretch^2=1/3). Below it the
    // force magnitude follows (r + 1/r)/2 of the maximum, where r is
    // stretch relative to that turning point. Value, slope and curvature
    // match there. Keep the smoothed tensile part unchanged.
    if s < -1.0/3.0 && c>0.0 {
        let x=3.0*stretch2;
        if x<=0.0 {return vec3f(1e30,-1e25,1e30);}
        let base=vec3f((3.0-x-log(x))/36.0,-(1.0+1.0/x)/6.0,1.0/(x*x));
        let tensile=vec3f(0.5*positive*positive,positive*first,first*first+positive*second);
        return k*(c*base+(1.0-c)*tensile);
    }
` + marker,
    )
    .replaceAll(warp, 'axial(ew,t.b.w,cz,t.c.w,dot(w,w))')
    .replaceAll(weft, 'axial(ef,t.c.x,cz,t.c.w,dot(f,f))');
}

type LayerPair = { a: readonly string[]; b: readonly string[] };

type Panel = { id: string; vertexStart: number; vertexCount: number };

// While seams travel, previously unrelated panels can approach from the
// wrong side. Only guard folds and pairs of layers already laid in place.
// Once the closing terms are released, use the normal whole-scene search.
export function sewingContacts(
  source: string,
  panels: readonly Panel[],
  lines: readonly SceneFoldLine[],
  closingTerm: number,
  layers: readonly LayerPair[] = [],
) {
  for (const { a, b } of layers) {
    if (!a?.length || !b?.length) throw Error('missing sewing layer');
    for (const id of [...a, ...b]) {
      if (!panels.some((panel) => panel.id === id)) throw Error('missing sewing panel ' + id);
      if (a.includes(id) && b.includes(id))
        throw Error('same panel on both sides of sewing layer ' + id);
    }
  }
  const groups: Set<string>[] = [];
  for (const line of lines) {
    if (!line.preFold || !line.angle) continue;
    const group = new Set(line.panels);
    for (let i = groups.length - 1; i >= 0; i--) {
      const current = groups[i]!;
      if (!line.panels.some((id) => current.has(id))) continue;
      for (const id of current) group.add(id);
      groups.splice(i, 1);
    }
    groups.push(group);
  }
  const spans = panels.flatMap(({ id, vertexStart, vertexCount }) => {
    const g = groups.findIndex((group) => group.has(id));
    return g < 0
      ? []
      : [`if v>=${vertexStart}u && v<${vertexStart + vertexCount}u {return ${g + 1}u;}`];
  });
  const point = 'fn is_near(v:u32,w:u32)->bool {';
  if ((!spans.length && !layers.length) || !source.includes(point))
    throw Error('missing sewing contact ranges');
  // Different pockets can share a host. Store direct connections only.
  // Connecting A to B and B to C must not create A to C contacts.
  const ranges = panels.flatMap(({ id, vertexStart, vertexCount }) => {
    const others = new Set(
      layers.flatMap(({ a, b }) => (a.includes(id) ? b : b.includes(id) ? a : [])),
    );
    if (!others.size) return [];
    const tests = panels
      .filter((p) => others.has(p.id))
      .map((p) => `(w>=${p.vertexStart}u && w<${p.vertexStart + p.vertexCount}u)`);
    if (tests.length !== others.size) throw Error('missing opposite layer for ' + id);
    return [
      `if v>=${vertexStart}u && v<${vertexStart + vertexCount}u {return ${tests.join(' || ')};}`,
    ];
  });
  const switchOn = layers.length ? 'find.sewing!=0u' : `terms[${closingTerm}u].info.y!=0u`;
  if (layers.length) {
    source = replaceOnce(source, 'cells:u32, cap:u32 }', 'cells:u32, cap:u32, sewing:u32 }');
  }
  // Preserve the original shader exactly on a project with folds alone.
  const pairFunction = layers.length
    ? `fn sewing_pair(v:u32,w:u32)->bool {
  ${ranges.join('\n  ')}
  return false;
}
`
    : '';
  const skip = layers.length
    ? '!sewing_pair(v,w) && (group_id==0u || group_id!=sewing_group(w))'
    : 'group_id==0u || group_id!=sewing_group(w)';
  // Specialize the shared shader's neighbourhood test for this mesh. Both
  // grid and exhaustive searches use it, before filling any candidate slots.
  return source.replace(
    point,
    `
${pairFunction}fn sewing_group(v:u32)->u32 {
  ${spans.join('\n  ')}
  return 0u;
}
${point}
    if ${switchOn} {
        let group_id=sewing_group(v);
        if ${skip} {return true;}
    }`,
  );
}

// Self contacts appear after the material graph has been coloured. Two
// vertices in one dispatch can therefore touch. In that case consult the
// immutable position at the start of this sweep, never a concurrent writer.
export function contactOrder(order: Uint32Array, count: number) {
  const full = new Uint32Array(2 * count).fill(0xffffffff);
  full.set(order);
  for (const [i, v] of order.entries()) full[count + v] = i;
  return full;
}

function replaceOnce(shader: string, marker: string, replacement: string) {
  if (shader.split(marker).length !== 2) throw Error('missing contact shader section');
  return shader.replace(marker, replacement);
}

// One copy dispatch precedes the real colours on every sweep. It
// stores only position data in the existing diagnostics scratch buffer.
// The order buffer's second half starts beyond every real colour.
const LANES = 32; // workgroup_size of iterate in the packaged shader
export function snapshotRange(count: number) {
  return { offset: count, count: Math.ceil(count / LANES) };
}

// During a stationary sweep there is no prediction displacement. Each
// line search moves one corner, so both normals and the signed volume of
// the hinge are affine in the trial distance. At a volume zero, opposite
// normals mean the faces lie over one another. Keep a flattening move.
export function settledContacts(shader: string) {
  const marker = 'let contact=chord_contact(local,x[0],x[1]).e;';
  return replaceOnce(
    shader,
    marker,
    `
        if t.a.y==0.0 {
            var was=x;
            was[local]=positions[v].xyz;
            let oldEdge=was[1]-was[0];
            let oldSide=was[3]-was[0];
            let oldA=cross(oldEdge,was[2]-was[0]);
            let oldB=cross(oldSide,oldEdge);
            let startVolume=dot(oldA,oldSide);
            let endVolume=dot(na,w);
            if (startVolume>0.0 && endVolume<=0.0) || (startVolume<0.0 && endVolume>=0.0) {
                let fraction=startVolume/(startVolume-endVolume);
                if dot(mix(oldA,na,fraction),mix(oldB,nb,fraction))<=0.0 {return 1e30;}
            }
        }
        ${marker}`,
  );
}

// A quiet solve can stop with a nonzero residual r at each vertex.
// During a grab project the gradient onto the segment [0,r] in the
// local inverse Hessian metric. Only the remainder drives a step.
// A changed load opposite to r gets the full unconstrained step.
// Keep the original energy test, in particular on opening a contact.
export function restSweep(source: string) {
  const marker = '        initial_energy=energies[0];';
  const sweep = replaceOnce(
    source,
    marker,
    `
        let r=probes[config.moving+v].xyz;
        let adjR=vec3f(dot(a,r),dot(b,r),dot(c,r));
        let normR=dot(r,adjR);
        if normR>0.0 {
            let adjG=vec3f(dot(a,g),dot(b,g),dot(c,g));
            let share=clamp(dot(r,adjG)/normR,0.0,1.0);
            let load=g-share*r;
            direction=-vec3f(dot(a,load),dot(b,load),dot(c,load))/max(det,1e-20);
        }
        ${marker}`,
  );
  // The snapshot at the start of each sweep uses the first n slots.
  // This dispatch reads all positions in place, before adding any grip.
  return (
    sweep +
    `
@compute @workgroup_size(32)
fn remember_rest(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) lane:u32){
    let v=group.x;
    if v>=config.moving {return;}
    assemble(v,lane);
    if lane==0u {probes[config.moving+v]=vec4f(gradients[0],0.0);}
}
`
  );
}

// Once a quiet drape is disturbed, do not spend a fixed amount
// of extra energy on every vertex far from the grip. Allow a zero
// step so unperturbed vertices still leave the search immediately.
export function gripSweep(source: string) {
  const ordinary = 'energies[0]<=initial_energy+1e-9';
  const adaptive = 'energies[0]<=initial_energy+slack';
  const sweep = replaceOnce(
    restSweep(source),
    source.includes(adaptive) ? adaptive : ordinary,
    'energies[0]<=initial_energy',
  );
  // The projected direction minimises the local quadratic plus
  // max(0, -r·dx), the work against the resting load segment [0,r].
  // Test that same work on the actual (clipped and rounded) step.
  // Subtract energies first so small work cannot round away.
  const test = 'energies[0]<1e25';
  return replaceOnce(
    sweep,
    test,
    test + ' && initial_energy-energies[0]>=dot(probes[config.moving+v].xyz,old-candidate)',
  );
}

export function contactPositions(shader: string) {
  // A temporary grip on two folded plies resists pulling away from
  // its material point. Its partner still enforces the oriented gap.
  const layer = 'fn layer_gap(t:Term,x:array<vec3f,4>)->Layer {';
  shader = replaceOnce(
    shader,
    layer,
    layer +
      `
    if t.info.x==14u && t.info.w==1u {
        // Two sliding segments. The oriented normal is inherited
        // from the two faces at detection. Release outside either end.
        let empty=Layer(0.0,vec3f(0),vec4f(0));
        let e=x[1]-x[0];let f=x[3]-x[2];let d=x[2]-x[0];
        let axis=cross(e,f);let den=dot(t.c.xyz,axis);
        if den==0.0 {return empty;}
        let u=dot(t.c.xyz,cross(d,f))/den;
        let v=dot(t.c.xyz,cross(d,e))/den;
        if u<0.0 || u>1.0 || v<0.0 || v>1.0 {return empty;}
        let n=normalize(axis)*sign(den);
        return Layer(t.a.x+dot(d,n),n,vec4f(1.0-u,u,v-1.0,-v));
    }
    if t.info.x==14u && t.a.x<0.0 && t.b.x<0.0 {
        let w = vec4f(1, t.b.y + t.b.z - 1, -t.b.y, -t.b.z);
        let delta = (x[0]-x[1]) - t.b.y*(x[2]-x[1]) - t.b.z*(x[3]-x[1]);
        let span = length(delta);
        return Layer(span+t.a.x, -delta/max(span,1e-20), w);
    }`,
  );
  const marker = 'if group.x>=config.count{return;}let v=order[config.offset+group.x];';
  // A fastening spans the clearance of the two cloth mid-surfaces.
  // Its tension vanishes inside the gap. Seams and mouse grabs retain
  // the original quadratic term (b.y = 0). Match the line search energy.
  shader = replaceOnce(
    shader,
    'r.e=0.5*t.b.x*dot(d,d);r.g=t.b.x*weight*d;r.h=I*(t.b.x*weight*weight);',
    `
        if t.b.y > 0.0 {
            let len=length(d);
            if len>t.b.y {
                let stretch=len-t.b.y;
                let axis=d/len;
                let along=outer(axis,axis);
                r.e=0.5*t.b.x*stretch*stretch;
                r.g=t.b.x*weight*stretch*axis;
                r.h=(t.b.x*weight*weight)*(along+(stretch/len)*(I-along));
            }
        } else {
            r.e=0.5*t.b.x*dot(d,d);r.g=t.b.x*weight*d;r.h=I*(t.b.x*weight*weight);
        }`,
  );
  shader = replaceOnce(
    shader,
    'return 0.5*t.b.x*dot(d,d);',
    `
        if t.b.y > 0.0 {
            let stretch=max(length(d)-t.b.y,0.0);
            return 0.5*t.b.x*stretch*stretch;
        }
        return 0.5*t.b.x*dot(d,d);`,
  );
  const sweep = replaceOnce(
    shader,
    marker,
    `
    if config.offset == config.moving {
        let copyIndex = group.x * ${LANES}u + lane;
        if copyIndex < config.moving {
            probes[copyIndex] = positions[copyIndex];
        }
        return;
    }
    ${marker}`,
  );
  return replaceOnce(
    sweep,
    'x[j]=positions[t.ids[j]].xyz;',
    `
            let other = t.ids[j];
            let run = order[config.moving + other];
            if run >= config.offset && run < config.offset + config.count {
                x[j] = probes[other].xyz;
            } else {
                x[j] = positions[other].xyz;
            }`,
  );
}

// When a sewn corner pierces a face, all plies at the very same
// stitch must approach that face from the same material side. Never
// propagate along an edge or across an entire panel.
export function crossingSides(
  shader: string,
  corners: readonly { outerVertex: number; lowerTriangle: readonly number[]; side: number }[],
  seams: readonly (readonly [number, number])[],
) {
  if (!corners.length) return shader;
  const linked = new Map<number, Set<number>>();
  for (const [a, b] of seams) {
    if (!linked.has(a)) linked.set(a, new Set());
    if (!linked.has(b)) linked.set(b, new Set());
    linked.get(a)!.add(b);
    linked.get(b)!.add(a);
  }
  const guards = corners.map(({ outerVertex, lowerTriangle, side }) => {
    const stitch = new Set([outerVertex]);
    for (const v of stitch) for (const w of linked.get(v) ?? []) stitch.add(w);
    if (lowerTriangle.some((v) => stitch.has(v))) return '';
    const match = [...stitch].map((v) => 'v==' + v + 'u').join(' || ');
    const face = lowerTriangle.map((v) => v + 'u').join(',');
    return 'if (' + match + ') && all(f.xyz==vec3u(' + face + ')) {s = ' + Math.sign(side) + '.0;}';
  });
  const marker = 'let w=closest(p,a,b,c);let m=a+w.x*(b-a)+w.y*(c-a);';
  return replaceOnce(shader, marker, guards.join('\n            ') + '\n            ' + marker);
}

// The grid is filled by parallel invocations. Break ties by triangle
// number. Keep reaction terms in a stable order too: an atomic insertion
// carries the smaller slot down until it finds an empty cell. Zero is
// reserved because all self slots follow material terms and grab slots.
export function orderedContacts(shader: string) {
  for (const [size, radius] of [
    ['SELF_CANDIDATES', 'r2'],
    ['SELF_SLOTS', 'q2'],
  ]) {
    const end = size + '-1u';
    shader = replaceOnce(
      shader,
      'if d>=' + radius + ' || d>=best[' + end + ']',
      'if d>=' +
        radius +
        ' || d>best[' +
        end +
        '] || (d==best[' +
        end +
        '] && t>=which[' +
        end +
        '])',
    );
  }
  shader = shader.replaceAll(
    'while k>0u && best[k-1u]>d',
    'while k>0u && (best[k-1u]>d || (best[k-1u]==d && which[k-1u]>t))',
  );
  shader = replaceOnce(
    shader,
    'terms[find.base+find.n*SELF_SLOTS+2u*v].ids.x=0u;',
    `
    let head = find.base + find.n * SELF_SLOTS + 2u * v;
    let blank = Term(vec4u(0),vec4u(0),vec4f(0),vec4f(0),vec4f(0));
    terms[head] = blank;
    terms[head + 1u] = blank;`,
  );
  // Match layer_gap: friction needs actual support, not proximity to
  // a triangle's infinite plane. Use the closest point at its boundary.
  shader = replaceOnce(
    shader,
    'let push=max(find.gap-s*dot(p-a,normal),0.0);',
    `
            let faceDistance = s * dot(p-a, normal);
            let edge = w.x<=0.0 || w.y<=0.0 || w.x+w.y>=1.0;
            let edgeDistance = select(find.gap, distance(p,m), faceDistance>0.0);
            let push = max(find.gap-select(faceDistance,edgeDistance,edge),0.0);`,
  );
  return replaceOnce(
    shader,
    `let at=atomicAdd(&words[list],1u);
            if at<SELF_CORNERS {atomicStore(&words[list+1u+at],slot);}`,
    `
            atomicAdd(&words[list],1u);
            var pending = slot;
            for (var i=0u; i<SELF_CORNERS; i++) {
                let prior = atomicMax(&words[list+1u+i], pending);
                if prior==0u {break;}
                pending = min(pending,prior);
            }`,
  );
}
