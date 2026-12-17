use fashioncraft::{
    model::{Mesh, State},
    vbd::{Grab, grab::PatchAttachment},
};
use glam::DVec3;
use serde::Deserialize;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Probe {
    pub(crate) support: [usize; 3],
    pub(crate) support_local: usize,
    pub(crate) targets: Vec<Target>,
    pub(crate) stiffness: f64,
    pub(crate) frames: usize,
    #[serde(default)]
    pub(crate) press_edges: Vec<[usize; 2]>,
    #[serde(default)]
    pub(crate) press_gain: f64,
}

#[derive(Deserialize)]
pub(crate) struct Target {
    pub(crate) vertex: usize,
    pub(crate) target: [f64; 3],
    pub(crate) clearance_waypoint: [f64; 3],
    pub(crate) weight: f64,
}

impl Probe {
    pub(crate) fn press_formed_cloth(&self, mesh: &mut Mesh, state: &State) -> Result<(), String> {
        if !self.press_gain.is_finite() || !(1.0..=4.0).contains(&self.press_gain) {
            return Err("Invalid contact-curvature retention gain".into());
        }
        let key = |[a, b]: [usize; 2]| [usize::min(a, b), usize::max(a, b)];
        let mut edges = self
            .press_edges
            .iter()
            .copied()
            .map(key)
            .collect::<std::collections::BTreeSet<_>>();
        for hinge in &mut mesh.hinges {
            let [a, b, _, _] = hinge.vertices;
            if !edges.remove(&key([a, b])) {
                continue;
            }
            let [a, b, c, d] = hinge.vertices.map(|index| state.x[index]);
            let tangent = (b - a).normalize();
            let first = tangent.cross(c - a).normalize();
            let second = (d - a).cross(tangent).normalize();
            let measured = first.cross(second).dot(tangent).atan2(first.dot(second));
            if !measured.is_finite() {
                return Err("A source roll hinge degenerated during posing".into());
            }
            hinge.rest_angle = measured.abs().min(145_f64.to_radians()).copysign(measured);
            hinge.weight *= self.press_gain;
        }
        if !edges.is_empty() {
            return Err("A source roll edge lacks a two-face cloth hinge".into());
        }
        Ok(())
    }

    pub(crate) fn grab_at(&self, original: &[DVec3], frame: usize) -> Option<Grab> {
        let step = frame as f64 / self.frames as f64;
        if step >= 0.82 {
            return None;
        }
        let anchor = original[self.support[self.support_local]];
        let mut weights = [0.; 3];
        weights[self.support_local] = 1.;
        let total: f64 = self.targets.iter().map(|target| target.weight).sum();
        let smooth = |t: f64| {
            let t = t.clamp(0., 1.);
            t * t * (3. - 2. * t)
        };
        let patch = self
            .targets
            .iter()
            .map(|target| {
                let start = original[target.vertex];
                let waypoint = DVec3::from_array(target.clearance_waypoint);
                let goal = DVec3::from_array(target.target);
                let at = if step < 0.23 {
                    start.lerp(waypoint, smooth(step / 0.23))
                } else {
                    waypoint.lerp(goal, smooth((step - 0.23) / 0.31))
                };
                PatchAttachment {
                    vertex: target.vertex,
                    offset: at - anchor,
                    weight: target.weight / total,
                }
            })
            .collect();
        Some(Grab {
            vertices: self.support,
            weights,
            target: anchor,
            patch,
            stiffness: self.stiffness * smooth(1. - (step - 0.67).max(0.) / 0.15),
        })
    }
}
