//! Carry the physical preformed collar along its existing moving neckline stitch stations.
use fashioncraft::{
    garment::{CompiledGarment, seam::CompiledSeam},
    model::State,
    vbd::{Grab, grab::PatchAttachment},
};
use glam::DVec3;
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Source {
    pub(crate) operations: [u32; 3],
    pub(crate) rim_operation: u32,
    carrier_panel: String,
    outer_panel: String,
    per_vertex_strength: f64,
    #[serde(default)]
    pub(crate) formed_roll_memory_edges: Vec<[usize; 2]>,
}

struct Station {
    vertices: [usize; 2],
    tangent: [usize; 2],
    t: f64,
    loft: f64,
}
struct Node {
    vertex: usize,
    station: Station,
    offset: DVec3,
    forward: DVec3,
}

pub(crate) struct Plan {
    nodes: Vec<Node>,
    group: [usize; 3],
    pub(crate) authored_stations: usize,
    strength: f64,
}

fn frame(state: &State, [a, b]: [usize; 2], t: f64, fallback: DVec3) -> (DVec3, DVec3) {
    let line = state.x[b] - state.x[a];
    let forward = DVec3::new(line.x, 0., line.z).normalize_or_zero();
    (
        state.x[a].lerp(state.x[b], t),
        if forward.length_squared() > 0.5 {
            forward
        } else {
            fallback
        },
    )
}

impl Source {
    pub(crate) fn is_collar_panel(&self, id: &str) -> bool {
        id == self.carrier_panel || id == self.outer_panel
    }

    pub(crate) fn prepare(
        &self,
        g: &CompiledGarment,
        state: &State,
        stages: &BTreeMap<u32, Vec<CompiledSeam>>,
    ) -> Result<Plan, String> {
        if self.operations.windows(2).any(|p| p[0] >= p[1])
            || self.operations[2] >= self.rim_operation
            || !(10. ..=90.).contains(&self.per_vertex_strength)
        {
            return Err("The moving collar support needs ordered drawing operations and bounded spring stiffness".into());
        }
        let carrier = g
            .panels
            .iter()
            .find(|p| p.id == self.carrier_panel)
            .ok_or("Missing actual collar neckline carrier")?;
        let outer = g
            .panels
            .iter()
            .find(|p| p.id == self.outer_panel)
            .ok_or("Missing actual outer collar")?;
        if carrier.id == outer.id {
            return Err("The collar support requires two real plies".into());
        }
        let mut ordered = BTreeSet::new();
        let mut authored_stations = 0;
        for op in self.operations {
            let set = stages.get(&op).ok_or("Missing collar neckline operation")?;
            for point in set.iter().flat_map(|seam| &seam.probes) {
                let &[a, b] = point.terms.as_slice() else {
                    return Err("Collar support requires exact authored needle pairs".into());
                };
                let (i, j) = if carrier.vertices.contains(&a.0) {
                    (a.0, b.0)
                } else {
                    (b.0, a.0)
                };
                if !carrier.vertices.contains(&i)
                    || carrier.vertices.contains(&j)
                    || outer.vertices.contains(&j)
                {
                    return Err(
                        "A supported neckline operation must attach the actual collar to the shirt"
                            .into(),
                    );
                }
                ordered.insert(i);
                authored_stations += 1;
            }
        }
        let rim = stages
            .get(&self.rim_operation)
            .ok_or("Missing the existing collar perimeter seam")?;
        if !rim.iter().flat_map(|seam| &seam.probes).all(|p| {
            p.terms.iter().any(|&(i, _)| carrier.vertices.contains(&i))
                && p.terms.iter().any(|&(i, _)| outer.vertices.contains(&i))
        }) {
            return Err("The follower needs the same existing paired collar perimeter".into());
        }
        let uv = &g.mesh.uv;
        let offset_y = rim
            .iter()
            .flat_map(|seam| &seam.probes)
            .filter_map(|p| {
                let a = p
                    .terms
                    .iter()
                    .find(|&&(i, _)| carrier.vertices.contains(&i))?
                    .0;
                let b = p
                    .terms
                    .iter()
                    .find(|&&(i, _)| outer.vertices.contains(&i))?
                    .0;
                Some(uv[b].y - uv[a].y)
            })
            .next()
            .ok_or("The paired collar charts need actual rim coordinates")?;
        let mut anchors: Vec<_> = ordered.into_iter().collect();
        anchors.sort_by(|&a, &b| uv[a].x.total_cmp(&uv[b].x));
        if anchors.len() < 20 {
            return Err("The matched collar neckline does not span the actual roll".into());
        }
        let mut nodes = Vec::new();
        for (outer_ply, panel) in [carrier, outer].into_iter().enumerate() {
            for i in panel.vertices.clone() {
                let flat = uv[i];
                let upper = anchors
                    .partition_point(|&j| uv[j].x < flat.x)
                    .clamp(1, anchors.len() - 1);
                let a = anchors[upper - 1];
                let b = anchors[upper];
                let extent = uv[b].x - uv[a].x;
                if extent < 1e-6 {
                    continue;
                }
                let t = ((flat.x - uv[a].x) / extent).clamp(0., 1.);
                let lower = uv[a].lerp(uv[b], t).y + offset_y * outer_ply as f64;
                let depth = flat.y - lower;
                if !(0.026..0.072).contains(&depth) || g.mesh.pins[i].is_some() {
                    continue;
                }
                let unit_0 = anchors[upper.saturating_sub(2)];
                let unit_1 = anchors[(upper + 1).min(anchors.len() - 1)];
                let (origin, _) = frame(state, [a, b], t, DVec3::X);
                let (_, forward) = frame(state, [unit_0, unit_1], 0., DVec3::X);
                let across = forward.cross(DVec3::Y);
                let diff = state.x[i] - origin;
                let weight = ((depth - 0.026) / 0.014).clamp(0.2, 1.);
                let station = Station {
                    vertices: [a, b],
                    tangent: [unit_0, unit_1],
                    t,
                    loft: weight,
                };
                nodes.push(Node {
                    vertex: i,
                    station,
                    offset: DVec3::new(diff.dot(forward), diff.y, diff.dot(across)),
                    forward,
                });
            }
        }
        if nodes.len() < 32 {
            return Err(
                "The real collar has insufficient material beyond the neckline stand".into(),
            );
        }
        let outer_nodes = || {
            nodes
                .iter()
                .filter(|row| outer.vertices.contains(&row.vertex))
        };
        let (first, last) = outer_nodes()
            .map(|row| uv[row.vertex].x)
            .fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), x| {
                (a.min(x), b.max(x))
            });
        if last - first < 0.08 {
            return Err("Needle transport requires an actual outer collar span".into());
        }
        let [Some(a), Some(b), Some(c)] = [0.2, 0.5, 0.8].map(|fraction| {
            let x = first + (last - first) * fraction;
            outer_nodes()
                .min_by(|a, b| {
                    (uv[a.vertex].x - x)
                        .abs()
                        .total_cmp(&(uv[b.vertex].x - x).abs())
                })
                .map(|node| node.vertex)
        }) else {
            return Err("Needle transport could not register the paired outer leaf".into());
        };
        let group = [a, b, c];
        Ok(Plan {
            nodes,
            group,
            authored_stations,
            strength: self.per_vertex_strength,
        })
    }
}

impl Plan {
    pub(crate) fn grip(&self, front: Option<Grab>, state: &State, fade: f64) -> Option<Grab> {
        if fade <= 0. {
            return front;
        }
        let mut targets = BTreeMap::<usize, (DVec3, f64)>::new();
        let mut insert = |i: usize, p: DVec3, k: f64| {
            let row = targets.entry(i).or_default();
            row.0 += p * k;
            row.1 += k;
        };
        if let Some(front) = front {
            insert(front.vertices[0], front.target, front.point_stiffness());
            for patch in &front.patch {
                insert(
                    patch.vertex,
                    front.target + patch.offset,
                    front.patch_stiffness() * patch.weight,
                );
            }
        }
        for node in &self.nodes {
            let (origin, _) = frame(state, node.station.vertices, node.station.t, node.forward);
            let (_, forward) = frame(state, node.station.tangent, 0., node.forward);
            let outward = forward.cross(DVec3::Y);
            let posed = origin
                + node.offset.x * forward
                + node.offset.y * DVec3::Y
                + node.offset.z * outward;
            let current = state.x[node.vertex];
            insert(
                node.vertex,
                current + (posed - current).clamp_length_max(0.022),
                self.strength * fade * node.station.loft,
            );
        }
        let sum: f64 = targets.values().map(|(_, strength)| strength).sum();
        if sum <= 1e-9 {
            return None;
        }
        let current = self
            .group
            .map(|vertex| state.x[vertex])
            .into_iter()
            .sum::<DVec3>()
            / 3.;
        let posed = self
            .group
            .map(|vertex| {
                let (weighted, strength) = targets[&vertex];
                weighted / strength
            })
            .into_iter()
            .sum::<DVec3>()
            / 3.;
        let target = current.lerp(posed, 0.35);
        let patch = targets
            .into_iter()
            .map(|(vertex, (weighted, strength))| PatchAttachment {
                vertex,
                offset: weighted / strength - target,
                weight: strength / sum,
            })
            .collect();
        // A legal native brush uses three actual free leaf nodes for its collective term.
        // The same moving collar goal supports that group without an absolute scene anchor.
        Some(Grab {
            vertices: self.group,
            weights: [1. / 3.; 3],
            target,
            stiffness: sum / 0.75,
            patch,
        })
    }
}
