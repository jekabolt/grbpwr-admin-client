import type { WebGLProgramParametersWithUniforms } from 'three';
import { cottonWeaveRepeatMmV1 } from './measurement-surface-cotton-v1';

/** A turned edge in the cloth material. Shade the round outer edge,
 * the step under the fabric and the separate groove under each thread.
 * Does not move the surface, introduce an overlay or change its depth. */
export function compileClothHemV1(shader: WebGLProgramParametersWithUniforms, diameterM: number) {
  const varying = `
    varying vec3 vHem;
    varying vec3 vFinish;
    #ifdef FABRIC_HEM_JOIN
      varying vec3 vOriginalPath;
      varying vec3 vOriginalStyle;
    #endif
    #ifdef FABRIC_BINDING
      varying float vBiasTurns;
    #endif
  `;
  if (shader.defines?.FABRIC_HEM_JOIN)
    shader.vertexShader =
      'attribute vec3 originalHemPath; attribute vec3 originalHemStyle;\n' + shader.vertexShader;
  if (shader.defines?.FABRIC_BINDING) {
    shader.vertexShader = 'attribute float biasTurns;\n' + shader.vertexShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      'void main() {',
      `
      #if defined(USE_NORMALMAP) && defined(USE_AOMAP) && !defined(USE_COLOR)
        uniform mat3 aoMapTransform;
      #endif
      void main() {
      #if defined(USE_NORMALMAP) && defined(USE_AOMAP) && !defined(USE_COLOR)
        // The bias grain is 45 degrees from the bound edge. Switch only
        // the weave coordinates, keeping the print in the original chart.
        bool onTape = vBiasTurns > 0.5 && vHem.x <= vFinish.x &&
          vHem.y >= 0.0 && vHem.y <= vHem.z;
        vec2 biasUv = vec2(vHem.y - vHem.x, vHem.y + vHem.x) * ${Math.SQRT1_2 / cottonWeaveRepeatMmV1};
        vec2 weaveUv = onTape ? biasUv : vNormalMapUv;
        vec2 fiberUv = onTape ? (aoMapTransform * vec3(biasUv, 1.0)).xy : vAoMapUv;
        #define vNormalMapUv weaveUv
        #define vRoughnessMapUv weaveUv
        #define vAoMapUv fiberUv
      #endif
    `,
    );
  }
  shader.vertexShader =
    varying +
    'attribute vec3 hemPath; attribute vec3 hemStyle;\n' +
    shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      vHem = hemPath;
      vFinish = hemStyle;
      #ifdef FABRIC_HEM_JOIN
        vOriginalPath = originalHemPath;
        vOriginalStyle = originalHemStyle;
      #endif
      #ifdef FABRIC_BINDING
        vBiasTurns = biasTurns;
      #endif
    `,
    );
  shader.uniforms.hemThreadDiameter = { value: diameterM };
  shader.fragmentShader =
    varying +
    'uniform float hemThreadDiameter;\n' +
    shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `
      #include <emissivemap_fragment>
      #ifndef USE_COLOR
        // Everything stays in cut millimetres. Fade the stitch pattern before
        // it undersamples, retaining the soft impression of the sewn line.
        vec3 hemX = -dFdx(vViewPosition), hemY = -dFdy(vViewPosition);
        vec2 hemDx = dFdx(vHem.xy), hemDy = dFdy(vHem.xy);
        vec3 pathMm = vHem, finishMm = vFinish;
        #ifdef FABRIC_HEM_JOIN
          // Take derivatives on both continuous paths before switching.
          // Otherwise the change of station looks like a very wide pixel.
          vec2 oldDx = dFdx(vOriginalPath.xy), oldDy = dFdy(vOriginalPath.xy);
          bool joined = vOriginalStyle.x > 0.0;
          bool original = joined && (vHem.y < 0.0 || vHem.y > vHem.z);
          if (original) {
            pathMm = vOriginalPath;
            finishMm = vOriginalStyle;
            hemDx = oldDx;
            hemDy = oldDy;
          }
        #endif
        vec2 pixelMm = max(sqrt(hemDx * hemDx + hemDy * hemDy), vec2(0.001));
        float depthMm = finishMm.x;
        float d = pathMm.x;
        if (depthMm > 0.0 && d < depthMm + 8.0) {
          float coverage = smoothstep(-0.5, 0.5, min(pathMm.y, pathMm.z - pathMm.y) / pixelMm.y);
          #ifdef FABRIC_HEM_JOIN
            if (joined && !original) coverage = 1.0;
          #endif
          float filament = hemThreadDiameter * 1000.0;
          float roll = min(depthMm * 0.35, filament * 4.0);
          float rim = exp(-2.0 * d * d / (roll * roll + pixelMm.x * pixelMm.x));
          float turn = d - depthMm;
          float stepWidth = max(roll, pixelMm.x);
          float ledge = exp(-1.6 * turn * turn / (stepWidth * stepWidth));
          float lift = 0.68 * rim - 0.18 * ledge;
          float shadeHem = 0.085 * rim + 0.042 * ledge + 0.024 * (1.0 - smoothstep(-stepWidth, stepWidth, turn));
          #ifdef FABRIC_BINDING
            // Bias tape lies on top of the cut. Only the return of a
            // double-fold tape adds bulk to the inner edge.
            float turns = vBiasTurns;
            #ifdef FABRIC_HEM_JOIN
              if (original) turns = 0.0;
            #endif
            if (turns > 0.5) {
              float rollBack = turns > 1.5 ? 1.0 : 0.65;
              float tuck = turn / stepWidth;
              float contact = exp(-3.2 * (tuck - 0.28) * (tuck - 0.28));
              lift -= rollBack * 0.54 * ledge;
              shadeHem += rollBack * (0.32 * contact - 0.07 * ledge);
            }
          #endif
          if (finishMm.y > 0.5) {
            float pitch = finishMm.z;
            float offset = min(0.22 * depthMm, 0.5 * pitch);
            float row = turn + offset;
            if (finishMm.y > 1.5) {
              float space = min(0.48 * depthMm, pitch * 1.5);
              if (abs(row + space) < abs(row)) row += space;
            }
            float phase = cos(6.2831853 * pathMm.y / pitch);
            float visible = 1.0 - smoothstep(0.13, 0.55, pixelMm.y / pitch);
            float needle = mix(0.16, smoothstep(0.5, 1.0, phase), visible);
            float spanMm = max(filament * 1.15, pixelMm.x);
            float t = row / spanMm;
            float threadShade = exp(-2.4 * t * t);
            float valleyMm = sqrt(roll * roll + pixelMm.x * pixelMm.x);
            float dip = row / valleyMm;
            float groove = exp(-2.1 * dip * dip);
            float yarn = exp(-9.0 * t * t) * (1.0 - needle) * (1.0 - smoothstep(0.2, 0.75, pixelMm.x));
            shadeHem += 0.18 * groove + (0.13 + 0.29 * needle) * threadShade - 0.31 * yarn;
            lift += (0.71 * dip * groove - 1.5 * t * yarn) * roll / valleyMm;
          }
          diffuseColor.rgb *= 1.0 - coverage * shadeHem;
          vec3 across = hemX * hemDy.x - hemY * hemDx.x;
          vec3 axis = cross(cross(hemX, hemY), across);
          normal = normalize(normal - axis * (coverage * lift * roll / stepWidth) / max(length(axis), 1e-16));
        }
      #endif
    `,
    );
}
