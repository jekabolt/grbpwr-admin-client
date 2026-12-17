import * as THREE from 'three';

/** Nominal diameter of garment thread when the source has no measured diameter, in metres. */
export const DEFAULT_GARMENT_THREAD_DIAMETER_M = 0.00025;

const vertexShader = `
#ifdef EDGE_LIGHTING
  attribute vec3 clothNormal;
  #include <common>
  #include <lights_pars_begin>
  #include <packing>
  #include <shadowmap_pars_fragment>
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];
  #endif

  // Matching thread follows the tilt and shade of its supporting cloth.
  // Evaluate this once per quad corner, independent of the screen width.
  vec3 supportingLight(vec3 n, vec4 world) {
    vec3 incoming = ambientLightColor;
    #if NUM_HEMI_LIGHTS > 0
      for (int i = 0; i < NUM_HEMI_LIGHTS; i++)
        incoming += getHemisphereLightIrradiance(hemisphereLights[i], n);
    #endif
    #if NUM_DIR_LIGHTS > 0
      #pragma unroll_loop_start
      for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
        {
          vec3 power = directionalLights[i].color * max(dot(directionalLights[i].direction, n), 0.);
          #if defined(USE_SHADOWMAP) && UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS
            if (any(greaterThan(power, vec3(0.)))) {
              DirectionalLightShadow s = directionalLightShadows[i];
              power *= getShadow(directionalShadowMap[i], s.shadowMapSize, s.shadowBias,
                s.shadowRadius, directionalShadowMatrix[i] * world);
            }
          #endif
          incoming += power;
        }
      }
      #pragma unroll_loop_end
    #endif
    return incoming * RECIPROCAL_PI;
  }
#endif
  uniform vec4 viewport;
  uniform float diameterM;
  attribute vec3 segmentStart;
  attribute vec3 segmentEnd;
  attribute vec3 colorStart;
  attribute vec3 colorEnd;
  varying vec4 projectedEnds;
  varying vec2 halfWidths;
  varying vec3 startColor;
  varying vec3 endColor;
  varying vec3 crown;
  varying vec3 flank;

  void main() {
    vec4 from = projectionMatrix * modelViewMatrix * vec4(segmentStart, 1.);
    vec4 to = projectionMatrix * modelViewMatrix * vec4(segmentEnd, 1.);
    float fromNear = from.z + from.w;
    float toNear = to.z + to.w;
    if (max(fromNear, toNear) <= 0.) {
      gl_Position = vec4(2., 2., 2., 1.);
      return;
    }
    startColor = colorStart;
    endColor = colorEnd;
    if (fromNear < 0.) {
      float t = fromNear / (fromNear - toNear);
      from = mix(from, to, t);
      startColor = mix(colorStart, colorEnd, t);
    } else if (toNear < 0.) {
      float t = fromNear / (fromNear - toNear);
      to = mix(from, to, t);
      endColor = mix(colorStart, colorEnd, t);
    }

    vec2 start = viewport.xy + (from.xy / from.w * .5 + .5) * viewport.zw;
    vec2 end = viewport.xy + (to.xy / to.w * .5 + .5) * viewport.zw;
    vec2 along = end - start;
    float lengthPx = length(along);
    if (lengthPx < .0001) {
      gl_Position = vec4(2., 2., 2., 1.);
      return;
    }
    along /= lengthPx;
    vec2 across = vec2(-along.y, along.x);
    projectedEnds = vec4(start, end);

    // World-to-screen scale at each end, in drawing-buffer pixels per metre.
    float halfWidthAtUnitDepth = diameterM * .25 * viewport.w * projectionMatrix[1][1];
    halfWidths = halfWidthAtUnitDepth / vec2(from.w, to.w);
    vec4 clip = position.x < 0. ? from : to;
    float halfWidth = position.x < 0. ? halfWidths.x : halfWidths.y;
    // Fit a rounded filament and the soft contact along its sides. Keep
    // the same depth and use the exact strip coverage at small scales.
    vec3 tangent = normalize(mat3(modelViewMatrix) * (segmentEnd - segmentStart));
    vec3 eye = -(modelViewMatrix * vec4(segmentStart, 1.)).xyz;
    vec3 axis = cross(eye, tangent);
    flank = axis / max(length(axis), 1.e-8);
    crown = cross(tangent, flank);
    float room = 1. + 2.5 * halfWidth;
    vec2 offsetPx = position.x * room * along + position.y * room * across;
    clip.xy += 2. * offsetPx / viewport.zw * clip.w;
    #ifdef EDGE_LIGHTING
      if (dot(clothNormal, clothNormal) > 1.e-6) {
        vec3 n = normalize(normalMatrix * clothNormal);
        vec4 centre = modelMatrix * vec4((segmentStart + segmentEnd) * 0.5, 1.);
        vec3 base = supportingLight(n, centre);
        startColor *= base;
        endColor *= base;
      }
    #endif
    gl_Position = clip;
  }
`;

const fragmentShader = `
  varying vec3 crown;
  varying vec3 flank;
  #include <common>
  #include <lights_pars_begin>

  // The axis and the scene lights are both in view space. The surface
  // turns from the crown to either flank across the width of the thread.
  vec3 litYarn(vec3 dye, float x) {
    vec3 n = crown * sqrt(max(1. - x * x, 0.)) + flank * x;
    vec3 light = ambientLightColor;
    #if NUM_HEMI_LIGHTS > 0
      for (int i = 0; i < NUM_HEMI_LIGHTS; i++)
        light += getHemisphereLightIrradiance(hemisphereLights[i], n);
    #endif
    vec3 glint = vec3(0.);
    #if NUM_DIR_LIGHTS > 0
      for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
        vec3 l = directionalLights[i].direction;
        vec3 power = directionalLights[i].color * max(dot(l, n), 0.);
        light += power;
        vec3 halfway = l + crown;
        float reflected = max(dot(n, halfway) / max(length(halfway), 1.e-6), 0.);
        glint += power * pow(reflected, 12.);
      }
    #endif
    return dye * mix(vec3(1.), light * RECIPROCAL_PI, 0.65) + 0.009 * glint;
  }

  varying vec4 projectedEnds;
  varying vec2 halfWidths;
  varying vec3 startColor;
  varying vec3 endColor;

  // Area fraction of a unit-square pixel to one side of a projected line.
  float pixelCdf(float distance, vec2 direction) {
    vec2 magnitudes = abs(direction);
    float major = max(magnitudes.x, magnitudes.y);
    float minor = min(magnitudes.x, magnitudes.y);
    if (minor < .001) return clamp(.5 + distance / major, 0., 1.);
    float support = .5 * (major + minor);
    float upper = support - abs(distance);
    if (upper <= 0.) return distance < 0. ? 0. : 1.;
    float tail = upper < minor
      ? upper * upper / (2. * major * minor)
      : (upper - .5 * minor) / major;
    return distance < 0. ? tail : 1. - tail;
  }

  float bandCoverage(float distance, float halfWidth, vec2 direction) {
    return pixelCdf(halfWidth - distance, direction) -
      pixelCdf(-halfWidth - distance, direction);
  }

  void main() {
    vec2 line = projectedEnds.zw - projectedEnds.xy;
    float lengthPx = length(line);
    vec2 along = line / lengthPx;
    vec2 across = vec2(-along.y, along.x);
    vec2 local = gl_FragCoord.xy - projectedEnds.xy;
    float distanceAlong = dot(local, along);
    float t = clamp(distanceAlong / lengthPx, 0., 1.);
    float halfWidth = mix(halfWidths.x, halfWidths.y, t);
    // Exact cross-section coverage for a straight strip with locally constant width.
    // The product approximates pixel coverage at the two stitched segment corners.
    float coverage = bandCoverage(dot(local, across), halfWidth, across)
      * bandCoverage(distanceAlong - .5 * lengthPx, .5 * lengthPx, along);
    vec3 dye = mix(startColor, endColor, t);
    float resolved = smoothstep(0.5, 1.75, halfWidth);
    if (resolved > 0.) {
      float u = dot(local, across) / halfWidth;
      float v = min(distanceAlong, lengthPx - distanceAlong) / halfWidth;
      float radius = length(vec2(u, min(v, 0.)));
      float cap = 1. - smoothstep(-0.5, 0.5, (radius - 1.) * halfWidth);
      float tip = 1. - smoothstep(0., 1.6, v);
      float press = exp(-1.05 * radius * radius);
      float shadow = (0.22 + 0.35 * tip) * press;
      float alpha = cap + shadow * (1. - cap);
      vec3 yarn = litYarn(dye, clamp(u, -1., 1.)) * (1. - 0.33 * tip);
      coverage = mix(coverage, alpha, resolved);
      dye = mix(dye, yarn * cap / max(alpha, 0.0001), resolved);
    }
    if (coverage <= 0.) discard;
    gl_FragColor = vec4(dye, coverage);
    #include <colorspace_fragment>
  }
`;

type ClothStitchLines = THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;

function writeStitchColors(lines: ClothStitchLines, colors?: Uint32Array) {
  if (lines.geometry.userData.colors === (colors ?? null)) return;
  const starts = lines.geometry.getAttribute('colorStart');
  const ends = lines.geometry.getAttribute('colorEnd');
  const color = new THREE.Color();
  for (let segment = 0; segment < starts.count; segment++) {
    color.setHex(colors?.[segment * 2] ?? 0x5d5145);
    starts.setXYZ(segment, color.r, color.g, color.b);
    color.setHex(colors?.[segment * 2 + 1] ?? 0x5d5145);
    ends.setXYZ(segment, color.r, color.g, color.b);
  }
  starts.needsUpdate = true;
  ends.needsUpdate = true;
  lines.geometry.userData.colors = colors ?? null;
}

export function createClothStitchLinesV1(
  segmentsM: Float32Array,
  colors?: Uint32Array,
  normals?: Float32Array,
): ClothStitchLines {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3),
  );
  geometry.instanceCount = segmentsM.length / 6;
  const endpoints = new THREE.InstancedInterleavedBuffer(segmentsM.slice(), 6).setUsage(
    THREE.DynamicDrawUsage,
  );
  geometry.setAttribute('segmentStart', new THREE.InterleavedBufferAttribute(endpoints, 3, 0));
  geometry.setAttribute('segmentEnd', new THREE.InterleavedBufferAttribute(endpoints, 3, 3));
  geometry.setAttribute(
    'colorStart',
    new THREE.InstancedBufferAttribute(new Float32Array(geometry.instanceCount * 3), 3),
  );
  geometry.setAttribute(
    'colorEnd',
    new THREE.InstancedBufferAttribute(new Float32Array(geometry.instanceCount * 3), 3),
  );

  const lit = normals?.length === geometry.instanceCount * 3;
  if (lit && normals)
    geometry.setAttribute(
      'clothNormal',
      new THREE.InstancedBufferAttribute(normals.slice(), 3).setUsage(THREE.DynamicDrawUsage),
    );
  const viewport = new THREE.Vector4();
  const material = new THREE.ShaderMaterial({
    defines: lit ? { EDGE_LIGHTING: 1 } : {},
    lights: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
      viewport: { value: viewport },
      diameterM: { value: DEFAULT_GARMENT_THREAD_DIAMETER_M },
    },
    vertexShader,
    fragmentShader,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
  });
  const lines = new THREE.Mesh(geometry, material);
  // Positions quad attributes are offsets, so they cannot describe the object bounds.
  lines.frustumCulled = false;
  lines.renderOrder = 1;
  lines.onBeforeRender = (renderer) => {
    renderer.getCurrentViewport(viewport);
    material.uniformsNeedUpdate = true;
  };
  writeStitchColors(lines, colors);
  return lines;
}

export function updateClothStitchLinesV1(
  lines: ClothStitchLines,
  segmentsM: Float32Array,
  colors?: Uint32Array,
  normals?: Float32Array,
) {
  if (lines.geometry.instanceCount * 6 !== segmentsM.length) return false;
  const support = lines.geometry.getAttribute('clothNormal');
  if (support) {
    if (!normals || support.array.length !== normals.length) return false;
    support.array.set(normals);
    support.needsUpdate = true;
  } else if (normals) return false;
  const endpoint = lines.geometry.getAttribute('segmentStart') as THREE.InterleavedBufferAttribute;
  endpoint.data.array.set(segmentsM);
  endpoint.data.needsUpdate = true;
  writeStitchColors(lines, colors);
  return true;
}
