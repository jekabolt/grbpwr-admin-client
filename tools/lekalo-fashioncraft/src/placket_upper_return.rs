//! Hold the two existing placket creases while the upper button takes its load.
use crate::input;
use fashioncraft::{garment::CompiledGarment, model::State};
use serde::Deserialize;
use std::{collections::BTreeMap, ops::Range};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Source {
    panel_id: String,
    button_id: String,
    raw_tip: usize,
    outward_face: [usize; 3],
    creases: [[usize; 2]; 2],
}

pub(crate) struct Press {
    original: Vec<(usize, f64, f64)>,
    outward_face: [usize; 3],
    raw_tip: usize,
}

impl Source {
    pub(crate) fn apply(
        &self,
        garment: &mut CompiledGarment,
        state: &State,
        hem_creases: &[[usize; 2]],
        closures: Range<usize>,
        stiffness: &BTreeMap<String, f64>,
    ) -> Result<Option<Press>, String> {
        let panel = garment.panels.iter().find(|panel| panel.id == self.panel_id)
            .ok_or("The upper placket press requires its authored panel")?;
        let upper_button = garment.seams[closures].iter().find(|seam| {
            let id = input::client_button_id(&seam.id);
            id == Some(self.button_id.as_str()) && stiffness.contains_key(&self.button_id)
        }).ok_or("The upper placket press requires the existing finishing button")?;
        if !upper_button.probes.iter().flat_map(|point| &point.terms)
            .any(|&(vertex, _)| panel.vertices.contains(&vertex))
            || self.creases[0] == self.creases[1]
        {
            return Err("The pressed return and upper button must share their authored placket".into());
        }
        let (_, outward_face) = input::surface_face(garment, self.outward_face)
            .filter(|(face_panel, face)| face_panel.id == self.panel_id && *face == self.outward_face)
            .ok_or("The upper placket press needs the wound shell surface next to the return")?;
        if !panel.vertices.contains(&self.raw_tip)
            || !self.creases[0].iter().all(|index| outward_face.contains(index))
        {
            return Err("The upper return must join the marked lower press surface".into());
        }
        let [a, b, c] = outward_face.map(|i| state.x[i]);
        let outward = (b - a).cross(c - a).normalize_or_zero();
        let outward_depth = (state.x[self.raw_tip] - a).dot(outward);
        if outward.length_squared() < 0.5 || outward_depth >= -0.003 {
            return Ok(None);
        }
        let edge = |[a, b]: [usize; 2]| [a.min(b), a.max(b)];
        let mut captured = Vec::with_capacity(self.creases.len());
        for crease in self.creases.map(edge) {
            let (index, hinge) = garment.mesh.hinges.iter().enumerate().find(|(_, hinge)| {
                let [a, b, _, _] = hinge.vertices;
                edge([a, b]) == crease
            }).ok_or("The upper placket press needs a real bend hinge")?;
            if !hem_creases.iter().copied().map(edge).any(|authored| authored == crease)
                || hinge.vertices.iter().any(|vertex| !panel.vertices.contains(vertex))
                || !hinge.vertices[2..].contains(&self.raw_tip)
            {
                return Err("The upper placket press can only hold its marked raw return".into());
            }
            let [a, b, c, d] = hinge.vertices.map(|vertex| state.x[vertex]);
            let axis = (b - a).normalize_or_zero();
            let left = axis.cross(c - a).normalize_or_zero();
            let right = (d - a).cross(axis).normalize_or_zero();
            if axis.length_squared() < 0.5 || left.length_squared() < 0.5 || right.length_squared() < 0.5 {
                return Ok(None);
            }
            let angle = left.cross(right).dot(axis).atan2(left.dot(right));
            captured.push((index, hinge.weight, hinge.rest_angle, angle));
        }
        if std::env::var_os("LEKALO_STAGE_LAST_VERBOSE").is_some() {
            eprintln!("Upper placket press retained {} marked hinges during button finishing, tip depth {:.2}mm", captured.len(), 1000. * outward_depth);
        }
        for &(index, weight, _, angle) in &captured {
            let hinge = &mut garment.mesh.hinges[index];
            hinge.weight = weight * 4.;
            hinge.rest_angle = angle;
        }
        Ok(Some(Press {
            original: captured.into_iter().map(|(index, weight, rest, _)| (index, weight, rest)).collect(),
            outward_face,
            raw_tip: self.raw_tip,
        }))
    }
}

impl Press {
    pub(crate) fn release(self, garment: &mut CompiledGarment, state: &State) {
        let [a, b, c] = self.outward_face.map(|i| state.x[i]);
        let outward = (b - a).cross(c - a).normalize_or_zero();
        let depth = (state.x[self.raw_tip] - a).dot(outward);
        let turned = outward.length_squared() > 0.5 && depth < -0.002;
        for (index, weight, rest_angle) in self.original {
            let hinge = &mut garment.mesh.hinges[index];
            hinge.weight = weight;
            if !turned { hinge.rest_angle = rest_angle; }
        }
        if std::env::var_os("LEKALO_STAGE_LAST_VERBOSE").is_some() {
            eprintln!("Upper placket press released before interaction; retained fold={turned}, tip depth {:.2}mm", 1000. * depth);
        }
    }
}
