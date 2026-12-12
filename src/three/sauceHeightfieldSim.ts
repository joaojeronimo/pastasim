import * as THREE from 'three';

/**
 * GPU 2D Heightfield Sauce Simulation — adapted directly from jeantimex/threejs-water
 * (Water.ts, WaveSimulation.frag, WaterRipple.frag, WaterNormal.frag, CompoundSphereDisplacement.frag)
 * and extended with culinary sauce physics:
 *   - Kinematic viscosity (viscous velocity diffusion ν∇²v + viscous damping + wave speed reduction)
 *   - Shear-thinning (non-Newtonian viscosity drop during high pan acceleration / toss shear)
 *   - Emulsion cohesion & starchiness (surface tension smoothing, Beer-Lambert opacity, glossy oil sheen)
 *   - Circular pan / plate boundary (Neumann reflecting wall) & pan-tilt slosh forcing
 *   - Multi-sphere pasta wake displacement (up to 64 pasta colliders per frame)
 */

const FULLSCREEN_VERT = /* glsl */ `
varying vec2 coord;
void main() {
  coord = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xyz, 1.0);
}
`;

/**
 * Adapted from threejs-water WaveSimulation.frag with:
 *   - uWaveSpeed: c² wave speed (slower for thick sauces)
 *   - uDamping: exponential velocity damping (stronger for high viscosity)
 *   - uViscDiffuse: Navier-Stokes kinematic viscosity velocity diffusion ν∇²v
 *   - uTiltForce: lateral slosh forcing from pan acceleration & pitch
 *   - uCircular: circular reflecting boundary for round pans & puddles
 */
const WAVE_SIM_FRAG = /* glsl */ `
precision highp float;

uniform sampler2D tInput;
uniform vec2 delta;
uniform float uWaveSpeed;
uniform float uDamping;
uniform float uViscDiffuse;
uniform float uSurfaceTension;
uniform float uGravityRestore;
uniform float uLevelRelax;
uniform vec2 uTiltForce;
uniform float uCircular;

varying vec2 coord;

vec2 clampDomain(vec2 uv) {
  if (uCircular > 0.5) {
    vec2 p = uv * 2.0 - 1.0;
    float r = length(p);
    if (r > 0.985) {
      p *= 0.985 / r;
      return p * 0.5 + 0.5;
    }
  }
  return clamp(uv, vec2(0.004), vec2(0.996));
}

void main() {
  vec2 p = coord * 2.0 - 1.0;
  float rad = length(p);
  if (uCircular > 0.5 && rad > 0.995) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 0.0);
    return;
  }

  vec4 info = texture2D(tInput, coord);
  vec2 dx = vec2(delta.x, 0.0);
  vec2 dy = vec2(0.0, delta.y);

  vec4 nE = texture2D(tInput, clampDomain(coord + dx));
  vec4 nW = texture2D(tInput, clampDomain(coord - dx));
  vec4 nN = texture2D(tInput, clampDomain(coord + dy));
  vec4 nS = texture2D(tInput, clampDomain(coord - dy));

  // Discrete 4-neighbor Laplacian of height (threejs-water core wave equation)
  float avgH = (nE.r + nW.r + nN.r + nS.r) * 0.25;
  float laplacianH = (avgH - info.r) * 4.0;

  // Wave acceleration: c² * ∇²h (scaled by viscosity-dependent uWaveSpeed)
  info.g += uWaveSpeed * 0.5 * laplacianH;

  // Hydrostatic gravity leveling force: pulls tilted/piled sauce back to flat equilibrium
  // so high-viscosity sauces never freeze stuck to one side of the pan
  info.g -= info.r * uGravityRestore;

  // Pan tilt & acceleration slosh forcing (zero-mean across the circular domain)
  float tiltPush = dot(p, uTiltForce);
  info.g += tiltPush * (1.0 - smoothstep(0.82, 0.98, rad));

  // Kinematic viscosity diffusion: ν∇²v blends velocity with neighbors so thick sauces
  // form broad syrupy folds instead of sharp watery chop
  float avgV = (nE.g + nW.g + nN.g + nS.g) * 0.25;
  info.g = mix(info.g, avgV, uViscDiffuse);

  // Viscous exponential damping + gentle rim absorption to keep circular reflections stable
  float rimDamp = mix(1.0, 0.90, smoothstep(0.82, 0.99, rad) * uCircular);
  info.g *= uDamping * rimDamp;

  // Euler height integration + subtle surface-tension height smoothing for cohesive emulsions
  info.r += info.g;
  info.r = mix(info.r, avgH, uSurfaceTension);

  // Hydrostatic relaxation toward rest level so sauce always levels out across the whole pan
  info.r *= uLevelRelax;
  info.r = clamp(info.r, -0.15, 0.22);
  info.g = clamp(info.g, -0.14, 0.14);

  gl_FragColor = info;
}
`;

/**
 * Adapted from threejs-water WaterRipple.frag (Hann-window cosine drop profile).
 */
const RIPPLE_FRAG = /* glsl */ `
precision highp float;
const float PI = 3.141592653589793;

uniform sampler2D tInput;
uniform vec2 center; // NDC [-1, 1]
uniform float radius; // NDC radius
uniform float strength;

varying vec2 coord;

void main() {
  vec4 info = texture2D(tInput, coord);
  vec2 p = coord * 2.0 - 1.0;
  float drop = max(0.0, 1.0 - length(p - center) / max(0.005, radius));
  drop = 0.5 - cos(drop * PI) * 0.5;
  info.r += drop * strength;
  gl_FragColor = info;
}
`;

/**
 * Adapted from threejs-water WaterNormal.frag (central-difference surface normals stored in BA).
 */
const NORMAL_FRAG = /* glsl */ `
precision highp float;

uniform sampler2D tInput;
uniform vec2 delta;
uniform float uDomainRadius;

varying vec2 coord;

void main() {
  vec4 info = texture2D(tInput, coord);
  float hL = texture2D(tInput, clamp(coord - vec2(delta.x, 0.0), 0.004, 0.996)).r;
  float hR = texture2D(tInput, clamp(coord + vec2(delta.x, 0.0), 0.004, 0.996)).r;
  float hB = texture2D(tInput, clamp(coord - vec2(0.0, delta.y), 0.004, 0.996)).r;
  float hT = texture2D(tInput, clamp(coord + vec2(0.0, delta.y), 0.004, 0.996)).r;

  float physStep = delta.x * 2.0 * uDomainRadius * 2.0;
  vec3 dx = vec3(physStep, hR - hL, 0.0);
  vec3 dz = vec3(0.0, hT - hB, physStep);
  info.ba = normalize(cross(dz, dx)).xz;
  gl_FragColor = info;
}
`;

/**
 * Adapted from threejs-water CompoundSphereDisplacement.frag:
 * Union of up to 48 pasta spheres moving through the sauce heightfield.
 */
const MAX_DISPLACERS = 48;
const COMPOUND_SPHERE_FRAG = /* glsl */ `
precision highp float;

uniform sampler2D tInput;
uniform vec3 oldCenters[${MAX_DISPLACERS}];
uniform vec3 newCenters[${MAX_DISPLACERS}];
uniform float radii[${MAX_DISPLACERS}];
uniform int sphereCount;
uniform float displacementScale;
uniform float uDomainRadius;

varying vec2 coord;

void main() {
  vec4 info = texture2D(tInput, coord);
  vec3 point = vec3(
    (coord.x * 2.0 - 1.0) * uDomainRadius,
    0.0,
    (coord.y * 2.0 - 1.0) * uDomainRadius
  );
  float oldVolume = 0.0;
  float newVolume = 0.0;
  for (int i = 0; i < ${MAX_DISPLACERS}; i++) {
    if (i >= sphereCount) break;
    float radius = max(0.05, radii[i]);
    vec3 oldDelta = point - oldCenters[i];
    vec3 newDelta = point - newCenters[i];
    float oldDy = exp(-pow(length(oldDelta) / radius * 1.45, 4.0));
    float newDy = exp(-pow(length(newDelta) / radius * 1.45, 4.0));
    float oldMin = min(0.0, oldCenters[i].y - oldDy * radius);
    float oldMax = min(max(0.0, oldCenters[i].y + oldDy * radius), oldMin + 2.0 * oldDy * radius);
    float newMin = min(0.0, newCenters[i].y - newDy * radius);
    float newMax = min(max(0.0, newCenters[i].y + newDy * radius), newMin + 2.0 * newDy * radius);
    oldVolume = max(oldVolume, oldMax - oldMin);
    newVolume = max(newVolume, newMax - newMin);
  }
  float dv = clamp((oldVolume - newVolume) * 0.32 * displacementScale, -0.06, 0.06);
  info.r += dv;
  info.g += dv * 0.35;
  gl_FragColor = info;
}
`;

export interface SaucePhysicsParams {
  viscosityNorm: number; // 0 (watery broth/oil) .. 1 (thick ragù/béchamel)
  shearThinning: number; // 0 .. 1
  emulsionCohesion: number; // 0 .. 1
  starchPct: number; // 0 .. 100
  shearRate?: number; // 0 .. 1 instantaneous agitation/toss shear
  tiltForceX?: number; // lateral slosh acceleration X
  tiltForceZ?: number; // lateral slosh acceleration Z
}

export class SauceHeightfieldSim {
  textureA: THREE.WebGLRenderTarget;
  textureB: THREE.WebGLRenderTarget;

  private renderer: THREE.WebGLRenderer;
  private size: number;
  private domainRadius: number;
  private scene: THREE.Scene;
  private camera: THREE.OrthographicCamera;
  private quad: THREE.Mesh;

  private dropMat: THREE.ShaderMaterial;
  private stepMat: THREE.ShaderMaterial;
  private normalMat: THREE.ShaderMaterial;
  private spheresMat: THREE.ShaderMaterial;

  constructor(renderer: THREE.WebGLRenderer, opts: { size?: number; domainRadius: number; circular?: boolean }) {
    this.renderer = renderer;
    this.size = opts.size ?? 256;
    this.domainRadius = opts.domainRadius;

    const supportsFloat =
      renderer.capabilities.isWebGL2 &&
      Boolean(renderer.extensions.get('EXT_color_buffer_float')) &&
      Boolean(renderer.extensions.get('OES_texture_float_linear'));
    const texType = supportsFloat ? THREE.FloatType : THREE.HalfFloatType;
    const filter = supportsFloat || renderer.extensions.get('OES_texture_half_float_linear')
      ? THREE.LinearFilter
      : THREE.NearestFilter;

    const rtOpts: THREE.RenderTargetOptions = {
      type: texType,
      minFilter: filter,
      magFilter: filter,
      format: THREE.RGBAFormat,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      stencilBuffer: false,
      depthBuffer: false,
    };

    this.textureA = new THREE.WebGLRenderTarget(this.size, this.size, rtOpts);
    this.textureB = new THREE.WebGLRenderTarget(this.size, this.size, rtOpts);

    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.scene = new THREE.Scene();

    this.dropMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: RIPPLE_FRAG,
      uniforms: {
        tInput: { value: null },
        center: { value: new THREE.Vector2() },
        radius: { value: 0.1 },
        strength: { value: 0.05 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.stepMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: WAVE_SIM_FRAG,
      uniforms: {
        tInput: { value: null },
        delta: { value: new THREE.Vector2(1 / this.size, 1 / this.size) },
        uWaveSpeed: { value: 0.32 },
        uDamping: { value: 0.985 },
        uViscDiffuse: { value: 0.06 },
        uSurfaceTension: { value: 0.015 },
        uGravityRestore: { value: 0.012 },
        uLevelRelax: { value: 0.992 },
        uTiltForce: { value: new THREE.Vector2(0, 0) },
        uCircular: { value: opts.circular === false ? 0.0 : 1.0 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.normalMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: NORMAL_FRAG,
      uniforms: {
        tInput: { value: null },
        delta: { value: new THREE.Vector2(1 / this.size, 1 / this.size) },
        uDomainRadius: { value: this.domainRadius },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.spheresMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: COMPOUND_SPHERE_FRAG,
      uniforms: {
        tInput: { value: null },
        oldCenters: { value: Array.from({ length: MAX_DISPLACERS }, () => new THREE.Vector3()) },
        newCenters: { value: Array.from({ length: MAX_DISPLACERS }, () => new THREE.Vector3()) },
        radii: { value: new Array<number>(MAX_DISPLACERS).fill(0.2) },
        sphereCount: { value: 0 },
        displacementScale: { value: 1.0 },
        uDomainRadius: { value: this.domainRadius },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.dropMat);
    this.scene.add(this.quad);
    this.reset();
  }

  private runPass(mat: THREE.ShaderMaterial) {
    const prevRT = this.renderer.getRenderTarget();
    this.quad.material = mat;
    mat.uniforms.tInput.value = this.textureA.texture;
    this.renderer.setRenderTarget(this.textureB);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(prevRT);
    const tmp = this.textureA;
    this.textureA = this.textureB;
    this.textureB = tmp;
  }

  reset() {
    const prevRT = this.renderer.getRenderTarget();
    const prevCol = new THREE.Color();
    this.renderer.getClearColor(prevCol);
    const prevAlpha = this.renderer.getClearAlpha();

    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setRenderTarget(this.textureA);
    this.renderer.clear();
    this.renderer.setRenderTarget(this.textureB);
    this.renderer.clear();

    this.renderer.setRenderTarget(prevRT);
    this.renderer.setClearColor(prevCol, prevAlpha);
  }

  /**
   * Add a circular ripple in physical XZ coordinates relative to pool center.
   */
  addDrop(physX: number, physZ: number, physRadius: number, strength: number) {
    const ndcX = physX / this.domainRadius;
    const ndcZ = physZ / this.domainRadius;
    const ndcR = physRadius / this.domainRadius;
    this.dropMat.uniforms.center.value.set(ndcX, ndcZ);
    this.dropMat.uniforms.radius.value = Math.max(0.02, ndcR);
    this.dropMat.uniforms.strength.value = strength;
    this.runPass(this.dropMat);
  }

  /**
   * Displace sauce heightfield using moving pasta bodies (in pool-local coordinates,
   * with Y measured relative to the rest sauce surface height).
   */
  moveSpheres(
    oldCenters: readonly THREE.Vector3[],
    newCenters: readonly THREE.Vector3[],
    radii: readonly number[],
    displacementScale = 1.0
  ) {
    const count = Math.min(oldCenters.length, newCenters.length, radii.length, MAX_DISPLACERS);
    if (count === 0) return;
    const u = this.spheresMat.uniforms;
    u.sphereCount.value = count;
    u.displacementScale.value = displacementScale;
    for (let i = 0; i < count; i++) {
      u.oldCenters.value[i].copy(oldCenters[i]);
      u.newCenters.value[i].copy(newCenters[i]);
      u.radii.value[i] = radii[i];
    }
    this.runPass(this.spheresMat);
  }

  /**
   * Step the viscous 2D wave equation and recompute analytical surface normals.
   */
  step(params: SaucePhysicsParams, substeps = 1) {
    const shear = Math.max(0, Math.min(1, params.shearRate ?? 0));
    // Non-Newtonian shear-thinning: high agitation temporarily lowers apparent viscosity
    const effVisc = Math.max(
      0.04,
      Math.min(1.0, params.viscosityNorm * (1.0 - params.shearThinning * 0.52 * shear))
    );
    const starchNorm = Math.max(0, Math.min(1, params.starchPct / 100));
    const cohesion = Math.max(0, Math.min(1, params.emulsionCohesion));

    // Map viscosity & modifiers to wave-equation physics (tuned for real culinary sauces,
    // matched to pasta motion speed rather than fast shallow water):
    //   Thin oil/broth -> gentle fluid ripples (speed 0.22, damp 0.986, low diffusion)
    //   Thick ragù/carbonara -> slow syrupy swells (speed 0.08, damp 0.942, high viscous diffusion)
    const waveSpeed = 0.22 - effVisc * 0.14;
    const damping = 0.986 - effVisc * 0.044;
    const viscDiffuse = 0.025 + effVisc * 0.22 + starchNorm * 0.04;
    const surfaceTension = 0.008 + cohesion * 0.018 + effVisc * 0.014;
    const gravityRestore = 0.009 - effVisc * 0.003;
    const levelRelax = 0.992 - effVisc * 0.005;

    this.stepMat.uniforms.uWaveSpeed.value = waveSpeed;
    this.stepMat.uniforms.uDamping.value = damping;
    this.stepMat.uniforms.uViscDiffuse.value = viscDiffuse;
    this.stepMat.uniforms.uSurfaceTension.value = surfaceTension;
    this.stepMat.uniforms.uGravityRestore.value = gravityRestore;
    this.stepMat.uniforms.uLevelRelax.value = levelRelax;
    this.stepMat.uniforms.uTiltForce.value.set(
      (params.tiltForceX ?? 0) / Math.max(1, substeps),
      (params.tiltForceZ ?? 0) / Math.max(1, substeps)
    );

    for (let s = 0; s < substeps; s++) {
      this.runPass(this.stepMat);
    }
    this.runPass(this.normalMat);
  }

  get texture(): THREE.Texture {
    return this.textureA.texture;
  }

  dispose() {
    this.textureA.dispose();
    this.textureB.dispose();
    this.quad.geometry.dispose();
    this.dropMat.dispose();
    this.stepMat.dispose();
    this.normalMat.dispose();
    this.spheresMat.dispose();
  }
}

export interface SauceSurfaceShaderOptions {
  color: THREE.Color;
  highlightColor?: THREE.Color;
  viscosityNorm: number;
  emulsionCohesion: number;
  starchPct: number;
  heatNorm: number;
  domainRadius: number;
  baseLevel: number;
  heightScale?: number;
  /** Optional pan bowl profile: rFlat, rRim, lipHeight for exact zero-clip bowl conformance */
  panBowl?: { rFlat: number; rRim: number; lipHeight: number };
  /** If true, renders as a growing puddle on a flat plate with soft meniscus rim */
  isPuddle?: boolean;
}

/**
 * High-resolution circular mesh geometry for the GPU-displaced sauce surface.
 * Vertices lie on a unit disk (x, z in [-1, 1], r <= 1) with UVs in [0, 1].
 */
export function createCircularSauceGeometry(rings = 56, segments = 88): THREE.BufferGeometry {
  const vertCount = 1 + rings * segments;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  positions[0] = 0;
  positions[1] = 0;
  positions[2] = 0;
  uvs[0] = 0.5;
  uvs[1] = 0.5;

  let vi = 1;
  for (let ri = 1; ri <= rings; ri++) {
    // Slight density boost near the outer rim for crisp meniscus curvature
    const frac = ri / rings;
    const r = Math.pow(frac, 0.94);
    for (let si = 0; si < segments; si++) {
      const a = (si / segments) * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      positions[vi * 3] = x;
      positions[vi * 3 + 1] = 0;
      positions[vi * 3 + 2] = z;
      uvs[vi * 2] = x * 0.5 + 0.5;
      uvs[vi * 2 + 1] = z * 0.5 + 0.5;
      vi++;
    }
  }

  for (let si = 0; si < segments; si++) {
    const next = (si + 1) % segments;
    indices.push(0, 1 + next, 1 + si);
  }
  for (let ri = 1; ri < rings; ri++) {
    const r0 = 1 + (ri - 1) * segments;
    const r1 = 1 + ri * segments;
    for (let si = 0; si < segments; si++) {
      const next = (si + 1) % segments;
      indices.push(r0 + si, r0 + next, r1 + next);
      indices.push(r0 + si, r1 + next, r1 + si);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Optical liquid sauce surface ShaderMaterial adapted from threejs-water WaterAbove.vert/.frag:
 *   - Samples 256x256 GPU heightmap & analytical normal map
 *   - Conforms strictly inside the curved sauté pan bowl (zero bottom/rim clipping)
 *   - Beer-Lambert depth absorption + subsurface crest glow + Fresnel studio kitchen reflection
 *   - Soft-knee culinary oil sheen (lush glossy liquid, zero white firefly dots)
 */
export function createSauceSurfaceMaterial(opts: SauceSurfaceShaderOptions) {
  const baseCol = opts.color.clone();
  const deepCol = baseCol.clone().multiplyScalar(0.42);
  const lightCol = opts.highlightColor
    ? opts.highlightColor.clone()
    : baseCol.clone().lerp(new THREE.Color(0xfff0d6), 0.32);

  const uniforms = {
    tSauce: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uBaseColor: { value: baseCol },
    uDeepColor: { value: deepCol },
    uLightColor: { value: lightCol },
    uVisc: { value: opts.viscosityNorm },
    uCohesion: { value: opts.emulsionCohesion },
    uStarch: { value: opts.starchPct / 100 },
    uHeat: { value: opts.heatNorm },
    uDomainRadius: { value: opts.domainRadius },
    uBaseLevel: { value: opts.baseLevel },
    uHeightScale: { value: opts.heightScale ?? 1.0 },
    uRFlat: { value: opts.panBowl ? opts.panBowl.rFlat : 10.0 },
    uRRim: { value: opts.panBowl ? opts.panBowl.rRim : 10.0 },
    uLipHeight: { value: opts.panBowl ? opts.panBowl.lipHeight : 10.0 },
    uHasBowl: { value: opts.panBowl ? 1.0 : 0.0 },
    uIsPuddle: { value: opts.isPuddle ? 1.0 : 0.0 },
    uPuddleRadius: { value: opts.domainRadius },
  };

  const vertexShader = /* glsl */ `
    uniform sampler2D tSauce;
    uniform float uTime;
    uniform float uVisc;
    uniform float uHeat;
    uniform float uDomainRadius;
    uniform float uBaseLevel;
    uniform float uHeightScale;
    uniform float uRFlat;
    uniform float uRRim;
    uniform float uLipHeight;
    uniform float uHasBowl;
    uniform float uIsPuddle;
    uniform float uPuddleRadius;

    varying vec2 vUv;
    varying vec3 vWorldPos;
    varying vec3 vLocalPos;
    varying vec3 vAxisX;
    varying vec3 vAxisY;
    varying vec3 vAxisZ;
    varying float vDepth;
    varying float vRadial;
    varying float vWaveH;

    float panFloorY(float r) {
      if (r <= uRFlat) return 0.0;
      float t = clamp((r - uRFlat) / max(0.001, uRRim - uRFlat), 0.0, 1.12);
      return uLipHeight * pow(t, 1.72);
    }

    float panMaxRAtY(float y) {
      if (y <= 0.001) return uRFlat;
      float t = pow(clamp(y / max(0.001, uLipHeight), 0.0, 1.05), 1.0 / 1.72);
      return uRFlat + t * (uRRim - uRFlat);
    }

    void main() {
      vUv = uv;
      vec2 unitXZ = position.xz;
      float rUnit = length(unitXZ);
      vRadial = rUnit;

      vec4 info = texture2D(tSauce, uv);
      float waveH = info.r * uHeightScale;
      vWaveH = waveH;

      // Subtle slow simmering thermal micro-swell when hot
      float simmer = sin(unitXZ.x * 9.0 + uTime * 1.15) * cos(unitXZ.y * 8.5 - uTime * 0.95)
        * (0.002 + uHeat * 0.004) * (1.0 - uVisc * 0.6) * (1.0 - smoothstep(0.75, 1.0, rUnit));

      float rPhys = rUnit * (uIsPuddle > 0.5 ? uPuddleRadius : uDomainRadius);
      vec2 dirXZ = rUnit > 1e-4 ? unitXZ / rUnit : vec2(1.0, 0.0);

      float y = uBaseLevel + waveH + simmer;
      float depth = max(0.0, y);

      if (uHasBowl > 0.5) {
        // Conform strictly inside the flared sauté pan wall (zero clipping)
        float maxY = uLipHeight - 0.05;
        y = clamp(y, 0.025, maxY);
        float wallR = panMaxRAtY(y) - 0.032;
        rPhys = min(rPhys, wallR);
        float fl = panFloorY(rPhys);
        depth = max(0.0, y - fl);
        y = max(fl + 0.014, y);
      } else if (uIsPuddle > 0.5) {
        // Smooth rounded meniscus edge on ceramic plate puddle
        float meniscus = sqrt(max(0.0, 1.0 - smoothstep(0.72, 1.0, rUnit)));
        float dome = (0.018 + uVisc * 0.022) * meniscus;
        y = uBaseLevel + dome + waveH * meniscus;
        depth = max(0.0, dome + waveH * 0.6);
      }

      vec3 localPos = vec3(dirXZ.x * rPhys, y, dirXZ.y * rPhys);
      vLocalPos = localPos;
      vDepth = depth;
      vAxisX = normalize(mat3(modelMatrix) * vec3(1.0, 0.0, 0.0));
      vAxisY = normalize(mat3(modelMatrix) * vec3(0.0, 1.0, 0.0));
      vAxisZ = normalize(mat3(modelMatrix) * vec3(0.0, 0.0, 1.0));
      vec4 worldPos = modelMatrix * vec4(localPos, 1.0);
      vWorldPos = worldPos.xyz;
      gl_Position = projectionMatrix * viewMatrix * worldPos;
    }
  `;

  const fragmentShader = /* glsl */ `
    precision highp float;

    uniform sampler2D tSauce;
    uniform float uTime;
    uniform vec3 uBaseColor;
    uniform vec3 uDeepColor;
    uniform vec3 uLightColor;
    uniform float uVisc;
    uniform float uCohesion;
    uniform float uStarch;
    uniform float uHeat;
    uniform float uHeightScale;
    uniform float uIsPuddle;

    varying vec2 vUv;
    varying vec3 vWorldPos;
    varying vec3 vLocalPos;
    varying vec3 vAxisX;
    varying vec3 vAxisY;
    varying vec3 vAxisZ;
    varying float vDepth;
    varying float vRadial;
    varying float vWaveH;

    // Procedural warm studio kitchen environment reflection (adapted from threejs-water sky/env)
    vec3 kitchenEnv(vec3 dir) {
      float y = dir.y;
      vec3 floorCol = vec3(0.09, 0.07, 0.06);
      vec3 wallCol = vec3(0.26, 0.21, 0.17);
      vec3 ceilCol = vec3(0.76, 0.69, 0.60);
      vec3 env = mix(floorCol, wallCol, smoothstep(-0.25, 0.22, y));
      env = mix(env, ceilCol, smoothstep(0.22, 0.85, y));
      // Warm overhead kitchen softbox + side window bounce
      float softbox = pow(max(0.0, dot(dir, normalize(vec3(0.35, 0.88, 0.30)))), 14.0);
      float sideWin = pow(max(0.0, dot(dir, normalize(vec3(-0.65, 0.55, 0.52)))), 10.0);
      env += vec3(0.55, 0.49, 0.42) * softbox + vec3(0.28, 0.30, 0.34) * sideWin;
      return env;
    }

    void main() {
      // Sample analytical normal from the 256x256 GPU heightfield simulation
      vec4 info = texture2D(tSauce, vUv);
      float nScale = clamp(uHeightScale * 1.15, 0.6, 2.2);
      vec2 nXZ = info.ba * nScale;
      // Subtle slow simmering micro-ripples in normal space
      float micX = cos(vLocalPos.x * 13.0 + uTime * 1.1) * sin(vLocalPos.z * 11.5 - uTime * 0.85);
      float micZ = sin(vLocalPos.x * 11.0 - uTime * 0.95) * cos(vLocalPos.z * 14.0 + uTime * 1.05);
      float micAmp = (0.006 + uHeat * 0.012) * (1.0 - uVisc * 0.6);
      nXZ += vec2(micX, micZ) * micAmp;

      // Gentle rounded meniscus tilt near puddle/pan rim
      if (uIsPuddle > 0.5) {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 0.72) {
          nXZ += normalize(p) * smoothstep(0.72, 1.0, r) * (0.35 + uVisc * 0.25);
        }
      }

      float ny = sqrt(max(0.04, 1.0 - min(0.95, dot(nXZ, nXZ))));
      vec3 Nlocal = normalize(vec3(nXZ.x, ny, nXZ.y));
      vec3 N = normalize(vAxisX * Nlocal.x + vAxisY * Nlocal.y + vAxisZ * Nlocal.z);
      vec3 V = normalize(cameraPosition - vWorldPos);
      if (dot(N, V) < 0.0) N = -N;

      // Optical depth (Beer-Lambert absorption): thin sauce/edges are translucent, deep pool is rich & lush
      float density = 2.6 + uVisc * 4.5 + uStarch * 1.8;
      float beer = 1.0 - exp(-max(0.01, vDepth) * density);

      // Rich culinary sauce body color with subsurface warmth on thin crests
      vec3 bodyCol = mix(uLightColor, uBaseColor, smoothstep(0.0, 0.45, beer));
      bodyCol = mix(bodyCol, uDeepColor, smoothstep(0.45, 0.96, beer) * 0.58);

      // Subtle emulsion texture / broken-oil sheen variation
      float swirl = sin(vLocalPos.x * 9.0 + vLocalPos.z * 7.5 + uTime * 0.7) * 0.5 + 0.5;
      float oilSep = (1.0 - uCohesion) * 0.16 * swirl;
      bodyCol = mix(bodyCol, uLightColor * 1.08, oilSep);

      // Direct studio lighting (soft diffuse + warm subsurface wave-crest glow)
      vec3 L1 = normalize(vec3(0.45, 0.85, 0.35));
      vec3 L2 = normalize(vec3(-0.60, 0.55, -0.45));
      float ndl1 = max(0.0, dot(N, L1));
      float ndl2 = max(0.0, dot(N, L2));
      float wrapDiff = (ndl1 * 0.65 + 0.35) * 0.78 + ndl2 * 0.22;
      float sss = pow(clamp(dot(V, -L1 + N * 0.55), 0.0, 1.0), 2.5) * (1.0 - beer * 0.55) * 0.24;
      float crestGlow = smoothstep(0.01, 0.09, vWaveH) * 0.12;

      vec3 litBody = bodyCol * (0.42 + wrapDiff * 0.72) + uLightColor * (sss + crestGlow);

      // Schlick Fresnel reflection of studio kitchen (authentic glossy wet liquid surface)
      float cosTheta = clamp(dot(N, V), 0.0, 1.0);
      float F0 = mix(0.032, 0.065, uCohesion * 0.6 + uStarch * 0.4);
      float fresnel = F0 + (1.0 - F0) * pow(1.0 - cosTheta, 4.2);
      vec3 R = reflect(-V, N);
      vec3 envRefl = kitchenEnv(R);

      // Soft-knee oil sheen specular (glossy liquid feel, zero harsh white dots)
      vec3 H1 = normalize(L1 + V);
      vec3 H2 = normalize(L2 + V);
      float gloss = mix(52.0, 26.0, uVisc * 0.65 + uStarch * 0.2);
      float rawSpec = pow(max(0.0, dot(N, H1)), gloss) * (0.42 + uCohesion * 0.18)
                    + pow(max(0.0, dot(N, H2)), gloss * 0.65) * 0.14;
      float spec = rawSpec / (1.0 + rawSpec * 1.35);
      vec3 specTint = mix(vec3(1.0, 0.95, 0.88), uLightColor * 1.15, 0.25);

      vec3 finalCol = mix(litBody, envRefl, fresnel * 0.62) + specTint * spec;

      // Soft translucent meniscus at thin rim
      float rimAlpha = uIsPuddle > 0.5
        ? smoothstep(1.0, 0.88, vRadial) * (0.86 + uVisc * 0.13)
        : smoothstep(0.002, 0.032, vDepth) * mix(0.84, 0.98, beer);

      gl_FragColor = vec4(finalCol, clamp(rimAlpha, 0.0, 0.99));
    }
  `;

  const mat = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
    transparent: true,
    depthWrite: true,
    side: THREE.DoubleSide,
  });

  return { mat, uniforms };
}
