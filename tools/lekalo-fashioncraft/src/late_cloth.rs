use crate::input::{LATE_CONSTRUCTION_PREFIX, Panel, Vertex, mesh_from_input, panel_ranges};
use fashioncraft::{
    avatar::SurfaceMesh,
    garment::{
        CompiledGarment,
        seam::{CompiledSeam, StitchPoint, StitchSample},
        template::PanelRange,
    },
    model::{Material, Mesh, State},
    vbd::VbdSolver,
};
use glam::{DVec2, DVec3};
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

const MAX_PATCH_VERTICES: usize = 1200;
const TURN_ANGLE: f64 = 165_f64.to_radians();
const TURN_WEIGHT: f64 = 22.;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LateCloth {
    pub(crate) base_vertex_count: usize,
    pub(crate) base_triangle_count: usize,
    placements: Vec<Placement>,
    crease_edges: Vec<[usize; 2]>,
    #[serde(default)]
    return_rows: Vec<ReturnRow>,
    anchors: Vec<Anchor>,
    #[serde(default)]
    pub(crate) seam_stiffness: BTreeMap<u32, f64>,
}

#[derive(Clone, Deserialize)]
struct Host {
    vertices: [usize; 3],
    weights: [f64; 3],
}

impl Host {
    fn validate(&self, base: usize) -> bool {
        self.vertices.into_iter().all(|index| index < base)
            && self
                .weights
                .into_iter()
                .all(|w| w.is_finite() && (-1e-6..=1. + 1e-6).contains(&w))
            && (self.weights.iter().sum::<f64>() - 1.).abs() <= 1e-6
    }

    fn sample(&self, values: &[DVec3]) -> DVec3 {
        self.vertices
            .into_iter()
            .zip(self.weights)
            .map(|(index, weight)| values[index] * weight)
            .sum()
    }
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Placement {
    host: Host,
    normal_offset_m: f64,
    phase: usize,
}

#[derive(Deserialize)]
struct Anchor {
    patch: usize,
    #[serde(flatten)]
    host: Host,
    stiffness: f64,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReturnRow {
    first: usize,
    turn: usize,
    roots: [usize; 2],
    across_m: Vec<f64>,
    fraction: f64,
}

pub(crate) struct Construction {
    pub(crate) phases: Vec<Phase>,
    pub(crate) final_count: usize,
    pub(crate) seam_stiffness: BTreeMap<u32, f64>,
}

#[derive(Clone)]
pub(crate) struct Phase {
    start: usize,
    panels: Vec<PanelRange>,
    mesh: Mesh,
    placements: Vec<Placement>,
    creases: BTreeSet<[usize; 2]>,
    stitches: Vec<CompiledSeam>,
    base_vertex_count: usize,
    base_triangle_count: usize,
    return_rows: Vec<ReturnRow>,
}

fn sorted_edge([a, b]: [usize; 2]) -> [usize; 2] {
    [a.min(b), a.max(b)]
}

impl LateCloth {
    pub(crate) fn prepare(
        self,
        vertices: Vec<Vertex>,
        panels: Vec<Panel>,
        triangles: Vec<[usize; 3]>,
        base_panels: &[Panel],
    ) -> Result<Construction, String> {
        let count = vertices.len();
        let base = self.base_vertex_count;
        let final_count = base + count;
        if count == 0
            || count > MAX_PATCH_VERTICES
            || self.placements.len() != count
            || self.anchors.len() > count * 2
            || self.crease_edges.len() > count
            || panels.is_empty()
        {
            return Err("Invalid size for the folded allowance and pleat".into());
        }
        if self
            .seam_stiffness
            .values()
            .any(|value| !value.is_finite() || !(1.0..=300_000.0).contains(value))
        {
            return Err("Invalid finishing stitch stiffness".into());
        }
        if self.placements.iter().any(|p| {
            !p.normal_offset_m.is_finite()
                || p.normal_offset_m.abs() > 0.02
                || !p.host.validate(base)
        }) || self.anchors.iter().any(|a| {
            !(base..final_count).contains(&a.patch)
                || !a.host.validate(base)
                || !a.stiffness.is_finite()
                || !(1.0..=30_000.0).contains(&a.stiffness)
        }) {
            return Err("A folded cloth attachment lies outside its physical support".into());
        }
        let mut used_ids: BTreeSet<_> = base_panels.iter().map(|panel| panel.id.as_str()).collect();
        let mut previous_end = base;
        for p in &panels {
            if p.vertex_start != previous_end
                || p.vertex_count == 0
                || p.vertex_count > count
                || p.vertex_start + p.vertex_count > final_count
                || !used_ids.insert(p.id.as_str())
            {
                return Err(
                    "Folded cloth panels must have unique, contiguous vertex ranges".into(),
                );
            }
            previous_end += p.vertex_count;
        }
        if previous_end != final_count {
            return Err("Some folded cloth vertices have no panel".into());
        }
        let mut boundaries = vec![0];
        let mut stage = 0;
        for (i, p) in self.placements.iter().enumerate() {
            if p.phase == stage + 1 && i > 0 && p.phase < 3 {
                boundaries.push(i);
                stage = p.phase;
            } else if p.phase != stage {
                return Err("Folded cloth phases are out of order".into());
            }
        }
        let mut return_rows = self.return_rows;
        if !return_rows.is_empty() {
            let end = base + boundaries.get(1).copied().unwrap_or(count);
            let mut first = base;
            let mut fraction = -1.;
            for row in &mut return_rows {
                if row.first != first
                    || row.turn < first
                    || row.turn >= end
                    || row
                        .roots
                        .iter()
                        .any(|root| !(first..=row.turn).contains(root))
                    || row.across_m.len() != row.turn + 1 - first
                    || row.across_m.iter().any(|x| !x.is_finite() || x.abs() > 0.1)
                    || !(0. ..=1.).contains(&row.fraction)
                    || row.fraction <= fraction
                {
                    return Err("Invalid material rows in the back fold".into());
                }
                first = row.turn + 1;
                fraction = row.fraction;
                row.first -= base;
                row.turn -= base;
                row.roots = row.roots.map(|root| root - base);
            }
            if first != end || return_rows.len() < 3 {
                return Err("The back fold rows do not cover the return".into());
            }
        }
        boundaries.push(count);
        let locations: Vec<_> = vertices
            .into_iter()
            .map(|vertex| DVec2::from_array(vertex.flat))
            .collect();
        if locations.iter().any(|p| !p.is_finite()) {
            return Err("Invalid folded cloth material coordinates".into());
        }
        let mut pending = self.placements.into_iter();
        let mut pending_panels = panels.into_iter().peekable();
        let mut phases = Vec::new();
        let mut face_count = 0;
        let mut crease_count = 0;
        for window in boundaries.windows(2) {
            let [from, to] = [window[0], window[1]];
            let start = base + from;
            let end = base + to;
            let stage_size = to - from;
            let local_panels: Vec<_> = std::iter::from_fn(|| {
                pending_panels
                    .next_if(|p| p.vertex_start < end)
                    .map(|mut p| {
                        p.vertex_start -= start;
                        p
                    })
            })
            .collect();
            let (mut panels, owners) = panel_ranges(local_panels, stage_size)?;
            let stage_triangles: Vec<_> = triangles
                .iter()
                .filter(|face| face.iter().all(|i| (start..end).contains(i)))
                .map(|face| face.map(|i| i - start))
                .collect();
            let rest_materials = vec![Material::default(); panels.len()];
            let mesh = mesh_from_input(
                locations[from..to].to_vec(),
                stage_triangles,
                &owners,
                &mut panels,
                &rest_materials,
            )?;
            let creases: BTreeSet<_> = self
                .crease_edges
                .iter()
                .copied()
                .filter(|edge| edge.iter().all(|i| (start..end).contains(i)))
                .map(sorted_edge)
                .collect();
            let stitches = self
                .anchors
                .iter()
                .enumerate()
                .filter(|(_, a)| (start..end).contains(&a.patch))
                .map(|(i, a)| a.stitch(i, end))
                .collect::<Result<Vec<_>, _>>()?;
            face_count += mesh.triangles.len();
            crease_count += creases.len();
            phases.push(Phase {
                start,
                panels,
                mesh,
                placements: pending.by_ref().take(stage_size).collect(),
                creases,
                stitches,
                base_vertex_count: base,
                base_triangle_count: self.base_triangle_count,
                return_rows: if from == 0 {
                    std::mem::take(&mut return_rows)
                } else {
                    Vec::new()
                },
            });
        }
        if face_count != triangles.len() || crease_count != self.crease_edges.len() {
            return Err("A folded cloth face or crease crosses a finishing phase".into());
        }
        Ok(Construction {
            phases,
            final_count,
            seam_stiffness: self.seam_stiffness,
        })
    }
}

impl Anchor {
    fn stitch(&self, index: usize, vertex_count: usize) -> Result<CompiledSeam, String> {
        let mut terms = BTreeMap::from([(self.patch, 1.)]);
        for (vertex, weight) in self.host.vertices.into_iter().zip(self.host.weights) {
            *terms.entry(vertex).or_default() -= weight;
        }
        let point = StitchPoint {
            terms: terms.into_iter().filter(|(_, w)| w.abs() > 1e-14).collect(),
        };
        let seam = CompiledSeam {
            id: format!("{LATE_CONSTRUCTION_PREFIX}{index}"),
            samples: vec![StitchSample {
                point: point.clone(),
                weight_m: 1.,
                span: [0., 1.],
            }],
            probes: vec![point],
            guides: vec![],
            pairs: vec![],
            stiffness: self.stiffness,
            lengths: [0.012, 0.012],
            notches: vec![],
            torn: vec![],
        };
        seam.validate(vertex_count)?;
        Ok(seam)
    }
}

fn back_normals(
    mesh: &Mesh,
    positions: &[DVec3],
    vertex_count: usize,
    triangle_count: usize,
) -> Vec<DVec3> {
    let mut normals = vec![DVec3::ZERO; vertex_count];
    for face in &mesh.triangles[..triangle_count] {
        let [a, b, c] = face.vertices.map(|i| positions[i]);
        let mut n = (b - a).cross(c - a);
        if n.z > 0. {
            n = -n;
        }
        for i in face.vertices {
            normals[i] += n;
        }
    }
    normals.iter_mut().for_each(|n| *n = n.normalize_or_zero());
    normals
}

fn exterior_depth(triangles: &[[DVec3; 3]], point: DVec2) -> f64 {
    let mut closest = f64::INFINITY;
    for &[a, b, c] in triangles {
        let min = a.min(b).min(c);
        let max = a.max(b).max(c);
        if point.x < min.x || point.x > max.x || point.y < min.y || point.y > max.y {
            continue;
        }
        let ab = DVec2::new(b.x - a.x, b.y - a.y);
        let ac = DVec2::new(c.x - a.x, c.y - a.y);
        let at = point - DVec2::new(a.x, a.y);
        let area = ab.perp_dot(ac);
        if area.abs() < 1e-13 {
            continue;
        }
        let v = at.perp_dot(ac) / area;
        let w = ab.perp_dot(at) / area;
        let u = 1. - v - w;
        if u.min(v).min(w) >= -1e-10 {
            closest = closest.min(u * a.z + v * b.z + w * c.z);
        }
    }
    closest
}

impl Phase {
    pub(crate) fn uses_return_rows(&self) -> bool {
        !self.return_rows.is_empty()
    }

    fn return_positions(
        &self,
        positions: &[DVec3],
        clearance: f64,
        surface: &[[DVec3; 3]],
    ) -> Vec<DVec3> {
        let centers: Vec<_> = self
            .return_rows
            .iter()
            .map(|row| {
                row.roots
                    .into_iter()
                    .map(|index| self.placements[index].host.sample(positions))
                    .sum::<DVec3>()
                    * 0.5
            })
            .collect();
        let middle = centers.len() / 2;
        let turn = self.placements[self.return_rows[middle].turn]
            .host
            .sample(positions);
        let side = (turn.x - centers[middle].x).signum();
        let above = centers[centers.len() - 1].y - centers[0].y;
        let mut result = Vec::with_capacity(self.placements.len());
        for (i, row) in self.return_rows.iter().enumerate() {
            let neighbors = &centers[i.saturating_sub(3)..(i + 4).min(centers.len())];
            let x = neighbors.iter().map(|p| p.x).sum::<f64>() / neighbors.len() as f64;
            let y = centers[0].y + above * row.fraction;
            let mut z = neighbors.iter().map(|p| p.z).fold(f64::INFINITY, f64::min);
            if !surface.is_empty() {
                let (min_x, max_x) = row
                    .across_m
                    .iter()
                    .map(|offset| x + side * offset)
                    .fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), value| {
                        (lo.min(value), hi.max(value))
                    });
                for px in [
                    min_x - 0.003,
                    min_x,
                    (min_x + max_x) / 2.,
                    max_x,
                    max_x + 0.003,
                ] {
                    for py in [y - 0.008, y, y + 0.008] {
                        z = z.min(exterior_depth(surface, DVec2::new(px, py)));
                    }
                }
            }
            for (j, across) in row.across_m.iter().enumerate() {
                result.push(DVec3::new(
                    x + side * across,
                    y,
                    z - self.placements[row.first + j].normal_offset_m - clearance,
                ));
            }
        }
        result
    }

    pub(crate) fn source_material_indices(
        &self,
        garment: &CompiledGarment,
    ) -> impl Iterator<Item = usize> {
        self.panels.iter().map(move |panel| {
            let host = &self.placements[panel.vertices.start].host;
            garment.vertex_material[host.vertices[0]]
        })
    }

    pub(crate) fn place_return(
        self,
        garment: &mut Arc<CompiledGarment>,
        state: &mut State,
        body: &SurfaceMesh,
        dt: f64,
    ) -> Result<VbdSolver, String> {
        let mut last_intersection = None;
        // Allow just enough separation from the fitted shell to introduce the folded
        // return. Its stitches retain the original locations throughout the fit.
        for (clearance, surface) in [
            (0.001, Some(body)),
            (0., None),
            (0.008, None),
            (0.018, None),
            (0.03, None),
            (0.045, None),
            (0.065, None),
        ] {
            let mut candidate = (**garment).clone();
            let mut posed = state.clone();
            self.clone()
                .activate(&mut candidate, &mut posed, dt, clearance, surface)?;
            let candidate = Arc::new(candidate);
            match crate::contact_world::new(candidate.clone(), Some(body), &posed) {
                Ok(solver) => {
                    *garment = candidate;
                    *state = posed;
                    return Ok(solver);
                }
                Err(error) if error.contains("OGC initial intersection") => {
                    last_intersection = Some(error);
                }
                Err(error) => return Err(error),
            }
        }
        Err(last_intersection.expect("every placement was attempted"))
    }

    pub(crate) fn activate(
        mut self,
        garment: &mut CompiledGarment,
        state: &mut State,
        dt: f64,
        clearance: f64,
        body: Option<&SurfaceMesh>,
    ) -> Result<(), String> {
        if state.x.len() != self.start || garment.mesh.uv.len() != self.start {
            return Err("The cloth topology changed before the finish could be sewn".into());
        }
        let normals = back_normals(
            &garment.mesh,
            &state.x,
            self.base_vertex_count,
            self.base_triangle_count,
        );
        let material_start = garment.materials.len();
        let face_start = garment.mesh.triangles.len();
        let end = self.start + self.placements.len();
        let mut materials = Vec::with_capacity(self.panels.len());
        let mut owners = vec![0; self.placements.len()];
        for panel in &mut self.panels {
            let host = &self.placements[panel.vertices.start].host;
            let source = garment.vertex_material[host.vertices[0]];
            materials.push(garment.materials[source].clone());
            panel.material += material_start;
            owners[panel.vertices.clone()].fill(panel.material);
            panel.vertices = panel.vertices.start + self.start..panel.vertices.end + self.start;
            panel.triangles = panel.triangles.start + face_start..panel.triangles.end + face_start;
        }
        if self.uses_return_rows() {
            let previous: Vec<_> = state
                .x
                .iter()
                .zip(&state.v)
                .map(|(x, v)| x - dt * v)
                .collect();
            let surface = |positions: &[DVec3]| match body {
                Some(body) => garment.mesh.triangles[..self.base_triangle_count]
                    .iter()
                    .map(|face| face.vertices.map(|i| positions[i]))
                    .chain(
                        body.triangles
                            .iter()
                            .map(|face| face.map(|i| body.vertices[i])),
                    )
                    .collect::<Vec<_>>(),
                None => Vec::new(),
            };
            let current = self.return_positions(&state.x, clearance, &surface(&state.x));
            state.v.extend(
                current
                    .iter()
                    .zip(self.return_positions(&previous, clearance, &surface(&previous)))
                    .map(|(cur, prev)| (cur - prev) / dt),
            );
            state.x.extend(current);
        } else {
            for placement in self.placements {
                let n = if placement.phase == 1 {
                    let [a, b, c] = placement.host.vertices.map(|i| state.x[i]);
                    let normal = (b - a).cross(c - a).normalize_or_zero();
                    if normal.z > 0.0 { -normal } else { normal }
                } else {
                    placement.host.sample(&normals).normalize_or_zero()
                };
                if n == DVec3::ZERO {
                    return Err("A folded surface has a degenerate material normal".into());
                }
                state
                    .x
                    .push(placement.host.sample(&state.x) + placement.normal_offset_m * n);
                state.v.push(placement.host.sample(&state.v));
            }
        }
        let mut creases = self.creases;
        for hinge in &mut self.mesh.hinges {
            hinge.vertices = hinge.vertices.map(|i| i + self.start);
            hinge.material += material_start;
            let [a, b, c, d] = hinge.vertices;
            if creases.remove(&sorted_edge([a, b])) {
                let [a, b, c, d] = [a, b, c, d].map(|i| state.x[i]);
                let edge = b - a;
                let n1 = edge.cross(c - a).normalize_or_zero();
                let n2 = (d - a).cross(edge).normalize_or_zero();
                if n1 == DVec3::ZERO || n2 == DVec3::ZERO {
                    return Err("A pleat turn starts with a degenerate hinge".into());
                }
                hinge.rest_angle = TURN_ANGLE.copysign(n1.cross(n2).dot(edge));
                hinge.weight *= TURN_WEIGHT;
            }
        }
        if !creases.is_empty() {
            return Err("Every pleat crease needs two physical faces".into());
        }
        for face in &mut self.mesh.triangles {
            face.vertices = face.vertices.map(|i| i + self.start);
            face.material += material_start;
        }
        garment.materials.extend(materials);
        garment.mesh.masses.extend(
            self.mesh
                .rest_area
                .iter()
                .zip(&owners)
                .map(|(area, &material)| area * garment.materials[material].density),
        );
        garment.mesh.uv.extend(self.mesh.uv);
        garment.mesh.rest_area.extend(self.mesh.rest_area);
        garment.mesh.triangles.extend(self.mesh.triangles);
        garment.mesh.hinges.extend(self.mesh.hinges);
        garment.mesh.pins.resize(end, None);
        garment.vertex_material.extend(owners);
        garment.inert.resize(end, false);
        garment.legacy_pins.resize(end, None);
        garment.authored_holds.resize(end, false);
        garment
            .initial_state
            .x
            .extend_from_slice(&state.x[self.start..]);
        garment
            .initial_state
            .v
            .extend_from_slice(&state.v[self.start..]);
        garment
            .arrangement_positions
            .extend_from_slice(&state.x[self.start..]);
        garment.panels.extend(self.panels);
        garment.seams.extend(self.stitches);
        Ok(())
    }
}
