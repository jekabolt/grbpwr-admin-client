use crate::collar_live::SourcePlan;
use crate::fabric;
use crate::late_cloth::{Construction, LateCloth};
use crate::placket_forming::PlacketForming;
use fashioncraft::{
    avatar::SurfaceMesh,
    garment::{
        CompiledGarment,
        seam::{CompiledSeam, DEFAULT_SEAM_STIFFNESS, StitchPoint, StitchSample},
        template::{CompiledLine, FabricProperties, PanelRange, TACK_STIFFNESS},
    },
    model::{Hinge, Material, Mesh, State, Triangle},
    vbd::DEFAULT_MAX_SUBSTEPS,
};
use glam::{DMat2, DVec2, DVec3};
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet};

pub(crate) const COLLAR_FACING_PREFIX: &str = "collar-facing:";
pub(crate) const LAYER_TACK_PREFIX: &str = "layer-tack:";
pub(crate) const CONTACT_LAYER_TACK_PREFIX: &str = "layer-tack:contact:";
pub(crate) const CONTACT_BUTTON_PREFIX: &str = "tack:contact:";
const REGULAR_BUTTON_ESCAPE: &str = "tack:ordinary:";
pub(crate) const CONTACT_SEWING_PREFIX: &str = "layer-tack:contact:seam:";
pub(crate) const LATE_CONSTRUCTION_PREFIX: &str = "construction:";
const COLLAR_FACING_STITCH_N_PER_M: f64 = 300.;

#[derive(Deserialize)]
pub(crate) struct Vertex {
    pub(crate) flat: [f64; 2],
    world: [f64; 3],
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Panel {
    pub(crate) id: String,
    pub(crate) vertex_start: usize,
    pub(crate) vertex_count: usize,
    // The Workbench label is metadata. Version 1 uses the upstream default fabric.
    #[serde(rename = "material")]
    _material: Option<String>,
}

#[derive(Deserialize)]
pub(crate) struct Seam {
    pub(crate) id: String,
    pub(crate) operation: u32,
    pub(crate) pairs: Vec<[usize; 2]>,
    #[serde(rename = "chainMetrics")]
    pub(crate) chain_metrics: Option<SeamChainMetrics>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SeamChainMetrics {
    lengths_m: [f64; 2],
    weights_m: Vec<f64>,
}

#[derive(Deserialize)]
struct Attachment {
    vertices: [usize; 3],
    weights: [f64; 3],
}

#[derive(Deserialize)]
struct Closure {
    id: String,
    a: Attachment,
    b: Attachment,
    #[serde(default, rename = "retainContact")]
    retain_contact: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LayerTack {
    #[serde(flatten)]
    stitch: Closure,
    after_operation: Option<u32>,
}

#[derive(Deserialize)]
struct Body {
    vertices: Vec<[f64; 3]>,
    triangles: Vec<[usize; 3]>,
}

#[derive(Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) enum ClosureTiming {
    BeforeAssembly,
    #[default]
    AfterAssembly,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PanelFabric {
    preset: String,
    grain_degrees: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SewingApproach {
    pub(crate) frames: usize,
    pub(crate) stiffness_scale: f64,
}

#[derive(Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(crate) struct Options {
    pub(crate) sewing_approach_by_operation: BTreeMap<u32, Vec<SewingApproach>>,
    contact_layer_tack_ids: BTreeSet<String>,
    contact_sewing_operations: BTreeSet<u32>,
    contact_lap_sewing_operations: BTreeSet<u32>,
    pub(crate) allowance_seating: Option<crate::allowance_seating::Source>,
    pub(crate) yoke_turns: Vec<crate::yoke_turn::SourceTurn>,
    pub(crate) cuff_crease_press: Option<crate::cuff_press::SourcePress>,
    pub(crate) collar_needle_follow: Option<crate::collar_needle_follow::Source>,
    pub(crate) collar_forming: Option<SourcePlan>,
    pub(crate) drape_contact_distance_m: BTreeMap<String, f64>,
    pub(crate) placket_forming: Option<PlacketForming>,
    pub(crate) placket_upper_return: Option<crate::placket_upper_return::Source>,
    pub(crate) assembly_front_panels: Option<[String; 2]>,
    pub(crate) sewing_frames_per_operation: usize,
    pub(crate) sewing_frames_by_operation: BTreeMap<u32, usize>,
    pub(crate) drape_frames: usize,
    pub(crate) frame_every: usize,
    pub(crate) iterations: usize,
    pub(crate) max_substeps: usize,
    pub(crate) drape_fabric: Option<String>,
    panel_fabrics: BTreeMap<String, PanelFabric>,
    pub(crate) closure_timing: ClosureTiming,
    pub(crate) closure_after_operation: Option<u32>,
    #[serde(rename = "closureFinishingStiffnessNPerM")]
    pub(crate) closure_finishing_stiffness_n_per_m: BTreeMap<String, f64>,
    pub(crate) hold_panels_until_first_seam: Vec<String>,
    pub(crate) stage_panels_until_first_seam: Vec<String>,
    pub(crate) pinned_vertices: Vec<usize>,
    pub(crate) hem_creases: Vec<[usize; 2]>,
    pub(crate) pressed_allowance_creases: Vec<[usize; 2]>,
    pub(crate) fabric_fold_creases: Vec<FabricFoldCrease>,
    pub(crate) late_cloth_after_operation: Option<u32>,
    pub(crate) press_seams: BTreeMap<String, f64>,
    pub(crate) press_seam_shell_sides: BTreeMap<String, [i8; 2]>,
    pub(crate) interfacing_coverage: BTreeMap<String, f64>,
    pub(crate) quilting_padding_mm: BTreeMap<String, f64>,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            sewing_approach_by_operation: BTreeMap::new(),
            contact_layer_tack_ids: BTreeSet::new(),
            contact_sewing_operations: BTreeSet::new(),
            contact_lap_sewing_operations: BTreeSet::new(),
            allowance_seating: None,
            yoke_turns: Vec::new(),
            cuff_crease_press: None,
            collar_needle_follow: None,
            collar_forming: None,
            drape_contact_distance_m: BTreeMap::new(),
            placket_forming: None,
            placket_upper_return: None,
            assembly_front_panels: None,
            sewing_frames_per_operation: 12,
            sewing_frames_by_operation: BTreeMap::new(),
            drape_frames: 60,
            frame_every: 4,
            iterations: 16,
            max_substeps: DEFAULT_MAX_SUBSTEPS,
            drape_fabric: None,
            panel_fabrics: BTreeMap::new(),
            closure_timing: ClosureTiming::default(),
            closure_after_operation: None,
            closure_finishing_stiffness_n_per_m: BTreeMap::new(),
            hold_panels_until_first_seam: Vec::new(),
            stage_panels_until_first_seam: Vec::new(),
            pinned_vertices: Vec::new(),
            hem_creases: Vec::new(),
            pressed_allowance_creases: Vec::new(),
            fabric_fold_creases: Vec::new(),
            late_cloth_after_operation: None,
            press_seams: BTreeMap::new(),
            press_seam_shell_sides: BTreeMap::new(),
            interfacing_coverage: BTreeMap::new(),
            quilting_padding_mm: BTreeMap::new(),
        }
    }
}

#[derive(Deserialize)]
struct ElasticLine {
    vertices: Vec<usize>,
    ratio: f64,
    strength: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Cord {
    vertices: [usize; 2],
    rest_m: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReinforcementZone {
    piece_id: String,
    outline_m: Vec<[f64; 2]>,
    stiffness: f64,
}

#[derive(Deserialize)]
pub(crate) struct Request {
    version: u32,
    vertices: Vec<Vertex>,
    triangles: Vec<[usize; 3]>,
    panels: Vec<Panel>,
    seams: Vec<Seam>,
    #[serde(default, rename = "zipperRails")]
    zipper_rails: Vec<crate::zipper::Rail>,
    #[serde(default, rename = "elasticLines")]
    elastic_lines: Vec<ElasticLine>,
    #[serde(default)]
    cords: Vec<Cord>,
    #[serde(default, rename = "reinforcementZones")]
    reinforcement_zones: Vec<ReinforcementZone>,
    #[serde(default)]
    closures: Vec<Closure>,
    #[serde(default, rename = "facingTacks")]
    facing_tacks: Vec<Closure>,
    #[serde(default, rename = "layerTacks")]
    layer_tacks: Vec<LayerTack>,
    body: Body,
    #[serde(default, rename = "lateCloth")]
    late_cloth: Option<LateCloth>,
    #[serde(default)]
    options: Options,
}

pub(crate) struct Prepared {
    pub(crate) garment: CompiledGarment,
    pub(crate) body: SurfaceMesh,
    pub(crate) zipper_rails: Vec<crate::zipper::Rail>,
    pub(crate) stages: BTreeMap<u32, Vec<CompiledSeam>>,
    pub(crate) closures: Vec<CompiledSeam>,
    pub(crate) facing_tacks: Vec<CompiledSeam>,
    pub(crate) layer_tack_count: usize,
    pub(crate) staged_layer_tacks: BTreeMap<u32, Vec<CompiledSeam>>,
    pub(crate) drape_fabric: Option<FabricProperties>,
    pub(crate) panel_fabrics: Vec<Option<FabricProperties>>,
    pub(crate) press_hinges: Vec<Hinge>,
    pub(crate) chain_count: usize,
    pub(crate) interfacing_coverage: Vec<f64>,
    pub(crate) quilting_padding_mm: Vec<f64>,
    pub(crate) options: Options,
}

impl Request {
    pub(crate) fn take_late_cloth(&mut self) -> Result<Option<Construction>, String> {
        let Some(late) = self.late_cloth.take() else {
            return Ok(None);
        };
        let base = late.base_vertex_count;
        let triangle_count = late.base_triangle_count;
        if base == 0
            || base >= self.vertices.len()
            || triangle_count == 0
            || triangle_count >= self.triangles.len()
        {
            return Err("Invalid cloth topology before finishing".into());
        }
        let panels = self
            .panels
            .partition_point(|panel| panel.vertex_start < base);
        if panels == 0
            || panels == self.panels.len()
            || late
                .seam_stiffness
                .keys()
                .any(|operation| !self.seams.iter().any(|seam| seam.operation == *operation))
        {
            return Err("The folded cloth refers to an unknown panel or operation".into());
        }
        let cloth = self.vertices.split_off(base);
        let faces = self.triangles.split_off(triangle_count);
        let finishing_panels = self.panels.split_off(panels);
        late.prepare(cloth, finishing_panels, faces, &self.panels)
            .map(Some)
    }

    pub(crate) fn compile(mut self) -> Result<Prepared, String> {
        crate::zipper::validate(&self.zipper_rails, &self.seams, self.vertices.len())?;
        for rail in &mut self.zipper_rails {
            rail.retain_contact(
                &self.options.contact_sewing_operations,
                &self.options.contact_lap_sewing_operations,
            );
        }
        if let Some(plan) = &self.options.allowance_seating {
            plan.validate_routes(
                self.seams.iter().map(|seam| (seam.operation, seam.pairs.as_slice())),
                &self.options.pressed_allowance_creases,
            )?;
        }
        if self.version != 1 {
            return Err(format!(
                "Unsupported simulation request version {}",
                self.version
            ));
        }
        if !(1..=1200).contains(&self.options.sewing_frames_per_operation)
            || self.options.drape_frames > 1200
            || !(1..=1200).contains(&self.options.frame_every)
            || (self.seams.is_empty()
                && self.closures.is_empty()
                && self.facing_tacks.is_empty()
                && self.layer_tacks.is_empty()
                && self.options.drape_frames == 0)
        {
            return Err("Invalid frame counts for sewing, drape or output".into());
        }
        if self.facing_tacks.len() > 64 {
            return Err("The collar facing supports up to 64 stitch stations".into());
        }
        if self.layer_tacks.len() > 64 {
            return Err("Linked layers support up to 64 internal stitch stations".into());
        }
        if !(2..=32).contains(&self.options.iterations) {
            return Err("Solver iterations must be between 2 and 32".into());
        }
        if !(1..=DEFAULT_MAX_SUBSTEPS).contains(&self.options.max_substeps) {
            return Err(format!(
                "Solver max substeps must be between 1 and {DEFAULT_MAX_SUBSTEPS}"
            ));
        }
        let drape_fabric = self
            .options
            .drape_fabric
            .as_deref()
            .map(fabric::resolve)
            .transpose()?;
        let body = SurfaceMesh {
            vertices: self
                .body
                .vertices
                .into_iter()
                .map(DVec3::from_array)
                .collect(),
            triangles: self.body.triangles,
        };
        body.validate()
            .map_err(|err| format!("Collision body: {err}"))?;

        let mut uv = Vec::with_capacity(self.vertices.len());
        let mut positions = Vec::with_capacity(self.vertices.len());
        for (index, vertex) in self.vertices.into_iter().enumerate() {
            let flat = DVec2::from_array(vertex.flat);
            let world = DVec3::from_array(vertex.world);
            if !flat.is_finite() || !world.is_finite() {
                return Err(format!("Cloth vertex {index} is not finite"));
            }
            uv.push(flat);
            positions.push(world);
        }
        let vertex_count = uv.len();
        let (mut panels, vertex_material) = panel_ranges(self.panels, vertex_count)?;
        let mut materials = vec![Material::default(); panels.len()];
        let mut panel_fabrics = vec![None; panels.len()];
        for (id, settings) in &self.options.panel_fabrics {
            if !settings.grain_degrees.is_finite() {
                return Err(format!("Invalid fabric grain for {id}"));
            }
            let panel = panels.iter().find(|panel| panel.id == *id)
                .ok_or_else(|| format!("Fabric refers to unknown panel {id}"))?;
            let properties = fabric::resolve(&settings.preset)?;
            materials[panel.material] = properties.bind(settings.grain_degrees);
            panel_fabrics[panel.material] = Some(properties);
        }
        let mut mesh = mesh_from_input(
            uv,
            self.triangles,
            &vertex_material,
            &mut panels,
            &materials,
        )?;

        apply_reinforcement_zones(&mut mesh, &panels, self.reinforcement_zones)?;
        set_hem_creases(
            &mut mesh,
            &positions,
            &self.options.hem_creases,
            &self.options.pressed_allowance_creases,
        )?;
        let mut stages = BTreeMap::<u32, Vec<CompiledSeam>>::new();
        let mut seam_ids = BTreeSet::new();
        if self
            .options
            .press_seam_shell_sides
            .iter()
            .any(|(id, sides)| {
                !self.options.press_seams.contains_key(id)
                    || sides.iter().any(|side| !matches!(side, -1 | 1))
            })
        {
            return Err("A pressed seam shell side must be -1 or 1 and name a pressed seam".into());
        }
        let edge_faces = (!self.options.press_seams.is_empty()).then(|| pressing_edges(&mesh));
        let mut press_hinges = Vec::new();
        let mut chain_count = 0;
        for mut seam in self.seams {
            chain_count += usize::from(seam.chain_metrics.is_some());
            if seam.id.is_empty() || !seam_ids.insert(seam.id.clone()) {
                return Err(format!("Missing or duplicate seam ID {:?}", seam.id));
            }
            if seam.id.starts_with(COLLAR_FACING_PREFIX)
                || seam.id.starts_with(LATE_CONSTRUCTION_PREFIX)
                || seam.id.starts_with(CONTACT_LAYER_TACK_PREFIX)
                || seam.id.starts_with(CONTACT_BUTTON_PREFIX)
            {
                return Err(format!("Reserved sewing operation seam ID {:?}", seam.id));
            }
            if let Some(strength) = self.options.press_seams.get(&seam.id) {
                if !strength.is_finite() || !(1.0..=20.0).contains(strength) {
                    return Err(format!("Invalid pressing strength for {}", seam.id));
                }
                let sides = self.options.press_seam_shell_sides.get(&seam.id).copied();
                if sides.is_some() {
                    validate_press_panels(&seam, &vertex_material)?;
                }
                let hinges = seam_press_hinges(
                    &mesh,
                    edge_faces.as_ref().unwrap(),
                    &seam.pairs,
                    *strength,
                    sides,
                );
                if hinges.is_empty() {
                    return Err(format!(
                        "The selected seam {} has no paired edges for pressing.",
                        seam.id
                    ));
                }
                press_hinges.extend(hinges);
            }
            let same_chart_contact = self
                .options
                .contact_sewing_operations
                .contains(&seam.operation);
            let lap_contact = self
                .options
                .contact_lap_sewing_operations
                .contains(&seam.operation);
            if same_chart_contact || lap_contact {
                let &[first, second] = seam
                    .pairs
                    .first()
                    .ok_or("A layered seam needs source pairs")?;
                if seam
                    .pairs
                    .iter()
                    .flatten()
                    .any(|&i| i >= vertex_material.len())
                {
                    return Err("A layered seam refers to an invalid cloth vertex".into());
                }
                let owner = [vertex_material[first], vertex_material[second]];
                if owner[0] == owner[1]
                    || seam
                        .pairs
                        .iter()
                        .any(|&[a, b]| [vertex_material[a], vertex_material[b]] != owner)
                {
                    return Err("A contact-preserving seam must join two material panels".into());
                }
                if same_chart_contact {
                    let shift = mesh.uv[first] - mesh.uv[second];
                    if seam
                        .pairs
                        .iter()
                        .any(|&[a, b]| (mesh.uv[a] - mesh.uv[b]).distance(shift) > 0.0002)
                    {
                        return Err(
                            "An overlapping seam must describe equivalent material stations".into(),
                        );
                    }
                }
                if lap_contact {
                    let [a, b] = seam
                        .chain_metrics
                        .as_ref()
                        .ok_or("A layered lap seam needs two authored sewing lengths")?
                        .lengths_m;
                    if !(0.95..=1.05).contains(&(a / b)) || a <= 0. || b <= 0. {
                        return Err(
                            "A contact-preserving lap seam must join compatible sewing lengths"
                                .into(),
                        );
                    }
                }
                seam.id = format!("{CONTACT_SEWING_PREFIX}{}", seam.id);
            }
            stages
                .entry(seam.operation)
                .or_default()
                .push(compile_seam(seam, &mesh.uv)?);
        }
        if self
            .options
            .contact_sewing_operations
            .iter()
            .chain(&self.options.contact_lap_sewing_operations)
            .any(|op| !stages.contains_key(op))
        {
            return Err("Contact-preserving seams must name existing sewing operations".into());
        }
        for (&operation, &frames) in &self.options.sewing_frames_by_operation {
            if !stages.contains_key(&operation) || !(1..=1200).contains(&frames) {
                return Err(format!(
                    "Invalid frame count for sewing operation {operation}"
                ));
            }
        }

        if self
            .options
            .press_seams
            .keys()
            .any(|id| !seam_ids.contains(id))
        {
            return Err("A pressing operation refers to an unknown seam".into());
        }
        let mut legacy_pins = vec![None; vertex_count];
        for &vertex in &self.options.pinned_vertices {
            if vertex >= vertex_count || legacy_pins[vertex].is_some() {
                return Err("Invalid or duplicate simulation pin".into());
            }
            legacy_pins[vertex] = Some(positions[vertex]);
        }
        mesh.pins.clone_from_slice(&legacy_pins);
        let mut interfacing_coverage = vec![0.0; panels.len()];
        for (id, &coverage) in &self.options.interfacing_coverage {
            if !coverage.is_finite() || !(0.0..=1.0).contains(&coverage) {
                return Err(format!("Invalid interfacing coverage for {id}"));
            }
            let panel = panels
                .iter()
                .find(|p| p.id == *id)
                .ok_or_else(|| format!("Interfacing refers to unknown panel {id}"))?;
            interfacing_coverage[panel.material] = coverage;
        }
        let mut quilting_padding_mm = vec![0.0; panels.len()];
        for (id, &padding) in &self.options.quilting_padding_mm {
            if !padding.is_finite() || !(2.0..=30.0).contains(&padding) {
                return Err(format!("Invalid quilting padding for {id}"));
            }
            let panel = panels
                .iter()
                .find(|p| p.id == *id)
                .ok_or_else(|| format!("Quilting refers to unknown panel {id}"))?;
            quilting_padding_mm[panel.material] = padding;
        }
        let mut lines = compile_elastic_lines(self.elastic_lines, &mesh.uv, &vertex_material)?;
        if self.cords.len() > 5_000 {
            return Err("Too many cord segments".into());
        }
        for cord in self.cords {
            let [a, b] = cord.vertices;
            if a == b || a >= vertex_count || b >= vertex_count || !(0.001..=5.).contains(&cord.rest_m) {
                return Err("Invalid cord segment".into());
            }
            // A slack lace applies no force until pulled tight.
            lines.push(CompiledLine { vertices: [a, b], rest: cord.rest_m, stiffness: 420. });
        }
        let garment = CompiledGarment {
            mesh,
            initial_state: State {
                x: positions.clone(),
                v: vec![DVec3::ZERO; vertex_count],
                time: 0.,
            },
            arrangement_positions: positions,
            legacy_pins,
            authored_holds: vec![false; vertex_count],
            inert: vec![false; vertex_count],
            layers: Vec::new(),
            solid: Vec::new(),
            pressure: Vec::new(),
            lines,
            materials,
            vertex_material,
            seams: Vec::new(),
            panels,
            warnings: Vec::new(),
        };
        let mut closure_ids = BTreeSet::new();
        let closures = self
            .closures
            .into_iter()
            .map(|closure| {
                if closure.id.is_empty() || !closure_ids.insert(closure.id.clone()) {
                    return Err(format!("Missing or duplicate closure ID {:?}", closure.id));
                }
                compile_closure(closure, &garment)
            })
            .collect::<Result<Vec<_>, _>>()?;
        for (id, stiffness) in &self.options.closure_finishing_stiffness_n_per_m {
            if !closure_ids.contains(id) {
                return Err(format!(
                    "Finishing stiffness refers to unknown closure {id}"
                ));
            }
            if !stiffness.is_finite() || *stiffness <= 0. {
                return Err(format!(
                    "Finishing stiffness for {id} must be finite and positive"
                ));
            }
        }
        if !closures.is_empty()
            && let Some(operation) = self.options.closure_after_operation
            && operation != 0
            && !stages.contains_key(&operation)
        {
            return Err(format!(
                "Fastening refers to missing sewing operation {operation}"
            ));
        }
        let mut facing_ids = BTreeSet::new();
        let mut facing_tacks = self
            .facing_tacks
            .into_iter()
            .map(|stitch| {
                if stitch.id.is_empty() || !facing_ids.insert(stitch.id.clone()) {
                    return Err(format!(
                        "Missing or duplicate collar facing stitch ID {:?}",
                        stitch.id
                    ));
                }
                compile_layer_stitch(
                    stitch,
                    &garment,
                    COLLAR_FACING_PREFIX,
                    COLLAR_FACING_STITCH_N_PER_M,
                )
            })
            .collect::<Result<Vec<_>, _>>()?;
        let layer_tack_count = self.layer_tacks.len();
        let mut layer_ids = BTreeSet::new();
        let mut contact_layers = self.options.contact_layer_tack_ids.clone();
        let mut staged_layer_tacks: BTreeMap<u32, Vec<CompiledSeam>> = BTreeMap::new();
        for LayerTack {
            stitch,
            after_operation,
        } in self.layer_tacks
        {
            if stitch.id.is_empty() || !layer_ids.insert(stitch.id.clone()) {
                return Err("Missing or duplicate layer stitch ID".into());
            }
            let prefix = if contact_layers.remove(&stitch.id) {
                CONTACT_LAYER_TACK_PREFIX
            } else {
                LAYER_TACK_PREFIX
            };
            let seam = compile_layer_stitch(stitch, &garment, prefix, 1200.)?;
            if let Some(operation) = after_operation {
                if !stages.contains_key(&operation) {
                    return Err(format!(
                        "Layer stitch refers to missing operation {operation}"
                    ));
                }
                staged_layer_tacks.entry(operation).or_default().push(seam);
            } else {
                facing_tacks.push(seam);
            }
        }
        if !contact_layers.is_empty() {
            return Err(
                "Contact-preserving layer stitches must refer to existing authored guides".into(),
            );
        }
        Ok(Prepared {
            garment,
            body,
            zipper_rails: self.zipper_rails,
            stages,
            closures,
            facing_tacks,
            layer_tack_count,
            staged_layer_tacks,
            drape_fabric,
            panel_fabrics,
            press_hinges,
            chain_count,
            interfacing_coverage,
            quilting_padding_mm,
            options: self.options,
        })
    }
}

pub(crate) fn surface_face(
    garment: &CompiledGarment,
    mut vertices: [usize; 3],
) -> Option<(&PanelRange, [usize; 3])> {
    vertices.sort_unstable();
    let panel = garment
        .vertex_material
        .get(vertices[0])
        .and_then(|owner| garment.panels.get(*owner))?;
    let face = garment.mesh.triangles[panel.triangles.clone()]
        .iter()
        .find(|face| {
            let mut candidate = face.vertices;
            candidate.sort_unstable();
            candidate == vertices
        })?;
    Some((panel, face.vertices))
}

pub(crate) fn barycentric(weights: [f64; 3]) -> Option<[f64; 3]> {
    let sum = weights.iter().sum::<f64>();
    if weights
        .iter()
        .any(|weight| !(-1e-8..=1. + 1e-8).contains(weight))
        || (sum - 1.).abs() > 1e-8
    {
        return None;
    }
    let weights = weights.map(|weight| weight.clamp(0., 1.));
    let sum = weights.iter().sum::<f64>();
    Some(weights.map(|weight| weight / sum))
}

fn compile_closure(closure: Closure, garment: &CompiledGarment) -> Result<CompiledSeam, String> {
    let mut terms = BTreeMap::<usize, f64>::new();
    for (attachment, sign) in [(closure.a, 1.), (closure.b, -1.)] {
        surface_face(garment, attachment.vertices)
            .ok_or_else(|| format!("Closure {} references a missing cloth triangle", closure.id))?;
        let weights = barycentric(attachment.weights)
            .ok_or_else(|| format!("Closure {} has invalid barycentric weights", closure.id))?;
        for (vertex, weight) in attachment.vertices.into_iter().zip(weights) {
            *terms.entry(vertex).or_default() += sign * weight;
        }
    }
    terms.retain(|_, weight| weight.abs() > 1e-12);
    let excess = terms.values().sum::<f64>();
    let first_weight = terms
        .values_mut()
        .next()
        .ok_or_else(|| format!("Closure {} connects the same material point", closure.id))?;
    *first_weight -= excess;
    let point = StitchPoint {
        terms: terms.into_iter().collect(),
    };
    // FashionCraft represents a button fastening as a one-sample tack in N/m.
    let prefix = if closure.retain_contact {
        CONTACT_BUTTON_PREFIX
    } else if closure.id.starts_with("contact:") || closure.id.starts_with("ordinary:") {
        REGULAR_BUTTON_ESCAPE
    } else {
        "tack:"
    };
    let compiled = CompiledSeam {
        id: format!("{prefix}{}", closure.id),
        samples: vec![StitchSample {
            point: point.clone(),
            weight_m: 1.,
            span: [0., 1.],
        }],
        probes: vec![point],
        guides: Vec::new(),
        pairs: Vec::new(),
        stiffness: TACK_STIFFNESS,
        lengths: [0.01; 2],
        notches: Vec::new(),
        torn: Vec::new(),
    };
    compiled.validate(garment.mesh.uv.len())?;
    Ok(compiled)
}

pub(crate) fn client_button_id(id: &str) -> Option<&str> {
    id.strip_prefix(CONTACT_BUTTON_PREFIX)
        .or_else(|| id.strip_prefix(REGULAR_BUTTON_ESCAPE))
        .or_else(|| id.strip_prefix("tack:"))
}

fn compile_layer_stitch(
    stitch: Closure,
    garment: &CompiledGarment,
    prefix: &str,
    stiffness: f64,
) -> Result<CompiledSeam, String> {
    let a = surface_face(garment, stitch.a.vertices).map(|(panel, _)| &panel.id);
    let b = surface_face(garment, stitch.b.vertices).map(|(panel, _)| &panel.id);
    if a.is_none() || b.is_none() || a == b {
        return Err(format!(
            "Layer stitch {} needs two different panels",
            stitch.id
        ));
    }
    let id = if stitch.retain_contact || prefix == CONTACT_LAYER_TACK_PREFIX {
        format!("{CONTACT_LAYER_TACK_PREFIX}guide:{}", stitch.id)
    } else if prefix == LAYER_TACK_PREFIX && stitch.id.starts_with("contact:") {
        format!("{LAYER_TACK_PREFIX}ordinary:{}", stitch.id)
    } else {
        format!("{prefix}{}", stitch.id)
    };
    let mut compiled = compile_closure(stitch, garment)?;
    compiled.id = id;
    compiled.stiffness = stiffness;
    Ok(compiled)
}

pub(crate) fn panel_ranges(
    panels: Vec<Panel>,
    vertex_count: usize,
) -> Result<(Vec<PanelRange>, Vec<usize>), String> {
    if panels.is_empty() || vertex_count < 3 {
        return Err("The request needs at least one cloth panel".into());
    }
    let mut owners = vec![usize::MAX; vertex_count];
    let mut ranges = Vec::with_capacity(panels.len());
    let mut ids = BTreeSet::new();
    for (index, panel) in panels.into_iter().enumerate() {
        if panel.id.is_empty() || !ids.insert(panel.id.clone()) {
            return Err(format!("Missing or duplicate panel ID {:?}", panel.id));
        }
        let end = panel
            .vertex_start
            .checked_add(panel.vertex_count)
            .filter(|end| *end <= vertex_count && panel.vertex_count >= 3)
            .ok_or_else(|| format!("Invalid vertex range for panel {}", panel.id))?;
        let range = panel.vertex_start..end;
        if owners[range.clone()]
            .iter()
            .any(|owner| *owner != usize::MAX)
        {
            return Err(format!("Overlapping vertex range for panel {}", panel.id));
        }
        owners[range.clone()].fill(index);
        ranges.push(PanelRange {
            id: panel.id,
            vertices: range,
            triangles: 0..0,
            material: index,
            boundaries: BTreeMap::new(),
        });
    }
    if owners.contains(&usize::MAX) {
        return Err("Every cloth vertex must belong to a panel".into());
    }
    Ok((ranges, owners))
}

pub(crate) fn mesh_from_input(
    uv: Vec<DVec2>,
    triangles: Vec<[usize; 3]>,
    owners: &[usize],
    panels: &mut [PanelRange],
    materials: &[Material],
) -> Result<Mesh, String> {
    let mut faces_by_panel = vec![Vec::new(); panels.len()];
    for (index, face) in triangles.into_iter().enumerate() {
        let [a, b, c] = face;
        let Some(&owner) = owners.get(a) else {
            return Err(format!("Invalid cloth triangle {index}"));
        };
        if owners.get(b) != Some(&owner) || owners.get(c) != Some(&owner) {
            return Err(format!(
                "Cloth triangle {index} spans multiple panels or has an invalid index"
            ));
        }
        faces_by_panel[owner].push(face);
    }

    let vertex_count = uv.len();
    let mut mesh = Mesh {
        uv,
        triangles: Vec::new(),
        hinges: Vec::new(),
        rest_area: vec![0.; vertex_count],
        masses: vec![0.; vertex_count],
        pins: vec![None; vertex_count],
    };
    for (panel, faces) in panels.iter_mut().zip(faces_by_panel) {
        let start = mesh.triangles.len();
        let mut edges = BTreeMap::new();
        for mut face in faces {
            let [a, b, c] = face.map(|vertex| mesh.uv[vertex]);
            if (b - a).perp_dot(c - a) < 0. {
                face.swap(1, 2);
            }
            let rest = face.map(|vertex| mesh.uv[vertex]);
            let dm = DMat2::from_cols(rest[1] - rest[0], rest[2] - rest[0]);
            let area = dm.determinant() * 0.5;
            if !area.is_finite() || area <= 1e-14 {
                return Err(format!("Degenerate rest triangle in panel {}", panel.id));
            }
            mesh.triangles.push(Triangle {
                vertices: face,
                rest,
                inv_dm: dm.inverse(),
                area,
                material: panel.material,
            });
            for vertex in face {
                mesh.rest_area[vertex] += area / 3.;
            }

            let [a, b, c] = face;
            for (a, b, c) in [(a, b, c), (b, c, a), (c, a, b)] {
                let key = [a.min(b), a.max(b)];
                match edges.entry(key) {
                    std::collections::btree_map::Entry::Vacant(slot) => {
                        slot.insert(Some((a, c, area)));
                    }
                    std::collections::btree_map::Entry::Occupied(mut slot) => {
                        let Some((other_start, other_corner, other_area)) = slot.get_mut().take()
                        else {
                            return Err(format!("Nonmanifold edge in panel {}", panel.id));
                        };
                        if other_start == a {
                            return Err(format!(
                                "Overlapping or inconsistent triangles in panel {}",
                                panel.id
                            ));
                        }
                        // The hinge construction and weight follow FashionCraft's MIT polygon
                        // compiler at the revision pinned in Cargo.toml.
                        let edge = mesh.uv[b] - mesh.uv[a];
                        mesh.hinges.push(Hinge {
                            vertices: [a, b, c, other_corner],
                            weight: 3. * edge.length_squared() / (area + other_area),
                            across: edge.perp().normalize(),
                            material: panel.material,
                            rest_angle: 0.,
                        });
                    }
                }
            }
        }
        panel.triangles = start..mesh.triangles.len();
        for vertex in panel.vertices.clone() {
            if mesh.rest_area[vertex] <= 0. {
                return Err(format!(
                    "Unreferenced cloth vertex {vertex} in panel {}",
                    panel.id
                ));
            }
            mesh.masses[vertex] = mesh.rest_area[vertex] * materials[panel.material].density;
        }
    }
    Ok(mesh)
}

#[derive(Clone, Copy)]
struct BoundaryFace {
    face: usize,
    edge: [usize; 2],
    opposite: usize,
}

fn edge_key(a: usize, b: usize) -> [usize; 2] {
    [a.min(b), a.max(b)]
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FabricFoldCrease {
    edge: [usize; 2],
    angle_degrees: f64,
    pub(crate) fixed_vertex: Option<usize>,
    #[serde(default)]
    pub(crate) fold_step: usize,
}

pub(crate) fn apply_fabric_fold_creases(
    mesh: &mut Mesh,
    folds: &[FabricFoldCrease],
) -> Result<(), String> {
    let mut targets = BTreeMap::new();
    for fold in folds {
        let [a, b] = fold.edge;
        if !(-175. ..=175.).contains(&fold.angle_degrees)
            || targets.insert(edge_key(a, b), (fold.angle_degrees.to_radians(), fold.fixed_vertex)).is_some()
        {
            return Err("Invalid or duplicate authored fold crease".into());
        }
    }
    for hinge in &mut mesh.hinges {
        let [a, b, c, d] = hinge.vertices;
        if let Some((angle, fixed)) = targets.remove(&edge_key(a, b)) {
            if fixed.is_some_and(|vertex| vertex != c && vertex != d) {
                return Err("The stationary side does not touch the authored fold edge".into());
            }
            hinge.rest_angle = angle;
            hinge.weight *= 14.;
        }
    }
    if !targets.is_empty() {
        return Err("A fold line no longer matches the cloth mesh. Reassign the fold.".into());
    }
    Ok(())
}

fn set_hem_creases(
    mesh: &mut Mesh,
    world: &[DVec3],
    edges: &[[usize; 2]],
    pressed_allowances: &[[usize; 2]],
) -> Result<(), String> {
    let mut remaining = edges
        .iter()
        .map(|&[a, b]| edge_key(a, b))
        .collect::<BTreeSet<_>>();
    if remaining.len() != edges.len() || edges.len() > 4096 {
        return Err("Duplicate or too many hem creases".into());
    }
    let pressed: BTreeSet<_> = pressed_allowances
        .iter()
        .map(|&[a, b]| edge_key(a, b))
        .collect();
    if pressed.len() != pressed_allowances.len() || !pressed.is_subset(&remaining) {
        return Err("A pressed allowance must refer to an existing cloth crease".into());
    }
    for hinge in &mut mesh.hinges {
        let [a, b, _, _] = hinge.vertices;
        if !remaining.remove(&edge_key(a, b)) {
            continue;
        }
        let [a, b, c, d] = hinge.vertices.map(|index| world[index]);
        let edge = (b - a).normalize();
        let first = edge.cross(c - a).normalize();
        let second = (d - a).cross(edge).normalize();
        if !first.is_finite() || !second.is_finite() {
            return Err("A 3D hem has a degenerate hinge".into());
        }
        let measured = first.cross(second).dot(edge).atan2(first.dot(second));
        if pressed.contains(&edge_key(hinge.vertices[0], hinge.vertices[1])) {
            // A crease too close to 180° has almost the same bending energy on either side.
            hinge.rest_angle = measured.abs().min(145_f64.to_radians()).copysign(measured);
            hinge.weight *= 22.;
        } else {
            hinge.rest_angle = measured;
            hinge.weight *= 6.;
        }
    }
    if !remaining.is_empty() {
        return Err("Every 3D hem crease needs two incident cloth faces".into());
    }
    Ok(())
}

type PressingEdges = BTreeMap<[usize; 2], [Option<BoundaryFace>; 2]>;

fn pressing_edges(mesh: &Mesh) -> PressingEdges {
    let mut edges = PressingEdges::new();
    for (face, triangle) in mesh.triangles.iter().enumerate() {
        let [a, b, c] = triangle.vertices;
        for (start, end, opposite) in [(a, b, c), (b, c, a), (c, a, b)] {
            let slots = edges.entry(edge_key(start, end)).or_default();
            // Cloth faces are counterclockwise in the material chart. A face on
            // the left of the ordered stations traverses their edge in order.
            slots[usize::from(start > end)] = Some(BoundaryFace {
                face,
                edge: [start, end],
                opposite,
            });
        }
    }
    edges
}

fn press_face(
    edges: &PressingEdges,
    [a, b]: [usize; 2],
    shell_side: Option<i8>,
) -> Option<&BoundaryFace> {
    let faces = edges.get(&edge_key(a, b))?;
    if let Some(side) = shell_side {
        let reverse = if side == 1 { a > b } else { b > a };
        return faces[usize::from(reverse)].as_ref();
    }
    match faces {
        [Some(face), None] | [None, Some(face)] => Some(face),
        _ => None,
    }
}

fn validate_press_panels(seam: &Seam, owners: &[usize]) -> Result<(), String> {
    let Some([a, b]) = seam
        .pairs
        .first()
        .and_then(|[a, b]| Some([*owners.get(*a)?, *owners.get(*b)?]))
    else {
        return Err(format!(
            "Pressed seam {} has an invalid panel station",
            seam.id
        ));
    };
    if a == b
        || seam.pairs.iter().any(|[first, second]| {
            owners.get(*first) != Some(&a) || owners.get(*second) != Some(&b)
        })
    {
        return Err(format!(
            "Pressed seam {} must join two distinct panels",
            seam.id
        ));
    }
    Ok(())
}

fn seam_press_hinges(
    mesh: &Mesh,
    edges: &PressingEdges,
    pairs: &[[usize; 2]],
    strength: f64,
    sides: Option<[i8; 2]>,
) -> Vec<Hinge> {
    pairs
        .windows(2)
        .filter_map(|pair| {
            let [a0, b0] = pair[0];
            let [a1, b1] = pair[1];
            let a = press_face(edges, [a0, a1], sides.map(|[a, _]| a))?;
            let b = press_face(edges, [b0, b1], sides.map(|[_, b]| b))?;
            let [start, end] = a.edge;
            let vertices = [start, end, a.opposite, b.opposite];
            if vertices.into_iter().collect::<BTreeSet<_>>().len() != 4 {
                return None;
            }
            let edge = mesh.uv[end] - mesh.uv[start];
            let first = &mesh.triangles[a.face];
            let other = &mesh.triangles[b.face];
            Some(Hinge {
                vertices,
                across: DVec2::new(-edge.y, edge.x).normalize(),
                weight: 3. * edge.length_squared() / (first.area + other.area) * strength,
                material: first.material,
                rest_angle: 0.,
            })
        })
        .collect()
}

fn apply_reinforcement_zones(mesh: &mut Mesh, panels: &[PanelRange], zones: Vec<ReinforcementZone>) -> Result<(), String> {
    if zones.len() > 200 {
        return Err("Too many reinforcement regions".into());
    }
    for zone in zones {
        let panel = panels.iter().find(|panel| panel.id == zone.piece_id)
            .ok_or_else(|| format!("Unknown reinforcement panel {}", zone.piece_id))?;
        let ring: Vec<DVec2> = zone.outline_m.into_iter().map(DVec2::from_array).collect();
        if ring.len() < 3 || ring.len() > 2_000 || ring.iter().any(|point| !point.is_finite())
            || !(1.0..=50.0).contains(&zone.stiffness)
        {
            return Err(format!("Invalid reinforcement region on {}", panel.id));
        }
        let inside = |point: DVec2| {
            let mut inside = false;
            for (a, b) in ring.iter().zip(ring.iter().cycle().skip(1)) {
                if (a.y > point.y) != (b.y > point.y)
                    && point.x < a.x + (point.y - a.y) * (b.x - a.x) / (b.y - a.y)
                {
                    inside = !inside;
                }
            }
            inside
        };
        for hinge in mesh.hinges.iter_mut().filter(|hinge| hinge.material == panel.material) {
            let [a, b, _, _] = hinge.vertices;
            let midpoint = (mesh.uv[a] + mesh.uv[b]) * 0.5;
            if inside(midpoint) {
                hinge.weight *= zone.stiffness;
            }
        }
    }
    Ok(())
}

fn compile_elastic_lines(
    paths: Vec<ElasticLine>,
    uv: &[DVec2],
    owners: &[usize],
) -> Result<Vec<CompiledLine>, String> {
    let count = paths.iter().map(|path| path.vertices.len()).sum::<usize>();
    if count > 100_000 {
        return Err("Too many elastic stations".into());
    }
    let mut lines = Vec::new();
    for path in paths {
        if path.vertices.len() < 2
            || !(1.0..=4.0).contains(&path.ratio)
            || !(1.0..=200.0).contains(&path.strength)
            || path.vertices.iter().any(|&v| v >= uv.len())
        {
            return Err("Invalid elastic path".into());
        }
        let owner = owners[path.vertices[0]];
        if path.vertices.iter().any(|&v| owners[v] != owner) {
            return Err("An elastic path must stay on the same panel".into());
        }
        for pair in path.vertices.windows(2) {
            let [a, b] = [pair[0], pair[1]];
            let cut = uv[a].distance(uv[b]);
            if cut <= 1e-8 {
                continue;
            }
            lines.push(CompiledLine {
                vertices: [a, b],
                rest: cut / path.ratio,
                stiffness: path.strength / cut,
            });
        }
    }
    Ok(lines)
}

pub(crate) fn compile_seam(mut seam: Seam, uv: &[DVec2]) -> Result<CompiledSeam, String> {
    if seam.pairs.iter().flatten().any(|index| *index >= uv.len()) {
        return Err(format!("Invalid vertex index in seam {}", seam.id));
    }
    if seam.chain_metrics.is_none() {
        seam.pairs.dedup();
    }
    if seam.pairs.len() < 2 {
        return Err(format!(
            "Seam {} needs at least two distinct stations",
            seam.id
        ));
    }

    let (lengths, measures) = if let Some(metrics) = seam.chain_metrics {
        let expected = 0.5 * (metrics.lengths_m[0] + metrics.lengths_m[1]);
        if metrics.weights_m.len() != seam.pairs.len()
            || metrics
                .lengths_m
                .iter()
                .any(|value| !value.is_finite() || *value <= 0.)
            || metrics
                .weights_m
                .iter()
                .any(|value| !value.is_finite() || *value <= 0.)
            || (metrics.weights_m.iter().sum::<f64>() - expected).abs() > 1e-8
        {
            return Err(format!("Invalid stitch weights for chain {}", seam.id));
        }
        // Separate pieces may meet at a chain junction. Use their measured arclengths
        // instead of the flat-pattern distance across that jump.
        (metrics.lengths_m, metrics.weights_m)
    } else {
        let mut lengths = [0.; 2];
        let mut measures = vec![0.; seam.pairs.len()];
        for (index, pair) in seam.pairs.windows(2).enumerate() {
            let segment = [0, 1].map(|side| uv[pair[0][side]].distance(uv[pair[1][side]]));
            lengths[0] += segment[0];
            lengths[1] += segment[1];
            let half_measure = (segment[0] + segment[1]) / 4.;
            measures[index] += half_measure;
            measures[index + 1] += half_measure;
        }
        (lengths, measures)
    };

    let mut samples = Vec::with_capacity(seam.pairs.len());
    let mut probes = Vec::with_capacity(seam.pairs.len());
    let station_count = (seam.pairs.len() - 1) as f64;
    for (index, ([a, b], weight_m)) in seam.pairs.into_iter().zip(measures).enumerate() {
        if a == b || weight_m <= 0. {
            continue;
        }
        let terms = if a < b {
            vec![(a, 1.), (b, -1.)]
        } else {
            vec![(b, -1.), (a, 1.)]
        };
        let point = StitchPoint { terms };
        probes.push(point.clone());
        samples.push(StitchSample {
            point,
            weight_m,
            span: [
                (index as f64 - 0.5).max(0.) / station_count,
                (index as f64 + 0.5).min(station_count) / station_count,
            ],
        });
    }

    let compiled = CompiledSeam {
        id: seam.id,
        samples,
        probes,
        guides: Vec::new(),
        pairs: Vec::new(),
        stiffness: DEFAULT_SEAM_STIFFNESS,
        lengths,
        notches: Vec::new(),
        torn: Vec::new(),
    };
    compiled.validate(uv.len())?;
    Ok(compiled)
}
