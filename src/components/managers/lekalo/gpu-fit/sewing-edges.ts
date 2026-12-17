type Panel = { id: string; vertexStart: number; vertexCount: number };
type LayerPair = { a: readonly string[]; b: readonly string[] };

// Append this table after the existing CSR lists of excluded neighbours.
// The start of this table is the final CSR offset. Keep each undirected
// edge just once, and only on the first surface of a confirmed pair.
export function sewingEdges(
  n: number,
  triangles: ArrayLike<number>,
  panels: readonly Panel[],
  pairs: readonly LayerPair[],
) {
  const sources = new Set(pairs.flatMap((pair) => pair.a));
  const rows = new Map<number, Set<number>>();
  for (const { id, vertexStart, vertexCount } of panels) {
    if (!sources.has(id)) continue;
    for (let i = vertexStart; i < vertexStart + vertexCount; i++) rows.set(i, new Set());
  }
  for (let i = 0; i < triangles.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = triangles[i + j]!,
        b = triangles[i + ((j + 1) % 3)]!;
      if (a === b) continue;
      rows.get(Math.min(a, b))?.add(Math.max(a, b));
    }
  }
  const offsets = [n + 1],
    links: number[] = [];
  for (let i = 0; i < n; i++) {
    const row = rows.get(i);
    if (row) links.push(...[...row].sort((a, b) => a - b));
    offsets.push(n + 1 + links.length);
  }
  return Uint32Array.from([...offsets, ...links]);
}

// This extra normal contact permits sliding on both sides of seam closure. Store the two
// closest material points as weights with opposite signs. The gradient
// acts on all four endpoints and the weights sum to zero. A normal held
// for one step keeps the distance signed throughout the local sweeps.
export function edgeResponse(source: string) {
  const mark = 'let l=layer_gap(t,x);';
  const start = source.indexOf('fn self_eval(');
  const at = source.indexOf(mark, start);
  if (start < 0 || at < 0) throw Error('missing contact response');
  return (
    source.slice(0, at) +
    `
    if t.info.y==2u {
        let w=t.b[local];
        let offset=t.b.x*x[0]+t.b.y*x[1]+t.b.z*x[2]+t.b.w*x[3];
        let depth=t.a.x-dot(offset,t.c.xyz);
        if depth>0.0 {
            r.e=0.5*t.a.y*depth*depth;
            r.g=-t.a.y*depth*w*t.c.xyz;
            r.h=t.a.y*w*w*outer(t.c.xyz,t.c.xyz);
        }
        return r;
    }
    ` +
    source.slice(at)
  );
}

export function edgeSearch(source: string) {
  const start = '@compute @workgroup_size(64)\nfn find_pairs(';
  const store = 'terms[slot+k]=term;';
  if (
    !source.includes(start) ||
    !source.includes(store + '\n    }') ||
    !source.includes('fn sewing_pair(')
  )
    throw Error('missing sewing pair search');
  return source.replace(start, edgeFunctions + start).replace(
    store + '\n    }',
    store +
      `
    }
    if find.grid!=0u && find.reach>find.gap && near[find.n]<arrayLength(&near) {
        let base=near[find.n];
        var k=SELF_SLOTS;
        for(var i=near[base+v];i<near[base+v+1u];i++) {
            if k==0u || best[k-1u]<find.gap*find.gap {break;}
            let edge=closest_edge(v,near[base+i]);
            if edge.info.y!=0u {
                k--;
                terms[slot+k]=edge;
            }
        }
    }`,
  );
}

const edgeFunctions = `
// A midpoint sample covers its subsegment because the triangle boxes
// include reach on each side. Split long edges until half the subsegment
// plus the contact gap fits inside that margin.
fn closest_edge(v:u32,u:u32)->Term {
    var result=Term(vec4u(0),vec4u(0),vec4f(0),vec4f(0),vec4f(0));
    let p=positions[v].xyz;
    let q=positions[u].xyz;
    let e=q-p;
    let width=2.0*(find.reach-find.gap);
    let count=u32(ceil(length(e)/width));
    let lo=min(p,q)-vec3f(find.gap);
    let hi=max(p,q)+vec3f(find.gap);
    var best=find.gap*find.gap;
    var prev=NONE;
    for(var r=0u;r<count;r++) {
        let h=hash(cell_of(p+e*((f32(r)+0.5)/f32(count))));
        if h==prev {continue;}
        prev=h;
        let stop=min(atomicLoad(&grid[find.cells+h+1u]),find.cap);
        for(var i=atomicLoad(&grid[find.cells+h]);i<stop;i++){
            let face=tris[atomicLoad(&grid[3u*find.cells+1u+i])];
            if !sewing_pair(v,face.x) {continue;}
            for(var j=0u;j<3u;j++){
                let x=min(face[j],face[(j+1u)%3u]);
                let y=max(face[j],face[(j+1u)%3u]);
                let a=positions[x].xyz;
                let b=positions[y].xyz;
                if any(min(a,b)>hi) || any(max(a,b)<lo) {continue;}
                let f=b-a;
                let normal=cross(e,f);
                let den=dot(normal,normal);
                if !(den>0.0) {continue;}
                let d=a-p;
                let s=dot(cross(d,f),normal)/den;
                let t=dot(cross(d,e),normal)/den;
                // The existing point-triangle search owns both endpoints.
                if !(s>0.0 && s<1.0 && t>0.0 && t<1.0) {continue;}
                let offsetN=dot(p-a,normal);
                let dist=offsetN*offsetN/den;
                if dist>best || offsetN==0.0 {continue;}
                if dist==best && (x>result.ids.z || (x==result.ids.z && y>=result.ids.w)) {continue;}
                if is_near(v,x) || is_near(v,y) || is_near(u,x) || is_near(u,y) {continue;}
                best=dist;
                result.ids=vec4u(v,u,x,y);
                result.info=vec4u(15u,2u,0u,0u);
                result.a=vec4f(find.gap,find.stiffness,0.0,0.0);
                result.b=vec4f(1.0-s,s,t-1.0,-t);
                result.c=vec4f(sign(offsetN)*normalize(normal),0.0);
            }
        }
    }
    return result;
}
`;
