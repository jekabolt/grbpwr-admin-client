mod allowance_seating;
#[cfg(target_family = "wasm")]
mod browser;
mod collar_live;
mod collar_needle_follow;
mod collar_shape_probe;
mod contact_world;
mod cuff_press;
mod fabric;
mod fit_pressure;
mod input;
mod interaction;
mod late_cloth;
mod placket_forming;
mod placket_upper_return;
mod yoke_turn;
mod zipper;

use fashioncraft::{
    avatar::SurfaceMesh,
    garment::{CompiledGarment, seam::CompiledSeam},
    model::State,
    vbd::{EDITOR_FRICTION, Grab, VbdSettings, VbdSolver, grab::PatchAttachment},
};
use glam::DVec3;
use input::{
    COLLAR_FACING_PREFIX, CONTACT_SEWING_PREFIX, ClosureTiming, LATE_CONSTRUCTION_PREFIX,
    LAYER_TACK_PREFIX, Options, Request,
};
use serde::Serialize;
use std::borrow::Cow;
use std::collections::{BTreeMap, BTreeSet};
use std::io::{self, BufRead, Write};
use std::ops::Range;
use std::process::ExitCode;
use std::sync::Arc;
use std::time::Instant;

const ENGINE: &str = "fashioncraft-vbd-ogc";
const REVISION: &str = "c887aff0a2c466b3915298526c13c6a0b0a9ab26";
const FASTENING_FRAMES: usize = 10;
const CLOSURE_FINISHING_FRAMES: usize = 8;
const FOLD_STEP_FRAMES: usize = 8;
const COLLAR_FACING_FINISHING_FRAMES: usize = 12;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Gaps {
    max_seam_gap_m: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    max_closure_gap_m: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    max_layer_gap_m: Option<f64>,
}

fn gaps(garment: &CompiledGarment, state: &State, closures: Range<usize>) -> Gaps {
    let metric = |seam: &CompiledSeam| seam.max_gap(&state.x);
    let is_layer = |seam: &CompiledSeam| {
        seam.id.starts_with(COLLAR_FACING_PREFIX)
            || (seam.id.starts_with(LAYER_TACK_PREFIX)
                && !seam.id.starts_with(CONTACT_SEWING_PREFIX))
    };
    Gaps {
        max_seam_gap_m: garment.seams[..closures.start]
            .iter()
            .chain(&garment.seams[closures.end..])
            .filter(|seam| !is_layer(seam) && !seam.id.starts_with(LATE_CONSTRUCTION_PREFIX))
            .map(metric)
            .fold(0., f64::max),
        max_closure_gap_m: (!closures.is_empty()).then(|| {
            garment.seams[closures]
                .iter()
                .map(metric)
                .fold(0., f64::max)
        }),
        max_layer_gap_m: garment
            .seams
            .iter()
            .filter(|seam| is_layer(seam))
            .map(metric)
            .reduce(f64::max),
    }
}

#[derive(Serialize)]
#[serde(
    tag = "type",
    rename_all = "lowercase",
    rename_all_fields = "camelCase"
)]
enum Event<'a> {
    Start {
        vertex_count: usize,
        #[serde(skip_serializing_if = "is_zero")]
        zipper_rails: usize,
        #[serde(skip_serializing_if = "Option::is_none")]
        zipper_contact: Option<bool>,
        #[serde(skip_serializing_if = "Option::is_none")]
        late_construction: Option<bool>,
        #[serde(skip_serializing_if = "Option::is_none")]
        freeze_panels: Option<bool>,
        engine: &'static str,
        revision: &'static str,
        #[serde(rename = "pressHinges", skip_serializing_if = "is_zero")]
        press_hinges: usize,
        #[serde(rename = "chainSeams", skip_serializing_if = "is_zero")]
        chain_seams: usize,
        #[serde(rename = "layerTacks", skip_serializing_if = "is_zero")]
        layer_tack_count: usize,
        #[serde(rename = "stagedLayerTacks", skip_serializing_if = "is_zero")]
        staged_layer_tack_count: usize,
        #[serde(rename = "hemCreases", skip_serializing_if = "is_zero")]
        hem_creases: usize,
        #[serde(skip_serializing_if = "is_zero")]
        pressed_allowance_creases: usize,
        #[serde(skip_serializing_if = "is_zero")]
        allowance_seating_stations: usize,
        #[serde(skip_serializing_if = "is_zero")]
        collar_needle_stations: usize,
        #[serde(rename = "pins", skip_serializing_if = "is_zero")]
        pinned_vertices: usize,
        #[serde(rename = "interfacedPanels", skip_serializing_if = "is_zero")]
        interfaced_panels: usize,
        #[serde(skip_serializing_if = "is_zero")]
        quilted_panels: usize,
        #[serde(skip_serializing_if = "is_zero")]
        panel_fabric_count: usize,
        #[serde(skip_serializing_if = "is_zero")]
        elastic_segments: usize,
        #[serde(skip_serializing_if = "is_zero")]
        assembly_support_points: usize,
        #[serde(skip_serializing_if = "Option::is_none")]
        collar_forming: Option<bool>,
    },
    Frame {
        step: usize,
        phase: &'static str,
        #[serde(skip_serializing_if = "Option::is_none")]
        operation: Option<u32>,
        positions: Cow<'a, [DVec3]>,
        #[serde(skip_serializing_if = "Option::is_none")]
        active_vertices: Option<usize>,
        #[serde(flatten)]
        gaps: Gaps,
    },
    Done {
        step: usize,
        #[serde(flatten)]
        gaps: Gaps,
        elapsed_ms: u128,
        #[serde(skip_serializing_if = "Option::is_none")]
        contact_pressure_pa: Option<Vec<f64>>,
    },
}

fn is_zero(value: &usize) -> bool {
    *value == 0
}

fn emit(write: &mut impl Write, event: impl Serialize) -> Result<(), String> {
    serde_json::to_writer(&mut *write, &event).map_err(|err| err.to_string())?;
    writeln!(write)
        .and_then(|_| write.flush())
        .map_err(|err| err.to_string())
}

fn initialize_holds(
    garment: &mut CompiledGarment,
    panel_ids: &[String],
    staged_panel_ids: &[String],
) -> Result<Vec<bool>, String> {
    let mut held = vec![false; garment.panels.len()];
    let panel_modes = panel_ids
        .iter()
        .map(|id| (id, false))
        .chain(staged_panel_ids.iter().map(|id| (id, true)));
    for (id, staged) in panel_modes {
        let (index, panel) = garment
            .panels
            .iter()
            .enumerate()
            .find(|(_, panel)| panel.id == *id)
            .ok_or_else(|| format!("Temporary hold refers to unknown panel {id}"))?;
        held[index] = true;
        for vertex in panel.vertices.clone() {
            garment.mesh.pins[vertex] = Some(garment.initial_state.x[vertex]);
            garment.inert[vertex] = staged;
        }
    }
    Ok(held)
}

fn release_for_seams(garment: &mut CompiledGarment, held: &mut [bool], seams: &[CompiledSeam]) {
    let owners: Vec<_> = seams
        .iter()
        .flat_map(|seam| &seam.probes)
        .flat_map(|point| &point.terms)
        .map(|(vertex, _)| garment.vertex_material[*vertex])
        .collect();
    for panel_index in owners {
        if std::mem::take(&mut held[panel_index]) {
            release_panel(garment, panel_index);
        }
    }
}

fn release_panel(garment: &mut CompiledGarment, panel: usize) {
    let vertices = garment.panels[panel].vertices.clone();
    garment.mesh.pins[vertices.clone()].clone_from_slice(&garment.legacy_pins[vertices.clone()]);
    garment.inert[vertices].fill(false);
}

struct Fitted {
    garment: Arc<CompiledGarment>,
    body: SurfaceMesh,
    zipper_rails: Vec<zipper::Rail>,
    state: State,
    solver: VbdSolver,
    settings: VbdSettings,
    step: usize,
    closures: Range<usize>,
    relax_assembly: bool,
}

impl Fitted {
    fn gaps(&self) -> Gaps {
        gaps(&self.garment, &self.state, self.closures.clone())
    }
}

fn attach_closures(
    garment: &mut Arc<CompiledGarment>,
    closures: &mut Vec<CompiledSeam>,
) -> Range<usize> {
    let start = garment.seams.len();
    let range = start..start + closures.len();
    Arc::make_mut(garment).seams.append(closures);
    range
}

fn wire_positions(positions: &[DVec3], wire_count: usize) -> Cow<'_, [DVec3]> {
    if positions.len() == wire_count {
        return Cow::Borrowed(positions);
    }
    let mut full = positions.to_vec();
    full.resize(wire_count, DVec3::ZERO);
    Cow::Owned(full)
}

struct FrontSupport {
    support: Vec<(usize, DVec3)>,
    shoulder: BTreeMap<usize, f64>,
    stiffness: f64,
}

impl FrontSupport {
    fn new(
        garment: &CompiledGarment,
        stages: &BTreeMap<u32, Vec<CompiledSeam>>,
        front_panels: Option<&[String; 2]>,
    ) -> Result<Self, String> {
        let mut support = Vec::new();
        let mut shoulder = BTreeMap::new();
        let stiffness = 2250.;
        let Some(ids) = front_panels else {
            return Ok(Self {
                support,
                shoulder,
                stiffness,
            });
        };
        if ids[0] == ids[1] {
            return Err("Assembly support needs two distinct front panels".into());
        }
        for id in ids {
            let panel = garment
                .panels
                .iter()
                .find(|p| p.id.as_str() == id.as_str())
                .ok_or_else(|| format!("Assembly support refers to missing front panel {id}"))?;
            for i in panel.vertices.clone() {
                let rest = garment.initial_state.x[i];
                if (0.055..0.175).contains(&rest.x.abs())
                    && (0.865..1.405).contains(&rest.y)
                    && rest.z > 0.145
                    && garment.mesh.pins[i].is_none()
                {
                    support.push((i, rest));
                }
            }
        }
        support.sort_by_key(|&(i, _)| i);
        let lift = 0.026;
        {
            for operation in [30, 40] {
                for seam in stages.get(&operation).into_iter().flatten() {
                    for point in &seam.probes {
                        let roof = point
                            .terms
                            .iter()
                            .map(|&(i, _)| garment.initial_state.x[i].y)
                            .fold(0., f64::max)
                            + lift;
                        for &(vertex, _) in &point.terms {
                            if garment.initial_state.x[vertex].x.abs() >= 0.103 {
                                shoulder
                                    .entry(vertex)
                                    .and_modify(|y: &mut f64| *y = y.max(roof))
                                    .or_insert(roof);
                            }
                        }
                    }
                }
            }
        }
        if support.is_empty() || shoulder.is_empty() {
            return Err("Assembly support did not find the authored front or shoulders".into());
        }
        Ok(Self {
            support,
            shoulder,
            stiffness,
        })
    }

    fn grip(&self, state: &State, scale: f64, operation: u32) -> Option<Grab> {
        if scale <= 0. {
            return None;
        }
        let &(anchor, _) = self.support.first()?;
        let target = state.x[anchor];
        let mut targets = BTreeMap::new();
        for &(vertex, initial) in &self.support {
            let current = state.x[vertex];
            let z_floor = initial.z - 0.041;
            let y_floor = if initial.y > 1.21 {
                initial.y - 0.068
            } else {
                -2.
            };
            let x_floor = initial.x.abs().min(0.062) - 0.020;
            let spacing = (z_floor - current.z)
                .max(y_floor - current.y)
                .max(x_floor - current.x * initial.x.signum());
            let weight = ((spacing + 0.026) / 0.026).clamp(0., 1.);
            if weight <= 1e-8 {
                continue;
            }
            let posed = DVec3::new(
                (current.x * initial.x.signum()).max(x_floor) * initial.x.signum(),
                current.y.max(y_floor),
                current.z.max(z_floor),
            );
            targets.insert(vertex, (posed, weight));
        }
        let shoulder_strength = match operation {
            0..=40 => 2.5,
            50 => 1.5,
            60 => 0.8,
            70 => 0.4,
            _ => 0.,
        };
        if shoulder_strength > 0. {
            for (&vertex, &floor) in &self.shoulder {
                let current = state.x[vertex];
                let weight =
                    shoulder_strength * ((floor - current.y + 0.026) / 0.026).clamp(0., 1.);
                if weight <= 1e-8 {
                    continue;
                }
                let (p, w) = targets.entry(vertex).or_insert((current, 0.));
                p.y = p.y.max(floor);
                *w = w.max(weight);
            }
        }
        let mut patch = targets
            .into_iter()
            .map(|(vertex, (posed, weight))| PatchAttachment {
                vertex,
                offset: posed - target,
                weight,
            })
            .collect::<Vec<_>>();
        if patch.is_empty() {
            return None;
        }
        let total = patch.iter().map(|a| a.weight).sum::<f64>();
        for a in &mut patch {
            a.weight /= total;
        }
        Some(Grab {
            vertices: [anchor; 3],
            weights: [1., 0., 0.],
            target,
            stiffness: self.stiffness * scale,
            patch,
        })
    }
}

// Brace the stationary side while a crease first turns. Releasing these
// spring targets leaves the authored hinge angle active for fitting and dragging.
fn fold_brace(
    garment: &CompiledGarment,
    state: &State,
    creases: &[input::FabricFoldCrease],
) -> Option<Grab> {
    let stationary = creases.iter()
        .filter_map(|crease| crease.fixed_vertex)
        .filter(|&vertex| garment.mesh.pins[vertex].is_none())
        .collect::<BTreeSet<_>>();
    let &anchor = stationary.first()?;
    let target = state.x[anchor];
    let count = stationary.len() as f64;
    let patch = stationary.into_iter().map(|vertex| PatchAttachment {
        vertex,
        offset: state.x[vertex] - target,
        weight: 1. / count,
    }).collect();
    Some(Grab {
        vertices: [anchor; 3],
        weights: [1., 0., 0.],
        target,
        stiffness: 8. * count,
        patch,
    })
}

fn fasten(
    garment: Arc<CompiledGarment>,
    body: &SurfaceMesh,
    state: &mut State,
    settings: &VbdSettings,
    closures: Range<usize>,
    completed_steps: &mut usize,
    frame_every: usize,
    wire_count: usize,
    support: &FrontSupport,
    scale: f64,
    write: &mut impl Write,
) -> Result<VbdSolver, String> {
    let mut solver = crate::contact_world::new(garment.clone(), Some(body), state)
        .map_err(|err| format!("Cannot start fastening: {err}"))?;
    for frame in 1..=FASTENING_FRAMES {
        let grip = support.grip(state, scale, 80);
        solver
            .step(state, settings, grip.as_ref())
            .map_err(|err| format!("Fastening frame {frame}: {err}"))?;
        *completed_steps += 1;
        if *completed_steps % frame_every == 0 || frame == FASTENING_FRAMES {
            emit(
                write,
                Event::Frame {
                    step: *completed_steps,
                    phase: "fastening",
                    operation: None,
                    positions: wire_positions(&state.x, wire_count),
                    active_vertices: None,
                    gaps: gaps(&garment, state, closures.clone()),
                },
            )?;
        }
    }
    Ok(solver)
}

fn fit(mut request: Request, write: &mut impl Write, interactive: bool) -> Result<Fitted, String> {
    let started = Instant::now();
    let mut late = request.take_late_cloth()?;
    let input::Prepared {
        mut garment,
        body,
        zipper_rails,
        stages,
        mut closures,
        mut facing_tacks,
        layer_tack_count,
        mut staged_layer_tacks,
        drape_fabric,
        panel_fabrics,
        press_hinges,
        chain_count,
        mut interfacing_coverage,
        quilting_padding_mm,
        options,
    } = request.compile()?;
    let Options {
        placket_forming,
        sewing_approach_by_operation,
        collar_forming,
        assembly_front_panels,
        sewing_frames_per_operation,
        sewing_frames_by_operation,
        drape_frames,
        frame_every,
        iterations,
        max_substeps,
        closure_timing,
        closure_after_operation,
        closure_finishing_stiffness_n_per_m,
        late_cloth_after_operation,
        hold_panels_until_first_seam,
        stage_panels_until_first_seam,
        ..
    } = options;
    let mut fold_stages = BTreeMap::<usize, Vec<input::FabricFoldCrease>>::new();
    for &crease in &options.fabric_fold_creases {
        fold_stages.entry(crease.fold_step).or_default().push(crease);
    }
    let fold_stages: Vec<_> = fold_stages.into_values().collect();
    let first_fold_stage = fold_stages.first().map(Vec::as_slice).unwrap_or_default();
    let drape_frames = if fold_stages.len() > 1 {
        drape_frames.max(fold_stages.len() * FOLD_STEP_FRAMES)
    } else {
        drape_frames
    };
    if let Some(operation) = late_cloth_after_operation {
        if !stages.contains_key(&operation) {
            return Err(format!(
                "The folded return refers to missing operation {operation}"
            ));
        }
        let has_return = late
            .as_ref()
            .is_some_and(|plan| plan.phases.len() == 1 && plan.phases[0].uses_return_rows());
        if !has_return {
            return Err("Early insertion requires one physical knife return".into());
        }
    }
    for (&operation, phases) in &sewing_approach_by_operation {
        if !stages.contains_key(&operation) || phases.is_empty() || phases.len() > 8 {
            return Err(
                "A sewing approach must name an existing operation and supply capture phases"
                    .into(),
            );
        }
        let mut previous = 0.;
        for phase in phases {
            if !(1..=24).contains(&phase.frames)
                || !(0. ..1.).contains(&phase.stiffness_scale)
                || phase.stiffness_scale <= previous
            {
                return Err(
                    "Sewing approach phases require increasing stiffness below full stitch tension"
                        .into(),
                );
            }
            previous = phase.stiffness_scale;
        }
    }
    let mut yoke_turns = BTreeMap::<u32, Vec<yoke_turn::Turn>>::new();
    let mut retained_press_creases = BTreeSet::new();
    for plan in &options.yoke_turns {
        if !stages.contains_key(&plan.after_operation) {
            return Err("A yoke press needs an actual sewing step".into());
        }
        let turn = plan.prepare(&garment, &options.hem_creases)?;
        retained_press_creases.extend(turn.retained_hinges());
        yoke_turns
            .entry(plan.after_operation)
            .or_default()
            .push(turn);
    }
    let mut cuff_belts = BTreeMap::<u32, Vec<cuff_press::Belt>>::new();
    if let Some(plan) = &options.cuff_crease_press {
        if plan.operations.is_empty() || plan.operations.len() > 4
            || !(1. ..=8.).contains(&plan.weight_scale)
            || !(105. ..=155.).contains(&plan.angle_degrees)
        {
            return Err("A cuff press requires declared operations and bounded bending parameters".into());
        }
        for belt in cuff_press::prepare(&garment, &options.hem_creases, &stages) {
            if plan.operations.contains(&belt.operation) {
                if plan.preserve_assembly_bending { retained_press_creases.extend(&belt.hinges); }
                cuff_belts.entry(belt.operation).or_default().push(belt);
            }
        }
        if !plan.operations.iter().all(|op| cuff_belts.contains_key(op)) {
            return Err("Cuff press operations must close an authored hem on the same panel".into());
        }
    }
    let late_stiffness: BTreeMap<_, _> = late
        .as_ref()
        .map(|plan| {
            plan.seam_stiffness
                .iter()
                .flat_map(|(op, value)| stages[op].iter().map(|seam| (seam.id.clone(), *value)))
                .collect()
        })
        .unwrap_or_default();
    let needle_support = options
        .collar_needle_follow
        .as_ref()
        .map(|plan| plan.prepare(&garment, &garment.initial_state, &stages))
        .transpose()?;
    let mut memory_indices = Vec::new();
    let mut sampled_roll_hinges = Vec::new();
    if let Some(plan) = &options.collar_needle_follow {
        let sorted = |[a,b]:[usize;2]| [a.min(b),a.max(b)];
        let approved: BTreeSet<_> = options.pressed_allowance_creases.iter().copied().map(sorted).collect();
        let mut requested: BTreeSet<_> = plan.formed_roll_memory_edges.iter().copied().map(sorted).collect();
        if requested.len() != plan.formed_roll_memory_edges.len() || !requested.is_subset(&approved) || requested.len()>512 {
            return Err("The pressed collar memory needs distinct authored roll crease edges".into());
        }
        for (i,h) in garment.mesh.hinges.iter().enumerate() {
            let [a,b,_,_] = h.vertices;
            if requested.remove(&sorted([a,b])) {
                let owners=h.vertices.map(|vertex|garment.vertex_material[vertex]);
                let panel=garment.panels.iter().find(|p|p.material==owners[0]);
                if owners.iter().any(|&owner|owner!=owners[0]) || !panel.is_some_and(|p|plan.is_collar_panel(&p.id)) {
                    return Err("The pressed memory edge must belong to one physical collar ply".into());
                }
                memory_indices.push(i);
            }
        }
        if !requested.is_empty() { return Err("A stored collar roll must be a physical cloth hinge".into()); }
    }
    let mut held = initialize_holds(
        &mut garment,
        &hold_panels_until_first_seam,
        &stage_panels_until_first_seam,
    )?;
    if let Some(plan) = &options.allowance_seating {
        plan.validate(&garment)?;
    }
    let front_support = FrontSupport::new(&garment, &stages, assembly_front_panels.as_ref())?;
    let mut state = garment.initial_state.clone();
    let wire_count = late.as_ref().map_or(state.x.len(), |plan| plan.final_count);
    let mut garment = Arc::new(garment);
    let mut completed_steps = 0;
    let drape = VbdSettings {
        dt: 1. / 60.,
        iterations,
        max_substeps,
        friction: EDITOR_FRICTION,
        ..VbdSettings::default()
    };
    let sewing = VbdSettings {
        gravity: DVec3::ZERO,
        ..drape.clone()
    };

    emit(
        write,
        Event::Start {
            zipper_rails: zipper_rails.len(),
            zipper_contact: (!zipper_rails.is_empty()).then_some(true),
            vertex_count: wire_count,
            late_construction: late.as_ref().map(|_| true),
            freeze_panels: interactive.then_some(true),
            engine: ENGINE,
            revision: REVISION,
            press_hinges: press_hinges.len(),
            chain_seams: chain_count,
            layer_tack_count,
            staged_layer_tack_count: staged_layer_tacks.values().map(Vec::len).sum(),
            hem_creases: options.hem_creases.len(),
            pressed_allowance_creases: options.pressed_allowance_creases.len(),
            allowance_seating_stations: options.allowance_seating.as_ref().map_or(0, allowance_seating::Source::count),
            collar_needle_stations: needle_support.as_ref().map_or(0, |support| support.authored_stations),
            pinned_vertices: options.pinned_vertices.len(),
            elastic_segments: garment.lines.len(),
            assembly_support_points: front_support.support.len() + front_support.shoulder.len(),
            collar_forming: collar_forming.as_ref().map(|_| true),
            interfaced_panels: interfacing_coverage
                .iter()
                .filter(|&&value| value > 0.)
                .count(),
            quilted_panels: quilting_padding_mm.iter().filter(|&&value| value > 0.).count(),
            panel_fabric_count: panel_fabrics.iter().flatten().count(),
        },
    )?;

    let mut solver = None;
    let mut closure_range = 0..0;
    let fasten_before = closure_after_operation.map_or(
        closure_timing == ClosureTiming::BeforeAssembly,
        |operation| operation == 0,
    );
    if fasten_before && !closures.is_empty() {
        closure_range = attach_closures(&mut garment, &mut closures);
        solver = Some(fasten(
            garment.clone(),
            &body,
            &mut state,
            &sewing,
            closure_range.clone(),
            &mut completed_steps,
            frame_every,
            wire_count,
            &front_support,
            if fasten_before { 1. } else { 0. },
            write,
        )?);
    }
    for (operation, seams) in stages {
        // The upstream solver caches seam topology and seam-local contact exclusions.
        // Build it with the active operations at the current, already separated state.
        drop(solver.take());
        let approach = sewing_approach_by_operation
            .get(&operation)
            .map_or(&[][..], Vec::as_slice);
        let nominal: Vec<_> = if approach.is_empty() {
            Vec::new()
        } else {
            seams.iter().map(|seam| seam.stiffness).collect()
        };
        let active_garment = Arc::make_mut(&mut garment);
        release_for_seams(active_garment, &mut held, &seams);
        let first_seam = active_garment.seams.len();
        active_garment.seams.extend(seams);
        let operation_frames = sewing_frames_by_operation
            .get(&operation)
            .copied()
            .unwrap_or(sewing_frames_per_operation);
        let total_frames =
            operation_frames + approach.iter().map(|phase| phase.frames).sum::<usize>();
        let phases = approach
            .iter()
            .map(|phase| (phase.frames, phase.stiffness_scale))
            .chain([(operation_frames, 1.)]);
        let support_scale = match operation {
            0..=160 => 1.,
            170 => 0.9,
            180 => 0.8,
            190 => 0.55,
            _ => 0.,
        };
        let mut frame = 0;
        let mut pressed_memory = Vec::new();
        for (frames, scale) in phases {
            drop(solver.take());
            if !nominal.is_empty() {
                let cloth = Arc::make_mut(&mut garment);
                for (seam, nominal) in cloth.seams[first_seam..].iter_mut().zip(&nominal) {
                    seam.stiffness = nominal * scale;
                }
            }
            let mut active = crate::contact_world::new(garment.clone(), Some(&body), &state)
                .map_err(|err| {
                    format!(
                        "Cannot start sewing operation {operation} at tension scale {scale}: {err}"
                    )
                })?;
            for _ in 0..frames {
                frame += 1;
                let grip = front_support.grip(&state, support_scale, operation);
                let grip = if let Some(source) = options
                    .allowance_seating
                    .as_ref()
                    .filter(|source| source.operation == operation)
                {
                    source.grip(grip, &garment, &state, frame)
                } else {
                    grip
                };
                let grip = if let (Some(support), Some(source)) = (&needle_support, &options.collar_needle_follow)
                    && source.operations.contains(&operation)
                {
                    let fade_in = if operation == source.operations[0] { (frame as f64 / 4.).min(1.) } else { 1. };
                    let fade_out = if operation == source.operations[2] { ((total_frames - frame) as f64 / 7.).min(1.) } else { 1. };
                    support.grip(grip, &state, fade_in * fade_out)
                } else {
                    grip
                };
                active
                    .step(&mut state, &sewing, grip.as_ref())
                    .map_err(|err| format!("Sewing operation {operation}, frame {frame}: {err}"))?;
                if !memory_indices.is_empty() && frame+1==total_frames
                    && options.collar_needle_follow.as_ref().is_some_and(|p|p.operations[2]==operation)
                {
                    for &index in &memory_indices {
                        let [a,b,c,d]=garment.mesh.hinges[index].vertices.map(|i|state.x[i]);
                        let axis=(b-a).normalize_or_zero();
                        let first=axis.cross(c-a).normalize_or_zero();
                        let second=(d-a).cross(axis).normalize_or_zero();
                        if first.length_squared()>0.5 && second.length_squared()>0.5 {
                            let angle=first.cross(second).dot(axis).atan2(first.dot(second));
                            pressed_memory.push((index,angle.abs().min(145_f64.to_radians()).copysign(angle)));
                        }
                    }
                }
                completed_steps += 1;
                if completed_steps % frame_every == 0 || frame == total_frames {
                    emit(
                        write,
                        Event::Frame {
                            step: completed_steps,
                            phase: "sewing",
                            operation: Some(operation),
                            positions: wire_positions(&state.x, wire_count),
                            active_vertices: None,
                            gaps: gaps(&garment, &state, closure_range.clone()),
                        },
                    )?;
                }
            }
            solver = Some(active);
        }
        if !pressed_memory.is_empty() {
            drop(solver.take());
            let active=Arc::make_mut(&mut garment);
            for (index, angle) in pressed_memory {
                active.mesh.hinges[index].rest_angle = angle;
                if !retained_press_creases.contains(&index) {
                    sampled_roll_hinges.push(index);
                }
            }
        }
        if let Some(turns) = yoke_turns.remove(&operation) {
            drop(solver.take());
            let next = Arc::make_mut(&mut garment);
            for turn in turns {
                turn.apply(next, &state)?;
            }
        }
        if let Some(belts) = cuff_belts.remove(&operation) {
            drop(solver.take());
            let next = Arc::make_mut(&mut garment);
            let plan = options.cuff_crease_press.as_ref().expect("validated cuff press");
            for belt in &belts {
                cuff_press::strengthen(&mut next.mesh, belt, plan.weight_scale, plan.angle_degrees);
            }
        }
        if let Some(tacks) = staged_layer_tacks.remove(&operation) {
            drop(solver.take());
            let active = Arc::make_mut(&mut garment);
            release_for_seams(active, &mut held, &tacks);
            active.seams.extend(tacks);
        }
        if closure_after_operation == Some(operation) && !closures.is_empty() {
            drop(solver.take());
            closure_range = if let Some(plan) = &placket_forming {
                plan.position_and_fasten(
                    &mut garment,
                    &body,
                    &mut state,
                    &mut closures,
                    &sewing,
                    &mut completed_steps,
                    frame_every,
                    wire_count,
                    write,
                )?
            } else {
                attach_closures(&mut garment, &mut closures)
            };
            solver = Some(fasten(
                garment.clone(),
                &body,
                &mut state,
                &sewing,
                closure_range.clone(),
                &mut completed_steps,
                frame_every,
                wire_count,
                &front_support,
                if operation <= 160 { 1. } else { 0. },
                write,
            )?);
        }
        if late_cloth_after_operation == Some(operation) {
            let plan = late.as_mut().expect("validated knife return");
            let phase = &plan.phases[0];
            let coverage: Vec<_> = phase
                .source_material_indices(&garment)
                .map(|index| interfacing_coverage[index])
                .collect();
            drop(solver.take());
            match phase
                .clone()
                .place_return(&mut garment, &mut state, &body, sewing.dt)
            {
                Ok(active) => {
                    plan.phases.clear();
                    solver = Some(active);
                    held.resize(garment.panels.len(), false);
                    interfacing_coverage.extend(coverage);
                    // The added topology is a new wire frame. It does not advance physics.
                    completed_steps += 1;
                    emit(
                        write,
                        Event::Frame {
                            step: completed_steps,
                            phase: "construction",
                            operation: None,
                            positions: wire_positions(&state.x, wire_count),
                            active_vertices: Some(state.x.len()),
                            gaps: gaps(&garment, &state, closure_range.clone()),
                        },
                    )?;
                }
                Err(error) if error.contains("OGC initial intersection") => {
                    // The unchanged shell can finish assembly before retrying the return.
                }
                Err(error) => {
                    return Err(format!(
                        "Cannot insert the return after {operation}: {error}"
                    ));
                }
            }
        }
    }

    // A held panel without a seam is free for fastening or drape.
    let finishing = !closure_finishing_stiffness_n_per_m.is_empty();
    if (drape_frames > 0
        || interactive
        || !closures.is_empty()
        || finishing
        || !facing_tacks.is_empty())
        && held.iter().any(|panel_held| *panel_held)
    {
        drop(solver.take());
        let active_garment = Arc::make_mut(&mut garment);
        let mut delayed = vec![false; held.len()];
        for seam in &facing_tacks {
            for point in &seam.probes {
                for (vertex, _) in &point.terms {
                    delayed[active_garment.vertex_material[*vertex]] = true;
                }
            }
        }
        for (index, hold) in held.iter_mut().enumerate() {
            if !delayed[index] && std::mem::take(hold) {
                release_panel(active_garment, index);
            }
        }
    }
    if !closures.is_empty() {
        drop(solver.take());
        closure_range = attach_closures(&mut garment, &mut closures);
        solver = Some(fasten(
            garment.clone(),
            &body,
            &mut state,
            &sewing,
            closure_range.clone(),
            &mut completed_steps,
            frame_every,
            wire_count,
            &front_support,
            if fasten_before { 1. } else { 0. },
            write,
        )?);
    }
    if drape_fabric.is_some()
        || panel_fabrics.iter().any(Option::is_some)
        || !press_hinges.is_empty()
        || !options.fabric_fold_creases.is_empty()
        || interfacing_coverage.iter().any(|&value| value > 0.)
        || quilting_padding_mm.iter().any(|&value| value > 0.)
        || !options.drape_contact_distance_m.is_empty()
    {
        drop(solver.take());
        let target = Arc::make_mut(&mut garment);
        let directional_bend = |garment: &CompiledGarment, index: usize| {
            let hinge = &garment.mesh.hinges[index];
            let fabric = &garment.materials[hinge.material];
            let (s, c) = fabric.grain_degrees.to_radians().sin_cos();
            let across = hinge.across;
            let warp = across.x * c + across.y * s;
            let weft = -across.x * s + across.y * c;
            fabric.bend_warp * warp * warp + fabric.bend_weft * weft * weft
        };
        let press_bending: Vec<_> = retained_press_creases
            .iter()
            .map(|&index| (index, directional_bend(target, index)))
            .collect();
        let roll_bending: Vec<_> = sampled_roll_hinges
            .iter()
            .map(|&index| (index, directional_bend(target, index)))
            .collect();
        fabric::apply(target, drape_fabric.as_ref(), &panel_fabrics, &interfacing_coverage, &quilting_padding_mm);
        for (index, assembly_bending) in press_bending {
            let drape_bending = directional_bend(target, index);
            if drape_bending <= 0. {
                return Err("A retained press crease needs a material bending modulus".into());
            }
            // Preserve the pressed allowance's measured rigidity, not the garment's default fabric.
            target.mesh.hinges[index].weight *= assembly_bending / drape_bending;
        }
        for (index, assembly_bending) in roll_bending {
            let drape_bending = directional_bend(target, index);
            if !drape_bending.is_finite() || drape_bending <= 0. {
                return Err("The pressed collar roll needs a valid directional bending modulus".into());
            }
            // Preserve the pressed roll through the fabric change without weakening interfacing.
            if assembly_bending > drape_bending {
                target.mesh.hinges[index].weight *= assembly_bending / drape_bending;
            }
        }
        for (panel_id, distance) in &options.drape_contact_distance_m {
            if !(0.0001..=0.003).contains(distance) {
                return Err("Drape contact distance is outside the calibrated range".into());
            }
            let panel = target.panels.iter().find(|panel| panel.id == *panel_id)
                .ok_or("Drape contact distance requires an actual cloth panel")?;
            target.materials[panel.material].collision_distance = Some(*distance);
        }
        target.mesh.hinges.extend(press_hinges);
        crate::input::apply_fabric_fold_creases(&mut target.mesh, first_fold_stage)?;
    }
    let mut solver = match solver {
        Some(solver) => solver,
        None => crate::contact_world::new(garment.clone(), Some(&body), &state)
            .map_err(|err| format!("Cannot start drape: {err}"))?,
    };
    let base_drape_frame = drape_frames
        + if finishing {
            CLOSURE_FINISHING_FRAMES
        } else {
            0
        };
    let late_facing = !facing_tacks.is_empty();
    let final_drape_frame = base_drape_frame
        + if late_facing {
            COLLAR_FACING_FINISHING_FRAMES
        } else {
            0
        };
    let mut authored_fold_brace = fold_brace(&garment, &state, first_fold_stage);
    let mut lower_buttons_finished_early = false;
    let mut upper_return_press = None;
    for frame in 1..=final_drape_frame {
        let fold_stage = (frame - 1) / FOLD_STEP_FRAMES;
        if frame > 1 && (frame - 1) % FOLD_STEP_FRAMES == 0 {
            authored_fold_brace = None;
            if let Some(creases) = fold_stages.get(fold_stage) {
                drop(solver);
                let active = Arc::make_mut(&mut garment);
                crate::input::apply_fabric_fold_creases(&mut active.mesh, creases)?;
                authored_fold_brace = fold_brace(active, &state, creases);
                solver = crate::contact_world::new(garment.clone(), Some(&body), &state)
                    .map_err(|error| format!("Cannot start fold step {}: {error}", fold_stage + 1))?;
            }
        }
        // Wait for both existing lower fasteners to be seated on their intended cloth plies.
        if !lower_buttons_finished_early && frame <= drape_frames.min(12) {
            if let Some(changes) = placket_forming.as_ref().and_then(|plan| {
                plan.seated_lower_finishing(
                    &garment,
                    &state,
                    &body,
                    closure_range.clone(),
                    &closure_finishing_stiffness_n_per_m,
                )
            }) {
                drop(solver);
                let active = Arc::make_mut(&mut garment);
                for (index, stiffness) in changes {
                    active.seams[index].stiffness = stiffness;
                }
                solver = crate::contact_world::new(garment.clone(), Some(&body), &state)
                    .map_err(|error| format!("Cannot finish seated lower buttons: {error}"))?;
                lower_buttons_finished_early = true;
                if std::env::var_os("LEKALO_STAGE_LAST_VERBOSE").is_some() {
                    eprintln!("seated lower buttons finish after step {completed_steps}");
                }
            }
        }
        if let Some(plan) = collar_forming
            .as_ref()
            .filter(|plan| frame == plan.after_drape_frames + 1)
        {
            drop(solver);
            let forming = plan.derive(&mut Arc::make_mut(&mut garment).mesh, &state, &body)?;
            solver = crate::contact_world::new(garment.clone(), Some(&body), &state)
                .map_err(|error| format!("Cannot start current sewn collar forming: {error}"))?;
            let original = state.x.clone();
            let profile = VbdSettings {
                damping: 8.,
                iterations: 8,
                max_substeps: 2,
                ..drape.clone()
            };
            for i in 1..=forming.frames {
                solver
                    .step(&mut state, &profile, forming.grab_at(&original, i).as_ref())
                    .map_err(|error| format!("Current sewn collar forming frame {i}: {error}"))?;
                completed_steps += 1;
                if i % 4 == 0 || i == forming.frames {
                    emit(
                        write,
                        Event::Frame {
                            step: completed_steps,
                            phase: "drape",
                            operation: None,
                            positions: wire_positions(&state.x, wire_count),
                            active_vertices: None,
                            gaps: gaps(&garment, &state, closure_range.clone()),
                        },
                    )?;
                }
            }
            if !forming.press_edges.is_empty() {
                drop(solver);
                forming.press_formed_cloth(&mut Arc::make_mut(&mut garment).mesh, &state)?;
                solver = crate::contact_world::new(garment.clone(), Some(&body), &state).map_err(
                    |error| format!("Cannot retain accepted native collar fold: {error}"),
                )?;
            }
        }
        if finishing && frame == drape_frames + 1 {
            // Stiffness lives in the solver's stitch cache. Rebuild at the accepted pose,
            // retaining its positions and velocities and revalidating all contacts.
            drop(solver);
            let active = Arc::make_mut(&mut garment);
            if let Some(press) = &options.placket_upper_return {
                upper_return_press = press.apply(active, &state, &options.hem_creases,
                    closure_range.clone(), &closure_finishing_stiffness_n_per_m)?;
            }
            for seam in &mut active.seams[closure_range.clone()] {
                if let Some(stiffness) = input::client_button_id(&seam.id)
                    .and_then(|id| closure_finishing_stiffness_n_per_m.get(id))
                {
                    seam.stiffness = *stiffness;
                }
            }
            solver = crate::contact_world::new(garment.clone(), Some(&body), &state)
                .map_err(|err| format!("Cannot start closure finishing: {err}"))?;
        }
        if late_facing && frame == base_drape_frame + 1 {
            // Keep the accepted geometry, velocities and active button tacks.
            // Rebuilding makes the new stitches visible to native OGC contact.
            drop(solver);
            let active = Arc::make_mut(&mut garment);
            release_for_seams(active, &mut held, &facing_tacks);
            active.seams.append(&mut facing_tacks);
            solver = crate::contact_world::new(garment.clone(), Some(&body), &state)
                .map_err(|err| format!("Cannot attach finishing stitches: {err}"))?;
        }
        solver
            .step(&mut state, &drape, authored_fold_brace.as_ref())
            .map_err(|err| format!("Drape frame {frame}: {err}"))?;
        completed_steps += 1;
        if completed_steps % frame_every == 0 || frame == drape_frames || frame == final_drape_frame
        {
            emit(
                write,
                Event::Frame {
                    step: completed_steps,
                    phase: "drape",
                    operation: None,
                    positions: wire_positions(&state.x, wire_count),
                    active_vertices: None,
                    gaps: gaps(&garment, &state, closure_range.clone()),
                },
            )?;
        }
    }

    if let Some(press) = upper_return_press {
        drop(solver);
        press.release(Arc::make_mut(&mut garment), &state);
        solver = crate::contact_world::new(garment.clone(), Some(&body), &state)
            .map_err(|error| format!("Cannot release the upper placket presser: {error}"))?;
    }

    let mut live_settings = drape;
    if let Some(plan) = late {
        live_settings = VbdSettings {
            damping: 4.,
            iterations: 8,
            max_substeps: 2,
            ..live_settings
        };
        let split_return = plan
            .phases
            .first()
            .is_none_or(|phase| phase.uses_return_rows());
        drop(solver);
        let active = Arc::make_mut(&mut garment);
        for seam in &mut active.seams {
            if let Some(stiffness) = late_stiffness.get(&seam.id) {
                seam.stiffness = *stiffness;
            }
        }
        let mut phases = plan.phases.into_iter();
        let mut active_solver = match phases.next() {
            None => crate::contact_world::new(garment.clone(), Some(&body), &state),
            Some(first) if split_return => {
                first.place_return(&mut garment, &mut state, &body, live_settings.dt)
            }
            Some(first) => {
                first.activate(active, &mut state, live_settings.dt, 0., None)?;
                if let Some(backing) = phases.next() {
                    backing.activate(active, &mut state, live_settings.dt, 0., None)?;
                }
                crate::contact_world::new(garment.clone(), Some(&body), &state)
            }
        }
        .map_err(|err| format!("Cannot settle cloth finishing: {err}"))?;
        let mut phase = 0;
        loop {
            let frames = match (split_return, phase) {
                (true, 0) | (_, 2) => 56,
                (true, 1) => 32,
                (_, 0) => 64,
                _ => 56,
            };
            for frame in 1..=frames {
                active_solver
                    .step(&mut state, &live_settings, None)
                    .map_err(|err| {
                        format!("Back construction phase {phase}, frame {frame}: {err}")
                    })?;
                completed_steps += 1;
                if frame == 1 || frame == frames || completed_steps % frame_every == 0 {
                    emit(
                        write,
                        Event::Frame {
                            step: completed_steps,
                            phase: "construction",
                            operation: None,
                            positions: wire_positions(&state.x, wire_count),
                            active_vertices: Some(state.x.len()),
                            gaps: gaps(&garment, &state, closure_range.clone()),
                        },
                    )?;
                }
            }
            let Some(finish) = phases.next() else {
                solver = active_solver;
                break;
            };
            drop(active_solver);
            finish.activate(
                Arc::make_mut(&mut garment),
                &mut state,
                live_settings.dt,
                0.,
                None,
            )?;
            active_solver = crate::contact_world::new(garment.clone(), Some(&body), &state)
                .map_err(|err| format!("Cannot settle cloth finishing phase {phase}: {err}"))?;
            phase += 1;
        }
    }

    emit(
        write,
        Event::Done {
            step: completed_steps,
            gaps: gaps(&garment, &state, closure_range.clone()),
            elapsed_ms: started.elapsed().as_millis(),
            contact_pressure_pa: fit_pressure::pressure_pa(&solver, &state, &live_settings.contact),
        },
    )?;
    Ok(Fitted {
        garment,
        body,
        zipper_rails,
        state,
        solver,
        settings: live_settings,
        step: completed_steps,
        closures: closure_range,
        relax_assembly: assembly_front_panels.is_some(),
    })
}

fn run(write: &mut impl Write) -> Result<(), String> {
    let arg = std::env::args().nth(1);
    if arg.as_deref() == Some("--version") {
        return writeln!(write, "{ENGINE} {REVISION}").map_err(|err| err.to_string());
    }
    let mut read = io::stdin().lock();
    if arg.as_deref() == Some("--interactive") {
        let mut line = String::new();
        read.read_line(&mut line).map_err(|err| err.to_string())?;
        let request =
            serde_json::from_str(&line).map_err(|err| format!("Invalid input JSON: {err}"))?;
        let fitted = fit(request, write, true)?;
        return interaction::run(fitted, read, write);
    }
    if let Some(arg) = arg {
        return Err(format!("Unknown option {arg}"));
    }
    let request =
        serde_json::from_reader(read).map_err(|err| format!("Invalid input JSON: {err}"))?;
    fit(request, write, false)?;
    Ok(())
}

fn main() -> ExitCode {
    match run(&mut io::BufWriter::new(io::stdout().lock())) {
        Ok(()) => ExitCode::SUCCESS,
        Err(err) => {
            eprintln!("{err}");
            ExitCode::FAILURE
        }
    }
}
