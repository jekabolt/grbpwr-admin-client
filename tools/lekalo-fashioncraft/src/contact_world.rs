//! Keep physical seam springs while allowing selected sewn plies to collide.
use crate::input::{CONTACT_BUTTON_PREFIX, CONTACT_LAYER_TACK_PREFIX};
use fashioncraft::{
    avatar::SurfaceMesh, garment::CompiledGarment, model::State, ogc::OgcWorld, vbd::VbdSolver,
};
use std::sync::Arc;

pub(crate) fn new(
    garment: Arc<CompiledGarment>,
    body: Option<&SurfaceMesh>,
    state: &State,
) -> Result<VbdSolver, String> {
    let retains_contact = |id: &str| {
        id.starts_with(CONTACT_LAYER_TACK_PREFIX) || id.starts_with(CONTACT_BUTTON_PREFIX)
    };
    if garment.seams.iter().all(|seam| !retains_contact(&seam.id)) {
        return VbdSolver::new(garment, body, state);
    }

    // The official constructor validates the cloth and creates all stitch and material caches.
    // Install the stricter world including the real mannequin before taking any solver step.
    let mut solver = VbdSolver::new(garment.clone(), None, state)?;
    let moving = garment.mesh.uv.len();
    let mut positions = state.x.clone();
    let mut triangles: Vec<_> = garment
        .mesh
        .triangles
        .iter()
        .map(|face| face.vertices)
        .collect();
    if let Some(body) = body {
        body.validate()?;
        positions.extend_from_slice(&body.vertices);
        triangles.extend(body.triangles.iter().map(|face| face.map(|i| i + moving)));
    }
    // This official method contains exact opposite-weight pairs from sewn and torn samples.
    let excluded = garment
        .seams
        .iter()
        .filter(|seam| !retains_contact(&seam.id))
        .flat_map(|seam| seam.contact_exclusions());
    let mut world = OgcWorld::new(&positions, triangles, moving, excluded)?;
    world.set_inert(garment.inert.clone())?;
    world.validate_start(&positions)?;
    world.directional_bounds = true;
    solver.world = world;
    Ok(solver)
}
