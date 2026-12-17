//! Browser-only ABI for the otherwise unchanged native fitting engine.
//!
//! WASI command modules cannot yield from a blocking stdin read back to a browser worker. These
//! exports keep the fitted solver alive and return after each command batch instead. The worker
//! can therefore receive pointer messages between native steps without shared memory or threads.

use crate::{
    emit,
    input::{Request as FitRequest, barycentric, surface_face},
    Fitted, Gaps,
};
use fashioncraft::vbd::{Grab, VbdSettings, grab::surface_patch};
use glam::DVec3;
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, BTreeSet},
    io::{self, Write},
    ptr,
    slice,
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
    Move { target: [f64; 3] },
    End,
    Settle,
    Freeze { panels: Vec<String>, frozen: bool },
    Zip {
        group: String,
        rails: Vec<crate::zipper::RailUpdate>,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CommandRequest {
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

struct BrowserSession {
    fit: Fitted,
    grab: Option<Grab>,
    prior_pins: BTreeMap<usize, Vec<Option<DVec3>>>,
    passive: VbdSettings,
    fitted_drag: VbdSettings,
}

impl BrowserSession {
    fn new(mut fit: Fitted) -> Self {
        fit.settings.max_substeps = 2;
        fit.settings.iterations = 8;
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
        Self {
            fit,
            grab: None,
            prior_pins: BTreeMap::new(),
            passive,
            fitted_drag,
        }
    }

    fn run(&mut self, input: &[u8], write: &mut impl Write) -> Result<(), String> {
        let text = std::str::from_utf8(input).map_err(|error| error.to_string())?;
        for line in text.lines().filter(|line| !line.trim().is_empty()) {
            let request: CommandRequest = match serde_json::from_str(line) {
                Ok(request) => request,
                Err(error) => {
                    let request_id = serde_json::from_str::<serde_json::Value>(line)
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
            self.run_command(request, write)?;
        }
        Ok(())
    }

    fn run_command(
        &mut self,
        request: CommandRequest,
        write: &mut impl Write,
    ) -> Result<(), String> {
        let request_id = request.request_id;
        let settings = match (&request.command, self.fit.relax_assembly) {
            (Command::Settle, true) => Some(self.passive.clone()),
            (Command::Move { .. }, true) => Some(self.fitted_drag.clone()),
            _ => None,
        };
        let advance = match apply_command(
            &mut self.fit,
            &mut self.grab,
            &mut self.prior_pins,
            request.command,
        ) {
            Ok(advance) => advance,
            Err(message) => {
                emit(
                    write,
                    Response::DragError {
                        request_id: Some(request_id),
                        message,
                    },
                )?;
                return Ok(());
            }
        };
        let settings = settings.as_ref().unwrap_or(&self.fit.settings);
        if advance {
            if let Err(message) = self.fit.solver.step(
                &mut self.fit.state,
                settings,
                self.grab.as_ref(),
            ) {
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
            self.fit.step += 1;
        }
        emit(
            write,
            Response::DragFrame {
                request_id,
                step: self.fit.step,
                positions: &self.fit.state.x,
                gaps: self.fit.gaps(),
                active: self.grab.is_some(),
                contact_pressure_pa: if self.grab.is_none() {
                    crate::fit_pressure::pressure_pa(
                        &self.fit.solver,
                        &self.fit.state,
                        &settings.contact,
                    )
                } else {
                    None
                },
            },
        )
    }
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

static mut SESSION: *mut BrowserSession = ptr::null_mut();

fn write_error(write: &mut impl Write, message: String) {
    let _ = emit(
        write,
        serde_json::json!({ "type": "error", "message": message }),
    );
}

fn input<'a>(pointer: *const u8, length: usize) -> Result<&'a [u8], String> {
    if pointer.is_null() && length != 0 {
        return Err("The browser fitting input is missing".into());
    }
    // SAFETY: JavaScript owns this allocation until the synchronous export returns.
    Ok(unsafe { slice::from_raw_parts(pointer, length) })
}

#[unsafe(no_mangle)]
pub extern "C" fn lekalo_alloc(length: usize) -> *mut u8 {
    let mut buffer = Vec::<u8>::with_capacity(length);
    let pointer = buffer.as_mut_ptr();
    std::mem::forget(buffer);
    pointer
}

#[unsafe(no_mangle)]
pub extern "C" fn lekalo_dealloc(pointer: *mut u8, capacity: usize) {
    if pointer.is_null() {
        return;
    }
    // SAFETY: this is the pointer/capacity pair returned by `lekalo_alloc`.
    unsafe { drop(Vec::from_raw_parts(pointer, 0, capacity)) };
}

#[unsafe(no_mangle)]
pub extern "C" fn lekalo_fit(pointer: *const u8, length: usize) -> i32 {
    let mut write = io::BufWriter::new(io::stdout().lock());
    let result = input(pointer, length)
        .and_then(|bytes| {
            serde_json::from_slice::<FitRequest>(bytes)
                .map_err(|error| format!("Invalid input JSON: {error}"))
        })
        .and_then(|request| crate::fit(request, &mut write, true))
        .map(BrowserSession::new);
    match result {
        Ok(session) => {
            // SAFETY: the worker calls exports serially on one thread.
            unsafe {
                if !SESSION.is_null() {
                    drop(Box::from_raw(SESSION));
                }
                SESSION = Box::into_raw(Box::new(session));
            }
            0
        }
        Err(message) => {
            write_error(&mut write, message);
            1
        }
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn lekalo_commands(pointer: *const u8, length: usize) -> i32 {
    let mut write = io::BufWriter::new(io::stdout().lock());
    let bytes = match input(pointer, length) {
        Ok(bytes) => bytes,
        Err(message) => {
            write_error(&mut write, message);
            return 1;
        }
    };
    // SAFETY: the worker serializes all calls; this pointer remains live until a later fit.
    let session = unsafe { SESSION.as_mut() };
    let Some(session) = session else {
        write_error(&mut write, "The browser fitting session has ended".into());
        return 1;
    };
    match session.run(bytes, &mut write) {
        Ok(()) => 0,
        Err(message) => {
            write_error(&mut write, message);
            1
        }
    }
}
