use crate::{
    Fitted, contact_world,
    input::{CONTACT_SEWING_PREFIX, Seam, SeamChainMetrics, compile_seam},
};
use fashioncraft::garment::seam::{CompiledSeam, DEFAULT_SEAM_STIFFNESS};
use serde::Deserialize;
use std::{
    collections::{BTreeMap, BTreeSet},
    sync::Arc,
};

#[derive(Deserialize)]
pub(crate) struct Rail {
    group: String,
    id: String,
    operation: u32,
    pairs: Vec<[usize; 2]>,
    #[serde(skip)]
    contact: bool,
}

#[derive(Deserialize)]
pub(crate) struct RailUpdate {
    id: String,
    runs: Vec<Run>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Run {
    from: usize,
    to: usize,
    chain_metrics: Option<SeamChainMetrics>,
}

impl Rail {
    pub(crate) fn retain_contact(&mut self, same_chart: &BTreeSet<u32>, lap: &BTreeSet<u32>) {
        self.contact = same_chart.contains(&self.operation) || lap.contains(&self.operation);
    }

    fn owns(&self, id: &str) -> bool {
        let id = id.strip_prefix(CONTACT_SEWING_PREFIX).unwrap_or(id);
        id == self.id
            || id
                .strip_prefix(&self.id)
                .and_then(|tail| tail.strip_prefix(":zip:"))
                .is_some_and(|run| run.parse::<usize>().is_ok())
    }

    fn seam_id(&self, run: usize) -> String {
        let prefix = if self.contact {
            CONTACT_SEWING_PREFIX
        } else {
            ""
        };
        if run == 0 {
            format!("{prefix}{}", self.id)
        } else {
            format!("{prefix}{}:zip:{run}", self.id)
        }
    }
}

pub(crate) fn validate(rails: &[Rail], seams: &[Seam], vertices: usize) -> Result<(), String> {
    let mut ids = BTreeSet::new();
    for rail in rails {
        if rail.group.is_empty()
            || rail.id.is_empty()
            || rail.id.starts_with(CONTACT_SEWING_PREFIX)
            || !ids.insert(&rail.id)
            || rail.pairs.len() < 2
            || rail
                .pairs
                .iter()
                .any(|&[a, b]| a == b || a >= vertices || b >= vertices)
        {
            return Err("Invalid zipper path on the simulation mesh".into());
        }
        for seam in seams.iter().filter(|seam| rail.owns(&seam.id)) {
            if seam.operation != rail.operation
                || seam.pairs.is_empty()
                || !rail
                    .pairs
                    .windows(seam.pairs.len())
                    .any(|rows| rows == seam.pairs)
            {
                return Err("A zipper path must follow its original sewn stations".into());
            }
        }
        if rails
            .iter()
            .any(|other| other.id != rail.id && rail.owns(&other.id))
        {
            return Err("Overlapping zipper path identifiers".into());
        }
    }
    Ok(())
}

pub(super) fn update(
    fit: &mut Fitted,
    group: &str,
    updates: Vec<RailUpdate>,
) -> Result<(), String> {
    let tracks: Vec<_> = fit
        .zipper_rails
        .iter()
        .filter(|rail| rail.group == group)
        .collect();
    if tracks.is_empty() || updates.len() != tracks.len() {
        return Err("The fitted zipper path is unavailable".into());
    }
    let mut replacements = BTreeMap::new();
    for change in updates {
        let track = tracks
            .iter()
            .find(|rail| rail.id == change.id)
            .ok_or("Unknown fitted zipper path")?;
        if replacements.contains_key(&track.id) || change.runs.len() > 3 {
            return Err("Invalid zipper stitch ranges".into());
        }
        let prior: Vec<_> = fit
            .garment
            .seams
            .iter()
            .enumerate()
            .filter(|(index, seam)| !fit.closures.contains(index) && track.owns(&seam.id))
            .map(|(_, seam)| seam)
            .collect();
        let stiffness = prior
            .first()
            .map_or(DEFAULT_SEAM_STIFFNESS, |seam| seam.stiffness);
        let mut last = 0;
        let mut runs = Vec::new();
        for (index, run) in change.runs.into_iter().enumerate() {
            if run.from < last || run.from.saturating_add(2) > run.to || run.to > track.pairs.len()
            {
                return Err("Invalid zipper stitch range".into());
            }
            last = run.to;
            let mut seam = compile_seam(
                Seam {
                    id: track.seam_id(index),
                    operation: track.operation,
                    pairs: track.pairs[run.from..run.to].to_vec(),
                    chain_metrics: run.chain_metrics,
                },
                &fit.garment.mesh.uv,
            )?;
            seam.stiffness = stiffness;
            runs.push(seam);
        }
        // Release springs while keeping seam contact exclusions through the coincident pose.
        let mut covered: BTreeSet<_> = runs
            .iter()
            .flat_map(CompiledSeam::contact_exclusions)
            .collect();
        let torn: Vec<_> = prior
            .iter()
            .flat_map(|seam| {
                seam.samples
                    .iter()
                    .map(|sample| &sample.point)
                    .chain(&seam.torn)
            })
            .filter_map(|point| {
                let &[(a, _), (b, _)] = point.terms.as_slice() else {
                    return None;
                };
                covered.insert([a, b]).then(|| point.clone())
            })
            .collect();
        if !torn.is_empty() {
            if runs.is_empty() {
                // A fully open rail has contact exclusions but no physical stitches or gap probes.
                runs.push(CompiledSeam {
                    id: track.seam_id(0),
                    samples: Vec::new(),
                    probes: Vec::new(),
                    guides: Vec::new(),
                    pairs: Vec::new(),
                    lengths: prior[0].lengths,
                    notches: Vec::new(),
                    torn,
                    stiffness,
                });
            } else {
                runs[0].torn = torn;
            }
        }
        replacements.insert(&track.id, runs);
    }

    let mut revised = (*fit.garment).clone();
    let mut before_closures = 0;
    let mut seams = Vec::with_capacity(revised.seams.len());
    for (index, seam) in revised.seams.into_iter().enumerate() {
        if let Some(track) = tracks.iter().find(|rail| rail.owns(&seam.id)) {
            if fit.closures.contains(&index) {
                return Err("A zipper path overlaps a different closure".into());
            }
            if let Some(runs) = replacements.remove(&track.id) {
                if index < fit.closures.start {
                    before_closures += runs.len();
                }
                seams.extend(runs);
            }
        } else {
            before_closures += usize::from(index < fit.closures.start);
            seams.push(seam);
        }
    }
    for runs in replacements.into_values() {
        seams.extend(runs);
    }
    revised.seams = seams;
    let revised = Arc::new(revised);
    let solver = contact_world::new(revised.clone(), Some(&fit.body), &fit.state)
        .map_err(|error| format!("The zipper could not move on this cloth: {error}"))?;
    fit.closures = before_closures..before_closures + fit.closures.len();
    fit.garment = revised;
    fit.solver = solver;
    Ok(())
}
