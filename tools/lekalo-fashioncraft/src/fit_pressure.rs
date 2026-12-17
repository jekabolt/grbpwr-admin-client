use fashioncraft::{
    model::State,
    ogc::{OgcSettings, OgcWorld},
    vbd::VbdSolver,
};
use glam::DVec3;

/// Normal avatar reaction from the actual OGC force law, divided by the fitted
/// cloth's one-third triangle areas at each vertex. Cloth self-contact is excluded.
pub(crate) fn pressure_pa(
    solver: &VbdSolver,
    state: &State,
    settings: &OgcSettings,
) -> Option<Vec<f64>> {
    let count = solver.world.moving;
    if solver.world.fixed.is_empty() || count != state.x.len() {
        return None;
    }
    let positions = solver.world.positions(&state.x);
    let load = avatar_load(&solver.world, &positions, settings)?;
    let mut area = vec![0.0; count];
    for triangle in &solver.garment.mesh.triangles {
        let [a, b, c] = triangle.vertices.map(|i| state.x[i]);
        let vertex_area = (b - a).cross(c - a).length() / 6.0;
        for vertex in triangle.vertices {
            area[vertex] += vertex_area;
        }
    }
    let pressure: Vec<_> = load
        .into_iter()
        .zip(area)
        .map(|(force, area)| if force == 0.0 { 0.0 } else { force / area })
        .collect();
    pressure.iter().all(|value| value.is_finite()).then_some(pressure)
}

fn avatar_load(world: &OgcWorld, positions: &[DVec3], settings: &OgcSettings) -> Option<Vec<f64>> {
    // Match FashionCraft's final diagnostics. A sample must not update the live solver's cache.
    let mut verifier = world.clone();
    let contacts = verifier
        .detect(positions, 2.0 * world.max_radius(settings.radius), settings)
        .ok()?;
    let count = world.moving;
    let mut load = vec![0.0; count];
    for (index, contact) in contacts.contacts.iter().enumerate() {
        let vertices = &contact.vertices[..contact.count];
        if vertices.iter().all(|&id| id < count) || vertices.iter().all(|&id| id >= count) {
            continue;
        }
        let radius = contacts.radius(index, settings.radius);
        if contact.value(positions, radius, settings.stiffness) <= 0.0 {
            continue;
        }
        let mut forces = [DVec3::ZERO; 4];
        let mut reaction = DVec3::ZERO;
        for (&vertex, force) in vertices.iter().zip(&mut forces) {
            if vertex >= count {
                continue;
            }
            *force = -contact.block(positions, vertex, radius, settings.stiffness).1;
            if !force.is_finite() {
                return None;
            }
            reaction += *force;
        }
        let normal = reaction.normalize_or_zero();
        for (&vertex, force) in vertices.iter().zip(forces) {
            if vertex < count {
                load[vertex] += force.dot(normal).max(0.0);
            }
        }
    }
    Some(load)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn avatar_contact_scales_with_the_native_barrier_and_ignores_cloth_self_contact() {
        let mut positions = vec![
            DVec3::new(0.25, 0.002, 0.25),
            DVec3::new(0.5, 0.002, 0.25),
            DVec3::new(0.25, 0.002, 0.5),
            DVec3::ZERO,
            DVec3::X,
            DVec3::Z,
        ];
        let triangles = vec![[0, 1, 2], [3, 5, 4]];
        let settings = OgcSettings::default();
        let world = OgcWorld::new(&positions, triangles.clone(), 3, []).unwrap();
        let load = avatar_load(&world, &positions, &settings).unwrap();
        for force in load {
            let expected = settings.stiffness * (settings.radius - 0.002);
            assert!((force - expected).abs() < 1e-8, "{force} vs {expected}");
        }
        let self_contact = OgcWorld::new(&positions, triangles, 6, []).unwrap();
        assert_eq!(avatar_load(&self_contact, &positions, &settings).unwrap(), vec![0.0; 6]);
        for point in &mut positions[..3] {
            point.y = 0.01;
        }
        assert_eq!(avatar_load(&world, &positions, &settings).unwrap(), vec![0.0; 3]);
    }
}
