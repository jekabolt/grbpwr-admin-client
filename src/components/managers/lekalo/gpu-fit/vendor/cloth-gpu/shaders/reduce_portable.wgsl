// Copied unmodified from FashionCraft (MIT), revision c887aff, file src/gpu_vbd/reduce_portable.wgsl.
// Copyright (c) 2026 erythrofr and ClothCraft contributors
// Copyright (c) 2026 Ricardo Rivadeneira and FashionCraft contributors
// License text: ../LICENSE-FashionCraft. Everything below this header is the original file.
// Portable 32-lane reductions; every workgroup barrier is required.
fn reduce_system(e:f32,g:vec3f,h:mat3x3f,lane:u32) {
    energies[lane]=e;gradients[lane]=g;hessians[lane]=h;
    workgroupBarrier();
    for(var stride=16u;stride>0u;stride/=2u) {
        if lane<stride {energies[lane]+=energies[lane+stride];gradients[lane]+=gradients[lane+stride];hessians[lane]+=hessians[lane+stride];}
        workgroupBarrier();
    }
}
fn reduce_energy(e:f32,lane:u32) {
    energies[lane]=e;workgroupBarrier();
    for(var stride=16u;stride>0u;stride/=2u){
        if lane<stride {energies[lane]+=energies[lane+stride];}
        workgroupBarrier();
    }
}
