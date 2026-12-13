//! Temporary front positioning derived from the actual authored button and fold chart.
use crate::{
    Event, attach_closures,
    collar_shape_probe::{Probe, Target},
    emit, gaps, wire_positions,
};
use fashioncraft::{
    avatar::SurfaceMesh,
    garment::{CompiledGarment, seam::CompiledSeam},
    model::State,
    vbd::{Grab, VbdSettings, grab::PatchAttachment},
};
use glam::DVec3;
use serde::Deserialize;
use std::{collections::BTreeMap, io::Write, ops::Range, sync::Arc};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PlacketForming {
    support: [usize; 3],
    support_local: usize,
    button_ids: Vec<String>,
    delayed_button_id: Option<String>,
    #[serde(default)]
    finish_lower_buttons_early: bool,
    samples: Vec<Sample>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Sample {
    vertex: usize,
    interval: usize,
    proportion: f64,
    folded_x_m: f64,
    raw_width_m: f64,
    over: bool,
}

const SEAT_FRAMES: usize = 66;
const RAMP_FRAMES: usize = 18;
const RELEASE_FRAMES: usize = 10;

struct LastButtonTarget {
    vertex: usize,
    start: DVec3,
    outside: DVec3,
    goal: DVec3,
    weight: f64,
}

fn smooth(t: f64) -> f64 {
    let t = t.clamp(0., 1.);
    t * t * (3. - 2. * t)
}

fn button_points(seam: &CompiledSeam, state: &State) -> Result<[DVec3; 2], String> {
    let site = seam
        .probes
        .first()
        .ok_or("The last button has no real cloth anchors")?;
    let mut points = [DVec3::ZERO; 2];
    let mut weight = [0.; 2];
    for &(i, c) in &site.terms {
        let side = usize::from(c < 0.);
        points[side] += state.x[i] * c.abs();
        weight[side] += c.abs();
    }
    if weight.iter().any(|w| (*w - 1.).abs() > 1e-8) {
        return Err("The last fastening needs two original material locations".into());
    }
    Ok(points)
}

fn button_panels(
    seam: &CompiledSeam,
    garment: &CompiledGarment,
) -> Result<[Range<usize>; 2], String> {
    let points = seam
        .probes
        .first()
        .ok_or("The last button has no original panel attachments")?;
    let side = |cover: bool| {
        let v = points.terms.iter().find(|(_, w)| (*w < 0.) == cover)?.0;
        garment
            .panels
            .iter()
            .find(|panel| panel.vertices.contains(&v))
            .map(|panel| panel.triangles.clone())
    };
    let under = side(false).ok_or("Missing the button panel")?;
    let over = side(true).ok_or("Missing the buttonhole panel")?;
    if under == over {
        return Err("A delayed placket closure needs opposing plies".into());
    }
    Ok([under, over])
}

fn placket_order(
    garment: &CompiledGarment,
    state: &State,
    seam: &CompiledSeam,
    ranges: &[Range<usize>; 2],
) -> Result<(f64, f64, usize), String> {
    let [under, over] = button_points(seam, state)?;
    let center = under.lerp(over, 0.5);
    let mut outward = 0;
    for offset in [-0.004, -0.0025, -0.001, 0., 0.001, 0.0025, 0.004] {
        let x = center.x + offset;
        let y = center.y;
        let fd = |r: Range<usize>| {
            garment.mesh.triangles[r]
                .iter()
                .filter_map(|t| triangle_depth(t.vertices.map(|i| state.x[i]), x, y))
                .fold(f64::NEG_INFINITY, f64::max)
        };
        let d0 = fd(ranges[0].clone());
        let d1 = fd(ranges[1].clone());
        outward += usize::from(d0.is_finite() && d1.is_finite() && d1 > d0 + 0.0007);
    }
    Ok((under.distance(over), (over - under).z, outward))
}

// Only longitudinal clearance between the actual material stations can admit early fastening.
fn spring_meets_face(start: DVec3, direction: DVec3, length: f64, [a, b, c]: [DVec3; 3]) -> bool {
    let u = b - a;
    let v = c - a;
    let cross = direction.cross(v);
    let determinant = u.dot(cross);
    if determinant.abs() < 1e-12 {
        return false;
    }
    let delta = start - a;
    let first = delta.dot(cross) / determinant;
    if !(-1e-7..=1.0000001).contains(&first) {
        return false;
    }
    let orthogonal = delta.cross(u);
    let second = direction.dot(orthogonal) / determinant;
    if second < -1e-7 || first + second > 1.0000001 {
        return false;
    }
    let at = v.dot(orthogonal) / determinant;
    0.0002 < at && at < length - 0.0002
}

fn ready_to_finish(
    seam: &CompiledSeam,
    garment: &CompiledGarment,
    state: &State,
    body: &SurfaceMesh,
) -> bool {
    let Ok([under, over]) = button_points(seam, state) else {
        return false;
    };
    let Some(witness) = seam.probes.first() else {
        return false;
    };
    let normal = |is_outer: bool| {
        let vertices: [usize; 3] = witness
            .terms
            .iter()
            .filter(|(_, weight)| (*weight < 0.) == is_outer)
            .map(|&(index, _)| index)
            .collect::<Vec<_>>()
            .try_into()
            .ok()?;
        let (_, face) = crate::input::surface_face(garment, vertices)?;
        let [a, b, c] = face.map(|i| state.x[i]);
        Some((b - a).cross(c - a).normalize_or_zero())
    };
    let (Some(a), Some(b)) = (normal(false), normal(true)) else {
        return false;
    };
    if a.z <= 0.5 || b.z <= 0.5 || a.dot(b) <= 0.75 {
        return false;
    }
    let delta = over - under;
    let length = delta.length();
    let depth = delta.dot((a + b).normalize_or_zero());
    if !(0.001..=0.010).contains(&depth) || length >= 0.012 || depth < length * 0.55 {
        return false;
    }
    let direction = delta / length;
    !garment
        .mesh
        .triangles
        .iter()
        .any(|face| spring_meets_face(under, direction, length, face.vertices.map(|i| state.x[i])))
        && !body
            .triangles
            .iter()
            .any(|face| spring_meets_face(under, direction, length, face.map(|i| body.vertices[i])))
}

impl PlacketForming {
    pub(crate) fn seated_lower_finishing(
        &self,
        garment: &CompiledGarment,
        state: &State,
        body: &SurfaceMesh,
        closure_range: Range<usize>,
        final_stiffness: &BTreeMap<String, f64>,
    ) -> Option<[(usize, f64); 2]> {
        if !self.finish_lower_buttons_early
            || self.button_ids.len() != 6
            || self.delayed_button_id.as_ref() != self.button_ids.first()
        {
            return None;
        }
        let find_seated = |id: &String| {
            let index = closure_range.clone().find(|&index| {
                crate::input::client_button_id(&garment.seams[index].id) == Some(id)
            })?;
            let stiffness = *final_stiffness.get(id)?;
            ready_to_finish(&garment.seams[index], garment, state, body)
                .then_some((index, stiffness))
        };
        Some([
            find_seated(&self.button_ids[0])?,
            find_seated(&self.button_ids[1])?,
        ])
    }

    fn patch(
        &self,
        closures: &[CompiledSeam],
        body: &SurfaceMesh,
        state: &State,
    ) -> Result<Probe, String> {
        if self.support_local >= 3
            || self.support.iter().any(|&i| i >= state.x.len())
            || self.button_ids.len() < 2
            || self.samples.is_empty()
            || self.samples.len() > 512
            || self.samples.windows(2).any(|s| s[0].vertex >= s[1].vertex)
        {
            return Err(
                "The authored placket forming points do not match the cloth topology".into(),
            );
        }
        let centers = self
            .button_ids
            .iter()
            .map(|id| {
                let closure = closures
                    .iter()
                    .find(|seam| crate::input::client_button_id(&seam.id) == Some(id))
                    .ok_or("The placket forming plan refers to an inactive button")?;
                let point = closure
                    .probes
                    .first()
                    .ok_or("A placket button has no cloth attachments")?;
                Ok(point
                    .terms
                    .iter()
                    .map(|&(i, w)| state.x[i] * (0.5 * w.abs()))
                    .sum::<DVec3>())
            })
            .collect::<Result<Vec<_>, &str>>()?;
        let mut targets = Vec::with_capacity(self.samples.len());
        for p in &self.samples {
            let lower_end = p.interval == 0 && p.proportion < 0.;
            let minimum = if lower_end { -0.75 } else { 0. };
            if p.vertex >= state.x.len()
                || p.interval >= centers.len() - 1
                || !(minimum..=1.).contains(&p.proportion)
                || p.folded_x_m.abs() > 0.04
                || !p.folded_x_m.is_finite()
                || !(0. ..=0.025).contains(&p.raw_width_m)
            {
                return Err("A placket sample is outside its authored closure interval".into());
            }
            let original = state.x[p.vertex];
            let center = centers[p.interval].lerp(centers[p.interval + 1], p.proportion.max(0.));
            let x = center.x + p.folded_x_m;
            let y = if lower_end {
                original.y
            } else {
                original.y + (center.y - original.y) * 0.65
            };
            let skin = front_depth(body, x, y);
            let level = (center.z - 0.035).max(skin + 0.009);
            let z = (skin + 0.0034)
                .max(level + (if p.over { 0.006 } else { 0. }) - p.raw_width_m * 0.35);
            let stage_x = original.x + (x - original.x) * (if p.over { 0.46 } else { 0.68 });
            let stage_z = (front_depth(body, stage_x, y) + (if p.over { 0.024 } else { 0.009 }))
                .max(z + (if p.over { 0.014 } else { 0.004 }))
                .max(original.z);
            let cap =
                |target: DVec3| (original + (target - original).clamp_length_max(0.35)).to_array();
            targets.push(Target {
                vertex: p.vertex,
                target: cap(DVec3::new(x, y, z)),
                clearance_waypoint: cap(DVec3::new(stage_x, y, stage_z)),
                weight: if lower_end {
                    0.5 * (1. + p.proportion / 0.85)
                } else if p.raw_width_m < 0.001 {
                    0.82
                } else {
                    0.55
                },
            });
        }
        let core_weight: f64 = self
            .samples
            .iter()
            .zip(&targets)
            .filter(|(sample, _)| sample.proportion >= 0.)
            .map(|(_, p)| p.weight)
            .sum();
        if core_weight <= 0. {
            return Err("The placket needs authored samples between its fasteners".into());
        }
        let weight: f64 = targets.iter().map(|p| p.weight).sum();
        Ok(Probe {
            support: self.support,
            support_local: self.support_local,
            targets,
            stiffness: 3000. * weight / core_weight,
            frames: 56,
            press_edges: Vec::new(),
            press_gain: 0.,
        })
    }

    fn tail_targets(
        &self,
        body: &SurfaceMesh,
        state: &State,
        seam: &CompiledSeam,
    ) -> Result<Vec<LastButtonTarget>, String> {
        let points = button_points(seam, state)?;
        let center = points[0].lerp(points[1], 0.5);
        let mut targets = Vec::new();
        for p in &self.samples {
            if p.interval != 0
                || !(p.proportion < 0. || p.proportion <= 0.225 && p.raw_width_m < 0.001)
            {
                continue;
            }
            let side = usize::from(p.over);
            let start = state.x[p.vertex];
            let y = start.y + (center.y - points[side].y) * 0.90;
            let x = center.x + p.folded_x_m;
            let skin = front_depth(body, x, y);
            let base = (skin + 0.0065).max(points[0].z.min(points[1].z) - 0.005);
            let z = base + if p.over { 0.008 } else { 0. };
            let goal = DVec3::new(x, y, (z - p.raw_width_m * 0.30).max(skin + 0.0035));
            let out = if p.over { 0.013 } else { -0.010 };
            let outside = DVec3::new(x + out, y, goal.z + if p.over { 0.016 } else { 0.003 });
            let limited = |target: DVec3| start + (target - start).clamp_length_max(0.20);
            targets.push(LastButtonTarget {
                vertex: p.vertex,
                start,
                goal: limited(goal),
                outside: limited(outside),
                weight: if p.raw_width_m > 0.001 { 0.62 } else { 1. },
            });
        }
        if targets.len() < 6 {
            return Err("Missing the source cloth around the last button".into());
        }
        Ok(targets)
    }

    fn tail_grab(
        &self,
        state: &State,
        targets: &[LastButtonTarget],
        frame: usize,
        after: Option<usize>,
    ) -> Option<Grab> {
        let release = after.unwrap_or(0).saturating_sub(RAMP_FRAMES);
        if release >= RELEASE_FRAMES {
            return None;
        }
        let anchor = state.x[self.support[self.support_local]];
        let mut weights = [0.; 3];
        weights[self.support_local] = 1.;
        let total = targets.iter().map(|t| t.weight).sum::<f64>();
        let stage = frame as f64;
        let patch = targets
            .iter()
            .map(|t| {
                let at = if stage < 18. {
                    t.start.lerp(t.outside, smooth(stage / 18.))
                } else {
                    t.outside.lerp(t.goal, smooth((stage - 18.) / 23.))
                };
                PatchAttachment {
                    vertex: t.vertex,
                    offset: at - anchor,
                    weight: t.weight / total,
                }
            })
            .collect();
        Some(Grab {
            vertices: self.support,
            weights,
            target: anchor,
            patch,
            stiffness: 2200.
                * smooth(stage / 7.)
                * smooth(1. - release as f64 / RELEASE_FRAMES as f64),
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub(crate) fn position_and_fasten(
        &self,
        garment: &mut Arc<CompiledGarment>,
        body: &SurfaceMesh,
        state: &mut State,
        closures: &mut Vec<CompiledSeam>,
        sewing: &VbdSettings,
        completed_steps: &mut usize,
        frame_every: usize,
        wire_count: usize,
        write: &mut impl Write,
    ) -> Result<Range<usize>, String> {
        let delayed_id = self.delayed_button_id.as_deref();
        if delayed_id.is_some() && self.button_ids.first().map(String::as_str) != delayed_id {
            return Err("Only the last authored placket button can be delayed".into());
        }
        let delayed_index = delayed_id.and_then(|id| {
            closures
                .iter()
                .position(|seam| crate::input::client_button_id(&seam.id) == Some(id))
        });
        if delayed_id.is_some() && delayed_index.is_none() {
            // The user left its real button open. Never synthesize this closure.
            return Ok(attach_closures(garment, closures));
        }
        let shape = self.patch(closures, body, state)?;
        let delayed = delayed_index.map(|i| closures.remove(i));
        let original = state.x.clone();
        let mut solver = crate::contact_world::new(garment.clone(), Some(body), state)
            .map_err(|error| format!("Cannot arrange the open plackets: {error}"))?;
        let form = VbdSettings {
            damping: 6.,
            iterations: 8,
            max_substeps: 2,
            ..sewing.clone()
        };
        let mut closure_range = garment.seams.len()..garment.seams.len();
        for frame in 1..=shape.frames {
            if frame == shape.frames * 4 / 5 {
                drop(solver);
                closure_range = attach_closures(garment, closures);
                solver = crate::contact_world::new(garment.clone(), Some(body), state)
                    .map_err(|error| format!("Cannot fasten the arranged plackets: {error}"))?;
            }
            solver
                .step(state, &form, shape.grab_at(&original, frame).as_ref())
                .map_err(|error| format!("Placket forming frame {frame}: {error}"))?;
            *completed_steps += 1;
            if *completed_steps % frame_every == 0 || frame == shape.frames {
                emit(
                    write,
                    Event::Frame {
                        step: *completed_steps,
                        phase: "fastening",
                        operation: None,
                        positions: wire_positions(&state.x, wire_count),
                        active_vertices: None,
                        gaps: gaps(garment, state, closure_range.clone()),
                    },
                )?;
            }
        }
        if let Some(last) = delayed {
            let first_step = *completed_steps;
            let ranges = button_panels(&last, garment)?;
            let targets = self.tail_targets(body, state, &last)?;
            let stiffness = last.stiffness;
            let mut last = Some(last);
            let mut consecutive = 0;
            let mut appended = None;
            for frame in 1..=SEAT_FRAMES + RAMP_FRAMES + RELEASE_FRAMES {
                let after = appended.map(|at| frame - at);
                if after.is_some_and(|age| age > RAMP_FRAMES + RELEASE_FRAMES) {
                    break;
                }
                if let Some(age) = after.filter(|age| [6, 12, RAMP_FRAMES].contains(age)) {
                    drop(solver);
                    let active = Arc::make_mut(garment);
                    let spring = &mut active.seams[closure_range.end - 1];
                    spring.stiffness =
                        stiffness * (0.25 + 0.75 * (age as f64 / RAMP_FRAMES as f64));
                    solver = crate::contact_world::new(garment.clone(), Some(body), state)
                        .map_err(|error| {
                            format!("Cannot tighten the seated last button: {error}")
                        })?;
                }
                let grip = self.tail_grab(state, &targets, frame, after);
                solver.step(state, &form, grip.as_ref()).map_err(|error| {
                    format!("Seating the lower placket at frame {frame}: {error}")
                })?;
                *completed_steps += 1;
                if let Some(pending) = last.as_ref() {
                    let order = placket_order(garment, state, pending, &ranges)?;
                    if frame % 8 == 0 && std::env::var_os("LEKALO_STAGE_LAST_VERBOSE").is_some() {
                        eprintln!(
                            "tail at {}: separation {:.2}mm, depth {:.2}mm, overlap {}/7",
                            *completed_steps,
                            order.0 * 1000.,
                            order.1 * 1000.,
                            order.2
                        );
                    }
                    if frame >= 41 && order.0 <= 0.032 && order.1 >= 0.002 && order.2 >= 5 {
                        consecutive += 1;
                    } else {
                        consecutive = 0;
                    }
                    if consecutive == 3 {
                        drop(solver);
                        let last_index = garment.seams.len();
                        if last_index != closure_range.end {
                            return Err(
                                "The delayed fastening no longer follows the other buttons".into(),
                            );
                        }
                        let mut lower = last
                            .take()
                            .ok_or("The delayed button was already attached")?;
                        lower.stiffness = stiffness * 0.25;
                        Arc::make_mut(garment).seams.push(lower);
                        closure_range.end += 1;
                        solver = crate::contact_world::new(garment.clone(), Some(body), state)
                            .map_err(|error| {
                                format!("Cannot close the seated last button: {error}")
                            })?;
                        appended = Some(frame);
                        if std::env::var_os("LEKALO_STAGE_LAST_VERBOSE").is_some() {
                            eprintln!(
                                "last button active for next step {}; pre-close depth {:.2}mm, overlap {}/7",
                                *completed_steps + 1,
                                order.1 * 1000.,
                                order.2
                            );
                        }
                    } else if frame >= SEAT_FRAMES {
                        return Err(format!(
                            "The lower button did not seat after {} steps (gap {:.2}mm, signed depth {:.2}mm, overlap {}/7)",
                            *completed_steps - first_step,
                            order.0 * 1000.,
                            order.1 * 1000.,
                            order.2
                        ));
                    }
                }
                if let Some(age) = after {
                    if age % 6 == 0 && std::env::var_os("LEKALO_STAGE_LAST_VERBOSE").is_some() {
                        let after_order = placket_order(
                            garment,
                            state,
                            &garment.seams[closure_range.end - 1],
                            &ranges,
                        )?;
                        eprintln!(
                            "last button at step {}, age {}: gap {:.2}mm, depth {:.2}mm, overlap {}/7",
                            *completed_steps,
                            age,
                            after_order.0 * 1000.,
                            after_order.1 * 1000.,
                            after_order.2
                        );
                    }
                }
                if *completed_steps % frame_every == 0
                    || after == Some(RAMP_FRAMES + RELEASE_FRAMES)
                {
                    emit(
                        write,
                        Event::Frame {
                            step: *completed_steps,
                            phase: "fastening",
                            operation: None,
                            positions: wire_positions(&state.x, wire_count),
                            active_vertices: None,
                            gaps: gaps(garment, state, closure_range.clone()),
                        },
                    )?;
                }
            }
        }
        Ok(closure_range)
    }
}

fn triangle_depth([a, b, c]: [DVec3; 3], x: f64, y: f64) -> Option<f64> {
    if x < a.x.min(b.x).min(c.x)
        || x > a.x.max(b.x).max(c.x)
        || y < a.y.min(b.y).min(c.y)
        || y > a.y.max(b.y).max(c.y)
    {
        return None;
    }
    let u = b - a;
    let v = c - a;
    let determinant = u.x * v.y - u.y * v.x;
    if determinant.abs() < 1e-10 {
        return None;
    }
    let dx = x - a.x;
    let dy = y - a.y;
    let wb = (dx * v.y - dy * v.x) / determinant;
    let wc = (u.x * dy - u.y * dx) / determinant;
    let wa = 1. - wb - wc;
    (wa.min(wb).min(wc) >= 0.).then_some(a.z * wa + b.z * wb + c.z * wc)
}

fn front_depth(body: &SurfaceMesh, x: f64, y: f64) -> f64 {
    body.triangles
        .iter()
        .filter_map(|face| triangle_depth(face.map(|i| body.vertices[i]), x, y))
        .fold(f64::NEG_INFINITY, f64::max)
}
