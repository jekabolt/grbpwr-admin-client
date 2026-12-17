//! Softly seat the authored lower-back allowance during its sewing operation.
use fashioncraft::{
    garment::CompiledGarment,
    model::State,
    vbd::{Grab, grab::PatchAttachment},
};
use glam::DVec3;
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Source {
    pub(crate) operation: u32,
    start_frame: usize,
    end_frame: usize,
    angle_degrees: f64,
    stiffness: f64,
    stations: Vec<Station>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Station {
    edge: [usize; 2],
    shell: usize,
    tip: usize,
    yoke_edge: [usize; 2],
    yoke_shell: usize,
    facing_edge: [usize; 2],
    facing_shell: usize,
}

impl Source {
    pub(crate) fn count(&self) -> usize {
        self.stations.len()
    }

    pub(crate) fn validate_routes<'a>(
        &self,
        mut seams: impl Iterator<Item = (u32, &'a [[usize; 2]])> + Clone,
        pressed: &[[usize; 2]],
    ) -> Result<(), String> {
        let connects = |seam: &[[usize; 2]], from: [usize; 2], to: [usize; 2]| {
            from.into_iter()
                .zip(to)
                .all(|(a, b)| seam.iter().any(|pair| *pair == [a, b] || *pair == [b, a]))
        };
        let matching_join = seams.clone().any(|(operation, pairs)| {
            operation == self.operation
                && self
                    .stations
                    .iter()
                    .all(|row| connects(pairs, row.edge, row.yoke_edge))
        });
        let matching_facing = seams.any(|(operation, pairs)| {
            operation != self.operation
                && self
                    .stations
                    .iter()
                    .all(|row| connects(pairs, row.yoke_edge, row.facing_edge))
        });
        let pressed_route = self.stations.iter().all(|row| {
            let [a, b] = row.edge;
            pressed
                .iter()
                .any(|edge| *edge == [a, b] || *edge == [b, a])
        });
        if !matching_join || !matching_facing || !pressed_route {
            return Err(
                "Allowance seating requires marked creases on the actual back and facing seams"
                    .into(),
            );
        }
        Ok(())
    }

    pub(crate) fn validate(&self, garment: &CompiledGarment) -> Result<(), String> {
        if self.operation != 50
            || self.stations.len() != 6
            || self.start_frame >= self.end_frame
            || self.end_frame - self.start_frame < 8
            || self.end_frame > 36
            || !(45. ..=145.).contains(&self.angle_degrees)
            || !(15. ..=125.).contains(&self.stiffness)
        {
            return Err("Invalid local allowance sewing press".into());
        }
        let mut edges = BTreeMap::<[usize; 2], usize>::new();
        for face in &garment.mesh.triangles {
            let [a, b, c] = face.vertices;
            for (p, q) in [(a, b), (b, c), (c, a)] {
                *edges.entry([p.min(q), p.max(q)]).or_default() += 1;
            }
        }
        let cut_vertices = edges
            .into_iter()
            .filter(|(_, count)| *count == 1)
            .flat_map(|(edge, _)| edge)
            .collect::<BTreeSet<_>>();
        let faces = |a: usize, b: usize, c: usize| {
            let triple = [a, b, c];
            garment
                .mesh
                .triangles
                .iter()
                .any(|f| triple.iter().all(|i| f.vertices.contains(i)))
        };
        let mut tips = BTreeSet::new();
        for row in &self.stations {
            let [[a, b], [y, z], [k, l]] = [row.edge, row.yoke_edge, row.facing_edge];
            if garment.vertex_material.get(row.tip).is_none()
                || !tips.insert(row.tip)
                || !cut_vertices.contains(&row.tip)
                || cut_vertices.contains(&row.shell)
                || !faces(a, b, row.tip)
                || !faces(a, b, row.shell)
                || !faces(y, z, row.yoke_shell)
                || !faces(k, l, row.facing_shell)
                || row.tip == row.shell
                || garment.mesh.pins[row.tip].is_some()
                || [(a, y), (b, z), (a, k), (b, l)]
                    .iter()
                    .any(|&(first, second)| {
                        garment.vertex_material[first] == garment.vertex_material[second]
                    })
            {
                return Err(
                    "An allowance press requires its original sewn and raw material faces".into(),
                );
            }
        }
        Ok(())
    }

    pub(crate) fn grip(
        &self,
        front: Option<Grab>,
        garment: &CompiledGarment,
        state: &State,
        frame: usize,
    ) -> Option<Grab> {
        if frame <= self.start_frame || frame > self.end_frame {
            return front;
        }
        let Some(anchor) = garment.mesh.pins.iter().position(Option::is_some) else {
            return front;
        };
        let frames = self.end_frame - self.start_frame;
        let local = frame - self.start_frame;
        let lift = ((local as f64) / 8.).min(1.);
        let release = (((frames - local + 1) as f64) / 6.).min(1.);
        let authority = lift * release;
        let mut targets = BTreeMap::<usize, (DVec3, f64)>::new();
        if let Some(front) = front {
            // The assembly front grip has a nodal point term. Move it into the exact same
            // nodal energy in this combined patch. The point component now lies on fixed cloth.
            targets.insert(
                front.vertices[0],
                (
                    front.target * front.point_stiffness(),
                    front.point_stiffness(),
                ),
            );
            for patch in &front.patch {
                let w = front.patch_stiffness() * patch.weight;
                let entry = targets.entry(patch.vertex).or_default();
                entry.0 += w * (front.target + patch.offset);
                entry.1 += w;
            }
        }
        for row in &self.stations {
            let Some(p) = seat_target(row, garment, state, self.angle_degrees.to_radians(), lift)
            else {
                continue;
            };
            let k = self.stiffness * authority;
            let v = state.x[row.tip];
            targets.insert(row.tip, (k * (v + (p - v).clamp_length_max(0.0045)), k));
        }
        let reference = state.x[anchor];
        let total: f64 = targets.values().map(|(_, k)| *k).sum();
        if total <= 1e-8 {
            return None;
        }
        let patch = targets
            .into_iter()
            .map(|(vertex, (weighted, stiffness))| PatchAttachment {
                vertex,
                offset: weighted / stiffness - reference,
                weight: stiffness / total,
            })
            .collect();
        Some(Grab {
            vertices: [anchor; 3],
            weights: [1., 0., 0.],
            target: reference,
            stiffness: total / 0.75,
            patch,
        })
    }
}

fn seat_target(
    row: &Station,
    garment: &CompiledGarment,
    state: &State,
    angle: f64,
    lift: f64,
) -> Option<DVec3> {
    let uv = &garment.mesh.uv;
    let [a, b] = row.edge;
    let rest = uv[b] - uv[a];
    let u = (uv[row.tip] - uv[a]).dot(rest) / rest.length_squared();
    let radius = (uv[row.tip] - (uv[a] + u * rest)).length();
    let from = state.x[a];
    let to = state.x[b];
    let tangent = (to - from).normalize_or_zero();
    let center = from.lerp(to, u);
    let ortho = |v: DVec3| (v - tangent * v.dot(tangent)).normalize_or_zero();
    let inside = ortho(state.x[row.shell] - center);
    let up = tangent.cross(inside);
    let body = DVec3::new(0., center.y, 0.027);
    let toward = up.dot(body - center);
    if radius < 0.002 || radius > 0.014 || up.length_squared() < 0.75 || toward.abs() < 0.008 {
        return None;
    }
    let body_side = up * toward.signum();
    let arc_angle = (35_f64.to_radians()) * (1. - lift) + angle * lift;
    let free_fold = arc_angle.cos() * -inside + arc_angle.sin() * body_side;
    let shell_point = |edge: [usize; 2], shell: usize| {
        let [a, b] = edge;
        let mid = state.x[a].lerp(state.x[b], u);
        let d = uv[b] - uv[a];
        let height = (uv[shell] - uv[a]).perp_dot(d).abs() / d.length();
        let along = (state.x[b] - state.x[a]).normalize_or_zero();
        let radial = state.x[shell] - mid;
        mid + (radial - radial.dot(along) * along) * (radius * 0.8 / height).clamp(0.15, 0.9)
    };
    let yoke = shell_point(row.yoke_edge, row.yoke_shell);
    let facing = shell_point(row.facing_edge, row.facing_shell);
    let across = (yoke + facing) * 0.5 - center;
    let spacing = (facing - yoke).dot(body_side);
    let can_enter = across.length() < 0.015
        && across.dot(body_side) > 0.001
        && (0.0018..0.012).contains(&spacing);
    let driven = if can_enter {
        free_fold.lerp(ortho(across), 0.65).normalize_or_zero()
    } else {
        free_fold
    };
    let point = center + radius * driven;
    point.is_finite().then_some(point)
}
