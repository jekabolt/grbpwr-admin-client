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
