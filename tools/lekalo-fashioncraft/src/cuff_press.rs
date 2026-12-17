use fashioncraft::{
    garment::{
        CompiledGarment,
        seam::{CompiledSeam, StitchPoint},
    },
    model::Mesh,
};
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SourcePress {
    pub(crate) operations: BTreeSet<u32>,
    pub(crate) weight_scale: f64,
    pub(crate) angle_degrees: f64,
    #[serde(default)]
    pub(crate) preserve_assembly_bending: bool,
}

pub(crate) struct Belt {
    pub(crate) operation: u32,
    pub(crate) hinges: Vec<usize>,
}

fn key(a: usize, b: usize) -> [usize; 2] {
    [a.min(b), a.max(b)]
}

fn endpoint(point: &StitchPoint) -> Option<[usize; 2]> {
    let &[(a, a_weight), (b, b_weight)] = point.terms.as_slice() else {
        return None;
    };
    ((a_weight.abs() - 1.).abs() < 1e-8 && (a_weight + b_weight).abs() < 1e-8).then_some([a, b])
}

fn course(
    garment: &CompiledGarment,
    hem_edges: &[[usize; 2]],
    [first, last]: [usize; 2],
) -> Option<Vec<[usize; 2]>> {
    let origin = garment.mesh.uv[first];
    let end = garment.mesh.uv[last];
    let length = origin.distance(end);
    if !(0.08..=0.9).contains(&length) {
        return None;
    }
    let axis = (end - origin) / length;
    let on_cuff = |i: usize| {
        let local = garment.mesh.uv[i] - origin;
        local.perp_dot(axis).abs() < 0.0015
            && (-0.0015..=(length + 0.0015)).contains(&local.dot(axis))
    };
    let mut links = BTreeMap::<usize, Vec<usize>>::new();
    for &[a, b] in hem_edges.iter().filter(|[a, b]| on_cuff(*a) && on_cuff(*b)) {
        links.entry(a).or_default().push(b);
        links.entry(b).or_default().push(a);
    }
    let mut current = first;
    let mut previous = None;
    let mut visited = BTreeSet::from([first]);
    let mut course = Vec::new();
    loop {
        let mut next = links
            .get(&current)?
            .iter()
            .copied()
            .filter(|n| Some(*n) != previous);
        let Some(next_vertex) = next.next() else {
            return (current == last && course.len() >= 8).then_some(course);
        };
        if next.next().is_some() || !visited.insert(next_vertex) {
            return None;
        }
        course.push(key(current, next_vertex));
        previous = Some(current);
        current = next_vertex;
    }
}

pub(crate) fn prepare(
    garment: &CompiledGarment,
    hem_edges: &[[usize; 2]],
    stages: &BTreeMap<u32, Vec<CompiledSeam>>,
) -> Vec<Belt> {
    let indices: BTreeMap<_, _> = garment
        .mesh
        .hinges
        .iter()
        .enumerate()
        .map(|(i, h)| (key(h.vertices[0], h.vertices[1]), i))
        .collect();
    let mut belts = Vec::new();
    for (&operation, seams) in stages {
        for seam in seams {
            let (Some(start), Some(end)) = (
                seam.probes.first().and_then(endpoint),
                seam.probes.last().and_then(endpoint),
            ) else {
                continue;
            };
            let Some(panel) = garment.panels.iter().find(|p| {
                start
                    .into_iter()
                    .chain(end)
                    .all(|i| p.vertices.contains(&i))
            }) else {
                continue;
            };
            let Some(edges) = [start, end]
                .into_iter()
                .find_map(|pair| course(garment, hem_edges, pair))
            else {
                continue;
            };
            if !edges.iter().flatten().all(|i| panel.vertices.contains(i)) {
                continue;
            }
            let selected: Option<Vec<_>> = edges
                .iter()
                .take(2)
                .chain(edges.iter().rev().take(2))
                .map(|e| indices.get(e).copied())
                .collect();
            if let Some(hinges) = selected {
                belts.push(Belt { operation, hinges });
            }
        }
    }
    belts
}

pub(crate) fn strengthen(mesh: &mut Mesh, belt: &Belt, scale: f64, angle_degrees: f64) {
    for &index in &belt.hinges {
        let crease = &mut mesh.hinges[index];
        crease.rest_angle = angle_degrees.to_radians().copysign(crease.rest_angle);
        crease.weight *= scale;
    }
}
