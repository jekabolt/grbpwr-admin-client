use fashioncraft::{
    fabrics::PRESETS,
    garment::{CompiledGarment, template::FabricProperties},
};

pub(crate) fn resolve(id: &str) -> Result<FabricProperties, String> {
    PRESETS
        .iter()
        .find(|preset| preset.id == id)
        .map(|preset| preset.properties())
        .ok_or_else(|| format!("Unknown FashionCraft drape fabric {id:?}"))
}

pub(crate) fn apply(
    garment: &mut CompiledGarment,
    fabric: Option<&FabricProperties>,
    panel_fabrics: &[Option<FabricProperties>],
    interfacing_coverage: &[f64],
    quilting_padding_mm: &[f64],
) {
    for (index, ((material, &coverage), &padding)) in garment
        .materials
        .iter_mut()
        .zip(interfacing_coverage)
        .zip(quilting_padding_mm)
        .enumerate()
    {
        if let Some(fabric) = panel_fabrics.get(index).and_then(Option::as_ref).or(fabric) {
            *material = fabric.bind(material.grain_degrees);
        }
        // The studio's default fusible adds 45 g/m² and raises the laminate's bending estimate.
        material.density += coverage * 0.045;
        material.bend_warp *= 1. + 2. * coverage;
        material.bend_weft *= 1. + 2. * coverage;
        if padding > 0. {
            // Approximate polyester batting at 25 kg/m³. The stitched sandwich is stiffer
            // than the main fabric, with a conservative increase for thick padding.
            material.density += padding * 0.025;
            let stiffness = 1. + padding * 0.12;
            material.bend_warp *= stiffness;
            material.bend_weft *= stiffness;
        }
    }
    for (vertex, mass) in garment.mesh.masses.iter_mut().enumerate() {
        let material = &garment.materials[garment.vertex_material[vertex]];
        *mass = garment.mesh.rest_area[vertex] * material.density;
    }
}
