use fashioncraft::{garment::CompiledGarment, model::State};
use glam::DVec3;
use serde::Deserialize;
use std::collections::BTreeSet;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SourceTurn {
    pub(crate) after_operation: u32,
    panel_id: String,
    opposed_panel_id: String,
    edges: Vec<[usize; 2]>,
    tips: Vec<usize>,
    angle_degrees: f64,
    weight_scale: f64,
    toward_body: bool,
    #[serde(default)]
    keep_press_during_drape: bool,
}

pub(crate) struct Turn {
    retain_press: bool,
    hinges: Vec<(usize, f64, bool)>,
    opposite_offset: isize,
    angle: f64,
    toward_body: bool,
}

impl SourceTurn {
    pub(crate) fn prepare(
        &self,
        garment: &CompiledGarment,
        hem: &[[usize; 2]],
    ) -> Result<Turn, String> {
        let panel = garment
            .panels
            .iter()
            .find(|p| p.id == self.panel_id)
            .ok_or("Missing yoke fold piece")?;
        let opposed = garment
            .panels
            .iter()
            .find(|p| p.id == self.opposed_panel_id)
            .ok_or("Missing paired yoke fold ply")?;
        if panel.id == opposed.id
            || panel.vertices.len() != opposed.vertices.len()
            || !(30. ..=145.).contains(&self.angle_degrees)
            || !(0.5..=4.).contains(&self.weight_scale)
            || self.edges.is_empty()
            || self.edges.len() > 100
            || self.tips.is_empty()
        {
            return Err(
                "A yoke turn requires two matching cloth plies and a bounded physical crease"
                    .into(),
            );
        }
        let delta = opposed.vertices.start as isize - panel.vertices.start as isize;
        let uv = &garment.mesh.uv;
        let translation = uv[opposed.vertices.start] - uv[panel.vertices.start];
        if panel
            .vertices
            .clone()
            .zip(opposed.vertices.clone())
            .any(|(a, b)| (uv[b] - uv[a]).distance(translation) > 0.00015)
        {
            return Err("A yoke turn requires matching material knots on both plies".into());
        }
        let key = |a: usize, b: usize| [a.min(b), a.max(b)];
        let tips: BTreeSet<_> = self.tips.iter().copied().collect();
        let declared: BTreeSet<_> = hem.iter().map(|&[a, b]| key(a, b)).collect();
        let mut edges: BTreeSet<_> = self.edges.iter().map(|&[a, b]| key(a, b)).collect();
        if edges.len() != self.edges.len()
            || !edges.is_subset(&declared)
            || !tips.iter().all(|i| panel.vertices.contains(i))
        {
            return Err(
                "A yoke turn must refer to existing unique material crease edges and raw tips"
                    .into(),
            );
        }
        let mut hinges = Vec::new();
        for (index, h) in garment.mesh.hinges.iter().enumerate() {
            let [a, b, c, d] = h.vertices;
            if !edges.remove(&key(a, b)) {
                continue;
            }
            if !h.vertices.iter().all(|i| panel.vertices.contains(i))
                || tips.contains(&c) == tips.contains(&d)
            {
                return Err(
                    "Every yoke turn edge needs a retained shell triangle and a raw cut triangle"
                        .into(),
                );
            }
            hinges.push((index, h.weight * self.weight_scale, tips.contains(&c)));
        }
        if !edges.is_empty() {
            return Err("Some yoke turn edges have no physical hinge".into());
        }
        Ok(Turn {
            retain_press: self.keep_press_during_drape,
            hinges,
            opposite_offset: delta,
            angle: self.angle_degrees.to_radians(),
            toward_body: self.toward_body,
        })
    }
}

impl Turn {
    pub(crate) fn retained_hinges(&self) -> impl Iterator<Item = usize> + '_ {
        self.hinges
            .iter()
            .filter(|_| self.retain_press)
            .map(|&(i, _, _)| i)
    }

    pub(crate) fn apply(&self, garment: &mut CompiledGarment, state: &State) -> Result<(), String> {
        for &(index, weight, raw_is_c) in &self.hinges {
            let hinge = &mut garment.mesh.hinges[index];
            let [i, j, _, _] = hinge.vertices;
            let [a, b, c, d] = hinge.vertices.map(|i| state.x[i]);
            let edge = (b - a).normalize_or_zero();
            let root = (a + b) * 0.5;
            let surface = if raw_is_c { d } else { c };
            let inward = ((surface - root) - edge * (surface - root).dot(edge)).normalize_or_zero();
            let normal = edge.cross(inward);
            if !normal.is_finite() || normal.length_squared() < 0.5 {
                return Err("A turned yoke crease lost its cloth face".into());
            }
            let opposite = |i: usize| state.x[i.checked_add_signed(self.opposite_offset).unwrap()];
            let toward = (opposite(i) + opposite(j)) * 0.5 - root;
            let projected = toward.dot(normal);
            let reference = if projected.abs() > 0.0003 {
                toward
            } else {
                let outward = DVec3::new(root.x, 0., root.z - 0.027);
                if self.toward_body { -outward } else { outward }
            };
            let signed_normal = normal * reference.dot(normal).signum();
            let fake = root + self.angle.sin() * signed_normal - self.angle.cos() * inward;
            let first = edge
                .cross(if raw_is_c { fake - a } else { c - a })
                .normalize_or_zero();
            let second = (if raw_is_c { d - a } else { fake - a })
                .cross(edge)
                .normalize_or_zero();
            let sign = first.cross(second).dot(edge).signum();
            hinge.rest_angle = self.angle.copysign(sign);
            hinge.weight = weight;
        }
        Ok(())
    }
}
