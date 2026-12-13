//! Scratch comparison driver deriving collar forming exclusively from current sewn cloth.
use crate::collar_shape_probe::{Probe, Target};
use fashioncraft::{
    avatar::SurfaceMesh,
    model::{Mesh, State},
};
use glam::{DVec2, DVec3};
use serde::Deserialize;
use std::collections::BTreeSet;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SourcePlan {
    support: [usize; 3],
    support_local: usize,
    neckline: Vec<usize>,
    panels: Vec<RollPanel>,
    edges: Vec<[usize; 2]>,
    radius_m: f64,
    turn_degrees: f64,
    press_gain: f64,
    take_formed_rest: bool,
    pub(crate) after_drape_frames: usize,
    pub(crate) forming_frames: usize,
}

#[derive(Deserialize)]
struct RollPanel {
    curve: Vec<[f64; 2]>,
    facing: bool,
    vertices: Vec<PositionTarget>,
}

#[derive(Deserialize)]
struct PositionTarget {
    vertex: usize,
    weight: f64,
    stand: bool,
}

struct Pose<'a> {
    body: &'a SurfaceMesh,
    state: &'a State,
    mesh: &'a Mesh,
    neckline: &'a [usize],
    body_center_z: f64,
    radius: f64,
    turn: f64,
}

impl SourcePlan {
    pub(crate) fn derive(
        &self,
        mesh: &mut Mesh,
        state: &State,
        body: &SurfaceMesh,
    ) -> Result<Probe, String> {
        if self.neckline.len() < 6
            || self.panels.len() != 2
            || self.support_local >= 3
            || self
                .neckline
                .iter()
                .chain(self.support.iter())
                .any(|&i| i >= state.x.len())
            || self
                .neckline
                .windows(2)
                .any(|p| mesh.uv[p[0]].x >= mesh.uv[p[1]].x)
            || self.panels.iter().any(|panel| {
                panel.curve.len() < 2 || panel.curve.windows(2).any(|p| p[0][0] >= p[1][0])
            })
        {
            return Err("The authored roll is missing a sewn neckline or a source guide".into());
        }
        let y_samples = self
            .neckline
            .iter()
            .map(|&i| state.x[i].y)
            .collect::<Vec<_>>();
        let neckline_y = y_samples.iter().sum::<f64>() / y_samples.len() as f64;
        let body_z = body
            .vertices
            .iter()
            .filter(|p| p.x.abs() < 0.09 && (p.y - neckline_y).abs() < 0.025)
            .map(|p| p.z)
            .collect::<Vec<_>>();
        if body_z.len() < 2 {
            return Err("Collar neckline has no corresponding mannequin section".into());
        }
        let body_center_z = (body_z.iter().copied().fold(f64::INFINITY, f64::min)
            + body_z.iter().copied().fold(f64::NEG_INFINITY, f64::max))
            * 0.5;
        let pose = Pose {
            body,
            state,
            mesh,
            neckline: &self.neckline,
            body_center_z,
            radius: self.radius_m,
            turn: self.turn_degrees.to_radians(),
        };
        let shell = self
            .panels
            .iter()
            .find(|p| !p.facing)
            .ok_or("No collar shell roll")?;
        let mut targets = Vec::new();
        for panel in &self.panels {
            for source in &panel.vertices {
                let start = *state
                    .x
                    .get(source.vertex)
                    .ok_or("Unknown source collar forming point")?;
                let goal = if source.stand {
                    start
                } else {
                    pose.outside(
                        pose.rest_target(mesh.uv[source.vertex], panel, shell)?,
                        0.005,
                    )
                };
                let out_direction =
                    DVec3::new(goal.x, 0., goal.z - body_center_z).normalize_or_zero();
                let way = if source.stand {
                    start
                } else {
                    pose.outside(
                        DVec3::new(goal.x, goal.y.max(start.y), goal.z) + 0.013 * out_direction,
                        0.012,
                    )
                };
                let cap =
                    |target: DVec3| (start + (target - start).clamp_length_max(0.095)).to_array();
                targets.push(Target {
                    vertex: source.vertex,
                    target: cap(goal),
                    clearance_waypoint: cap(way),
                    weight: source.weight,
                });
            }
        }
        targets.sort_by_key(|target| target.vertex);
        if targets.windows(2).any(|p| p[0].vertex == p[1].vertex) {
            return Err("Repeated source forming targets".into());
        }
        let edges = self
            .edges
            .iter()
            .map(|&[a, b]| [a.min(b), a.max(b)])
            .collect::<BTreeSet<_>>();
        let mut target_angles = Vec::new();
        let target_pos = |vertex: usize| {
            let panel = self
                .panels
                .iter()
                .find(|panel| panel.vertices.iter().any(|t| t.vertex == vertex));
            // The input collar charts have distinct vertical origins. Use their exact source ranges
            // when the crease includes a nearby interior vertex that isn't itself a shaped sample.
            let uv = mesh.uv[vertex];
            let panel = panel.unwrap_or_else(|| {
                self.panels
                    .iter()
                    .min_by(|a, b| {
                        (curve_at(&a.curve, uv.x) - uv.y)
                            .abs()
                            .total_cmp(&(curve_at(&b.curve, uv.x) - uv.y).abs())
                    })
                    .expect("validated roll panels")
            });
            pose.rest_target(uv, panel, shell)
        };
        for (i, hinge) in mesh.hinges.iter().enumerate() {
            let [a, b, c, d] = hinge.vertices;
            if !edges.contains(&[a.min(b), a.max(b)]) {
                continue;
            }
            let [pa, pb, pc, pd] = [
                target_pos(a)?,
                target_pos(b)?,
                target_pos(c)?,
                target_pos(d)?,
            ];
            let tangent = (pb - pa).normalize();
            let first = tangent.cross(pc - pa).normalize();
            let second = (pd - pa).cross(tangent).normalize();
            let measured = first.cross(second).dot(tangent).atan2(first.dot(second));
            if !measured.is_finite() {
                return Err("The source collar crease has degenerate rest geometry".into());
            }
            target_angles.push((
                i,
                measured.abs().min(145_f64.to_radians()).copysign(measured),
            ));
        }
        if target_angles.len() != edges.len() {
            return Err("An authored collar roll is not an incident cloth edge".into());
        }
        for (i, angle) in target_angles {
            mesh.hinges[i].rest_angle = angle;
            mesh.hinges[i].weight *= 22.;
        }
        Ok(Probe {
            support: self.support,
            support_local: self.support_local,
            targets,
            stiffness: 7200.,
            frames: self.forming_frames,
            press_edges: if self.take_formed_rest {
                self.edges.clone()
            } else {
                Vec::new()
            },
            press_gain: self.press_gain,
        })
    }
}

fn curve_at(curve: &[[f64; 2]], x: f64) -> f64 {
    let i = curve
        .partition_point(|p| p[0] <= x)
        .clamp(1, curve.len() - 1);
    let [a, b] = [curve[i - 1], curve[i]];
    let dx = b[0] - a[0];
    let offset = (x - a[0]).clamp(
        if i == 1 { -0.012 } else { 0. },
        dx + if i == curve.len() - 1 { 0.012 } else { 0. },
    );
    a[1] + (b[1] - a[1]) * offset / dx
}

impl Pose<'_> {
    fn rest_target(
        &self,
        uv: DVec2,
        panel: &RollPanel,
        shell: &RollPanel,
    ) -> Result<DVec3, String> {
        let x = uv.x;
        let j = self
            .neckline
            .partition_point(|&i| self.mesh.uv[i].x <= x)
            .clamp(1, self.neckline.len() - 1);
        let [a, b] = [self.neckline[j - 1], self.neckline[j]];
        let [pa, pb] = [self.mesh.uv[a], self.mesh.uv[b]];
        let dx = pb.x - pa.x;
        let t = (x - pa.x).clamp(
            if j == 1 { -0.021 } else { 0. },
            dx + if j == self.neckline.len() - 1 {
                0.021
            } else {
                0.
            },
        ) / dx;
        let neck = self.state.x[a].lerp(self.state.x[b], t);
        let chart_neck = pa.lerp(pb, t).y;
        let height = (curve_at(&shell.curve, x) - chart_neck).clamp(0.019, 0.030);
        let delta = uv.y - curve_at(&panel.curve, x);
        let radial = DVec3::new(neck.x, 0., neck.z - self.body_center_z).normalize_or_zero();
        if radial == DVec3::ZERO {
            return Err("Roll point has no mannequin outward direction".into());
        }
        let tilt = 12_f64.to_radians();
        let stand = tilt.sin() * radial + tilt.cos() * DVec3::Y;
        let across = tilt.cos() * radial - tilt.sin() * DVec3::Y;
        let theta = (delta / self.radius).clamp(0., self.turn);
        let tail = (delta - self.radius * self.turn).max(0.);
        let along = height + delta.min(0.) + self.radius * theta.sin() + tail * theta.cos();
        let outward = self.radius * (1. - theta.cos()) + tail * theta.sin();
        let facing_offset = if panel.facing { 0.003 } else { 0. };
        Ok(neck + along * stand + outward * across
            - facing_offset * (theta.cos() * across - theta.sin() * stand))
    }

    fn outside(&self, target: DVec3, padding: f64) -> DVec3 {
        let radial = DVec3::new(target.x, 0., target.z - self.body_center_z);
        let normal = radial.normalize_or_zero();
        if normal == DVec3::ZERO {
            return target;
        }
        let lateral = DVec3::new(-normal.z, 0., normal.x);
        let center = DVec3::new(0., 0., self.body_center_z);
        let mut support = radial.length();
        for &[a, b, c] in &self.body.triangles {
            let [a, b, c] = [a, b, c].map(|i| self.body.vertices[i] - center);
            let [ax, bx, cx] = [a, b, c].map(|position| lateral.dot(position));
            let determinant = (bx - ax) * (c.y - a.y) - (cx - ax) * (b.y - a.y);
            if determinant.abs() < 1e-10 {
                continue;
            }
            let wb = ((-ax) * (c.y - a.y) - (target.y - a.y) * (cx - ax)) / determinant;
            let wc = ((bx - ax) * (target.y - a.y) + (b.y - a.y) * ax) / determinant;
            let wa = 1. - wb - wc;
            if wb.min(wc).min(wa) < 0. {
                continue;
            }
            support = support.max(normal.dot(a * wa + b * wb + c * wc) + padding);
        }
        center + support * normal + DVec3::Y * target.y
    }
}
