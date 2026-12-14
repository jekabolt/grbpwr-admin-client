// The staged profile uses shared packing and a guarded contact search.
// Only a matching input can change the initial assembly schedule.
// Resume by itself keeps the reference preparation and first fit.
export function fittingOptions(query: URLSearchParams) {
  const speed = query.get('fitSpeed');
  const staged = speed === 'staged';
  const enabled = staged || speed === 'trial' || speed === 'resume';
  return {
    enabled,
    earlySweeps: speed === 'trial',
    shared: staged || (enabled && query.get('fitPrep') === 'shared'),
    local: staged || (enabled && query.get('fitGrid') === 'local'),
  };
}

// The broad phase only has to retain triangles that could enter the
// physical query by the time the list is rebuilt. Never change that query.
export function fittingSearch(settings: Readonly<Record<string, unknown>>) {
  const { selfQuery, contact, relaxation, selfReach, selfGrid, selfCell, refresh } = settings;
  if (
    selfReach !== 0 ||
    selfCell !== 0 ||
    refresh !== false ||
    typeof selfGrid !== 'number' ||
    !Number.isInteger(selfGrid) ||
    selfGrid < 1 ||
    typeof selfQuery !== 'number' ||
    !(selfQuery > 0) ||
    !Number.isFinite(selfQuery) ||
    typeof contact !== 'number' ||
    !(contact > 0) ||
    !Number.isFinite(contact) ||
    typeof relaxation !== 'number' ||
    !(relaxation > 0 && relaxation <= 0.5)
  )
    return;

  // Configure resets the grid at each frame during travel. Pin the
  // maximum interval explicitly too, so no search is ever two steps old.
  // step.wgsl bounds each displacement by 4 * contact * relaxation.
  // A convex point on a triangle has the same bound as its vertices.
  // Allow for both movers and 0.1 mm of roundoff on the old list.
  const every = Math.min(2, selfGrid);
  const reach = selfQuery + (every - 1) * (8 * contact * relaxation + 0.0001);
  if (reach > 2 * selfQuery) return;
  return {
    sewing: { selfGrid: every, selfReach: reach },
    settled: { selfGrid: 1, selfReach: selfQuery },
  };
}

// A smaller cell can increase how many cells a triangle spans. If even
// one box was clipped or an entry dropped, use the existing full triangle
// loop for the whole grid lifetime, with the same exclusions and tie order.
export function guardedFittingGrid(shader: string): string {
  const box =
    'return array<vec3i,2>(lo,min(cell_of(max(a,max(b,c))+vec3f(find.reach)),lo+vec3i(15)));';
  const loop = 'let count=select(find.tris,SELF_CANDIDATES,find.grid==1u);';
  const flag = 'grid[3u*find.cells+1u+find.cap]';
  if (
    shader.split(box).length !== 2 ||
    shader.split(loop).length !== 2 ||
    shader.split('if find.grid==1u {').length !== 2 ||
    shader.split('if find.grid==0u &&').length !== 2 ||
    !shader.includes(`atomicStore(&${flag},0u)`) ||
    !shader.includes(`atomicAdd(&${flag},1u)`)
  )
    throw Error('Unexpected fitting contact grid shader');
  return shader
    .replace(
      box,
      `
    let high=cell_of(max(a,max(b,c))+vec3f(find.reach));
    if any(high>lo+vec3i(15)) {atomicOr(&${flag},0x80000000u);}
    return array<vec3i,2>(lo,min(high,lo+vec3i(15)));`,
    )
    .replace(
      loop,
      `
        let indexed=find.grid==1u && atomicLoad(&${flag})==0u;
        let count=select(find.tris,SELF_CANDIDATES,indexed);`,
    )
    .replace('if find.grid==1u {', 'if indexed {')
    .replace('if find.grid==0u &&', 'if !indexed &&');
}

// The cell order is immaterial. Reserve a disjoint range for each occupied
// cell in parallel. After grid_fill its cursor is the exclusive end, even
// when the table overflows. Keep the existing full-search overflow path.
export function parallelFittingGrid(shader: string): string {
  const change = (before: string, after: string) => {
    if (shader.split(before).length !== 2)
      throw Error('Unexpected fitting grid section: ' + before);
    shader = shader.replace(before, () => after);
  };
  if (
    !shader.includes(
      'let indexed=find.grid==1u && atomicLoad(&grid[3u*find.cells+1u+find.cap])==0u',
    ) ||
    !shader.includes('let at=atomicAdd(&grid[2u*find.cells+1u+hash(vec3i(x,y,z))],1u);') ||
    !shader.includes('while k>0u && (best[k-1u]>d || (best[k-1u]==d && which[k-1u]>t))') ||
    !shader.includes('t=candidates[v*SELF_CANDIDATES+i];if t==NONE {break;}') ||
    shader.split('t=candidates[').length !== 2 ||
    shader.includes('fn closest_edge(')
  )
    throw Error('Expected ordered point contacts with guarded grid capacity');

  const reset = 'atomicStore(&grid[3u*find.cells+1u+find.cap],0u);';
  change(reset, reset + 'atomicStore(&grid[2u*find.cells],0u);');
  const scan = shader.match(/\/\/ one workgroup: starts = [^]*?fn grid_scan\([^]*?\n\}/)?.[0];
  if (!scan?.includes('atomicStore(&grid[2u*find.cells],run);'))
    throw Error('Expected serial scan');
  change(
    scan,
    `@compute @workgroup_size(64)
fn grid_reserve(@builtin(global_invocation_id) id:vec3u) {
    let c=id.x;
    if c>=find.cells {return;}
    let n=atomicLoad(&grid[c]);
    var start=0u;
    if n>0u {start=atomicAdd(&grid[2u*find.cells],n);}
    atomicStore(&grid[find.cells+c],start);
    atomicStore(&grid[2u*find.cells+1u+c],start);
}`,
  );
  change('atomicLoad(&grid[find.cells+h+1u])', 'atomicLoad(&grid[2u*find.cells+1u+h])');

  // Keep the same sorted top 24, including tie order and duplicate removal.
  // Empty slots past NONE are never read. Avoid shifting or writing them.
  change('for(var k=0u;k<SELF_CANDIDATES;k++){best[k]=1e30;which[k]=NONE;}', 'var used=0u;');
  const full =
    'd>best[SELF_CANDIDATES-1u] || (d==best[SELF_CANDIDATES-1u] && t>=which[SELF_CANDIDATES-1u])';
  change('if d>=r2 || ' + full, 'if d>=r2 || (used==SELF_CANDIDATES && (' + full + '))');
  change('var k=SELF_CANDIDATES-1u;', 'let tail=min(used,SELF_CANDIDATES-1u);var k=tail;');
  change(
    'for(var j=SELF_CANDIDATES-1u;j>k;j--){best[j]=best[j-1u];which[j]=which[j-1u];}',
    `for(var j=tail;j>k;j--){best[j]=best[j-1u];which[j]=which[j-1u];}
            used=min(used+1u,SELF_CANDIDATES);`,
  );
  change(
    'for(var k=0u;k<SELF_CANDIDATES;k++){candidates[v*SELF_CANDIDATES+k]=which[k];}',
    `for(var k=0u;k<used;k++){candidates[v*SELF_CANDIDATES+k]=which[k];}
    if used<SELF_CANDIDATES {candidates[v*SELF_CANDIDATES+used]=NONE;}`,
  );
  return shader;
}
