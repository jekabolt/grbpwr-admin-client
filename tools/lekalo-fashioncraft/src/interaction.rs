use crate::{
    emit,
    input::{barycentric, surface_face},
    Fitted, Gaps,
};
use fashioncraft::vbd::{grab::surface_patch, Grab, VbdSettings};
use glam::DVec3;
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, BTreeSet},
    io::{BufRead, Write},
    sync::Arc,
};

const GRAB_RADIUS_M: f64 = 0.05;
const GRAB_STIFFNESS_N_PER_M: f64 = 150.;

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
enum Command {
    Begin {
        vertices: [usize; 3],
        weights: [f64; 3],
        target: [f64; 3],
    },
    Move {
        target: [f64; 3],
    },
    End,
    Settle,
    Freeze {
        panels: Vec<String>,
        frozen: bool,
    },
    Zip {
        group: String,
        rails: Vec<crate::zipper::RailUpdate>,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Request {
    request_id: u64,
    #[serde(flatten)]
    command: Command,
}

#[derive(Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
enum Response<'a> {
    DragFrame {
        request_id: u64,
        step: usize,
        positions: &'a [DVec3],
        #[serde(flatten)]
        gaps: Gaps,
        active: bool,
        #[serde(skip_serializing_if = "Option::is_none")]
        contact_pressure_pa: Option<Vec<f64>>,
    },
    DragError {
        #[serde(skip_serializing_if = "Option::is_none")]
        request_id: Option<u64>,
        message: String,
    },
}

pub(super) fn run(
    mut fit: Fitted,
    read: impl BufRead,
    write: &mut impl Write,
) -> Result<(), String> {
    let mut grab = None;
    let mut prior_pins = BTreeMap::new();
    // Keep the drape's contact and material settings while bounding the work per pointer update.
    fit.settings.max_substeps = 2;
    fit.settings.iterations = 8;
    // Passive cloth can use extra contact iterations and dissipate motion. Drag keeps its
    // original settings so the fit responds normally to the pointer.
    let passive = VbdSettings {
        max_substeps: 3,
        iterations: 12,
        damping: 6.,
        ..fit.settings.clone()
    };

    let fitted_drag = VbdSettings {
        dt: 1. / 40.,
        max_substeps: 3,
        ..fit.settings.clone()
    };

    for line in read.lines() {
        let line = line.map_err(|err| err.to_string())?;
        if line.trim().is_empty() {
            continue;
        }
        let request: Request = match serde_json::from_str(&line) {
            Ok(request) => request,
            Err(error) => {
                let request_id = serde_json::from_str::<serde_json::Value>(&line)
                    .ok()
                    .and_then(|value| value.get("requestId")?.as_u64());
                emit(
                    write,
                    Response::DragError {
                        request_id,
                        message: format!("Invalid drag command: {error}"),
                    },
                )?;
                continue;
            }
        };
        let request_id = request.request_id;
        let settings = match (&request.command, fit.relax_assembly) {
            (Command::Settle, true) => Some(&passive),
            (Command::Move { .. }, true) => Some(&fitted_drag),
            _ => None,
        };
        let advance = match apply_command(&mut fit, &mut grab, &mut prior_pins, request.command) {
            Ok(advance) => advance,
            Err(message) => {
                emit(
                    write,
                    Response::DragError {
                        request_id: Some(request_id),
                        message,
                    },
                )?;
                continue;
            }
        };
        let settings = settings.unwrap_or(&fit.settings);
        if advance {
            if let Err(message) = fit.solver.step(&mut fit.state, settings, grab.as_ref()) {
                let message = format!("FashionCraft drag step failed: {message}");
                emit(
                    write,
                    Response::DragError {
                        request_id: Some(request_id),
                        message: message.clone(),
                    },
                )?;
                return Err(message);
            }
            fit.step += 1;
        }

        emit(
            write,
            Response::DragFrame {
                request_id,
                step: fit.step,
                positions: &fit.state.x,
                gaps: fit.gaps(),
                active: grab.is_some(),
                contact_pressure_pa: if grab.is_none() {
                    crate::fit_pressure::pressure_pa(&fit.solver, &fit.state, &settings.contact)
                } else {
                    None
                },
            },
        )?;
    }
    Ok(())
}

fn apply_command(
    fit: &mut Fitted,
    grab: &mut Option<Grab>,
    prior_pins: &mut BTreeMap<usize, Vec<Option<DVec3>>>,
    command: Command,
) -> Result<bool, String> {
    match command {
        Command::Begin {
            vertices,
            weights,
            target,
        } => {
            if grab.is_some() {
                return Err("A cloth grab is already active".into());
            }
            *grab = Some(make_grab(fit, vertices, weights, drag_target(target)?)?);
            Ok(false)
        }
        Command::Move { target } => {
            let current = grab.as_mut().ok_or("Begin a cloth grab before moving it")?;
            current.target = drag_target(target)?;
            Ok(true)
        }
        Command::End => Ok(grab.take().is_some()),
        Command::Zip { group, rails } => {
            crate::zipper::update(fit, &group, rails)?;
            Ok(false)
        }
        Command::Freeze { panels, frozen } => {
            if grab.is_some() {
                return Err("Release the cloth grab before changing frozen pieces".into());
            }
            set_frozen_panels(fit, prior_pins, panels, frozen)?;
            Ok(false)
        }
        Command::Settle => {
            if grab.is_some() {
                return Err("Release the cloth grab before settling it".into());
            }
            Ok(true)
        }
    }
}

fn set_frozen_panels(
    fit: &mut Fitted,
    prior_pins: &mut BTreeMap<usize, Vec<Option<DVec3>>>,
    panels: Vec<String>,
    frozen: bool,
) -> Result<(), String> {
    if panels.is_empty() {
        return Err("Select a fitted piece to freeze it".into());
    }
    let indices = panels
        .into_iter()
        .map(|id| {
            fit.garment
                .panels
                .iter()
                .position(|panel| panel.id == id)
                .ok_or_else(|| format!("Unknown fitted panel {id}"))
        })
        .collect::<Result<BTreeSet<_>, _>>()?;
    let garment = Arc::make_mut(&mut fit.garment);
    for index in indices {
        let vertices = garment.panels[index].vertices.clone();
        let pins = &mut garment.mesh.pins[vertices.clone()];
        if frozen {
            if prior_pins.contains_key(&index) {
                continue;
            }
            prior_pins.insert(index, pins.to_vec());
            for (pin, position) in pins.iter_mut().zip(&fit.state.x[vertices.clone()]) {
                *pin = Some(*position);
            }
        } else if let Some(previous) = prior_pins.remove(&index) {
            pins.copy_from_slice(&previous);
        } else {
            continue;
        }
        fit.state.v[vertices].fill(DVec3::ZERO);
    }
    // The topology and contact exclusions are unchanged. The solver reads pin
    // targets on every step, so its current contact world can stay active.
    fit.solver.garment = fit.garment.clone();
    Ok(())
}

fn drag_target(values: [f64; 3]) -> Result<DVec3, String> {
    let target = DVec3::from_array(values);
    if !target.length_squared().is_finite() {
        return Err("Invalid world-space drag target".into());
    }
    Ok(target)
}

fn make_grab(
    fit: &Fitted,
    vertices: [usize; 3],
    weights: [f64; 3],
    target: DVec3,
) -> Result<Grab, String> {
    let garment = &fit.garment;
    let (panel, picked) =
        surface_face(garment, vertices).ok_or("Pick a triangle on the fitted cloth")?;
    let weights = barycentric(weights)
        .ok_or("Drag weights must be barycentric coordinates on the picked triangle")?;
    let center = vertices
        .into_iter()
        .zip(weights)
        .map(|(vertex, weight)| fit.state.x[vertex] * weight)
        .sum();
    let patch = surface_patch(
        &garment.mesh,
        &fit.state.x,
        panel.triangles.clone(),
        picked,
        center,
        GRAB_RADIUS_M,
    );
    Ok(Grab {
        vertices,
        weights,
        patch,
        target,
        stiffness: GRAB_STIFFNESS_N_PER_M * if fit.relax_assembly { 1.55 } else { 1. },
    })
}
