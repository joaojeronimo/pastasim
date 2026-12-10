import * as THREE from 'three';

export interface SauceFluidRenderOptions {
  renderer: THREE.WebGLRenderer;
  maxParticles: number;
  particleRadius: number;
  footprintScale?: number;
  resolutionScale?: number;
  sauceColor: THREE.Color;
  viscosityNorm: number; // 0 = thin oil/broth, 1 = thick ragu/bechamel
  opacity: number;       // 0.3..1.0
}

const QUAD_VS = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const POINTS_VS = /* glsl */ `
attribute float aSizeScale;
uniform float uFootprint;
uniform float uProj11;
uniform float uViewportH;
varying float vDist;
varying float vScale;
void main() {
  vScale = aSizeScale;
  if (aSizeScale <= 0.001) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    vDist = 100.0;
    return;
  }
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vDist = max(0.05, -mv.z);
  gl_PointSize = clamp(uFootprint * aSizeScale * uProj11 * uViewportH / vDist, 2.0, 260.0);
  gl_Position = projectionMatrix * mv;
}
`;

// Write 1/z of front sphere cap; MAX blending keeps nearest surface per pixel with zero gl_FragDepth issues
const DEPTH_FS = /* glsl */ `
uniform float uRadius;
varying float vDist;
varying float vScale;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;
  float zCap = max(0.05, vDist - uRadius * 0.48 * vScale * sqrt(1.0 - r2));
  gl_FragColor = vec4(1.0 / zCap, 0.0, 0.0, 1.0);
}
`;

// Additive Gaussian sphere thickness splat
const THICKNESS_FS = /* glsl */ `
varying float vScale;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;
  float w = exp(-2.4 * r2) * sqrt(1.0 - r2) * vScale;
  gl_FragColor = vec4(w, 0.0, 0.0, 1.0);
}
`;

// Depth-scaled separable bilateral blur + optional temporal stabilization
const BILATERAL_FS = /* glsl */ `
uniform sampler2D uTex;
uniform sampler2D tPrev;
uniform float uTemporal;
uniform vec2 uTexel;
uniform vec2 uDir;
uniform float uSigmaR;
uniform float uRecip;
uniform float uRadiusPx;
varying vec2 vUv;

float readZ(vec2 uv) {
  float v = texture2D(uTex, uv).r;
  if (uRecip > 0.5) return v > 1e-4 ? 1.0 / v : 0.0;
  return (v > 0.0 && v < 1e4) ? v : 0.0;
}

void main() {
  float d0 = readZ(vUv);
  if (d0 <= 0.0) {
    gl_FragColor = vec4(0.0);
    return;
  }
  float stp = clamp(uRadiusPx / d0 * 0.24, 1.0, 2.8);
  float inv2s2 = 1.0 / (2.0 * uSigmaR * uSigmaR);
  float inv2sp2 = 1.0 / (2.0 * 3.8 * 3.8);
  float sum = d0;
  float wsum = 1.0;
  for (int i = 1; i <= 7; i++) {
    float fi = float(i);
    float ws = exp(-fi * fi * inv2sp2);
    vec2 off = uDir * uTexel * fi * stp;
    float a = readZ(vUv + off);
    float b = readZ(vUv - off);
    float wa = a > 0.0 ? ws * exp(-(a - d0) * (a - d0) * inv2s2) : 0.0;
    float wb = b > 0.0 ? ws * exp(-(b - d0) * (b - d0) * inv2s2) : 0.0;
    sum += a * wa + b * wb;
    wsum += wa + wb;
  }
  float d = sum / max(wsum, 1e-5);
  if (uTemporal > 0.001) {
    float pv = texture2D(tPrev, vUv).r;
    pv = (pv > 0.0 && abs(pv - d) < 3.5 * uSigmaR) ? pv : d;
    d = mix(d, pv, uTemporal);
  }
  gl_FragColor = vec4(d, 0.0, 0.0, 1.0);
}
`;

// Smooth Gaussian blur for optical thickness so individual particles never show as dots
const THICK_BLUR_FS = /* glsl */ `
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform vec2 uDir;
varying vec2 vUv;
void main() {
  float w[4];
  w[0] = 0.28; w[1] = 0.22; w[2] = 0.11; w[3] = 0.03;
  float sum = texture2D(uTex, vUv).r * w[0];
  for (int i = 1; i <= 3; i++) {
    vec2 off = uDir * uTexel * float(i) * 2.2;
    sum += (texture2D(uTex, vUv + off).r + texture2D(uTex, vUv - off).r) * w[i];
  }
  gl_FragColor = vec4(sum, 0.0, 0.0, 1.0);
}
`;

// Silhouette-safe view-space normal reconstruction from smoothed linear depth
const NORMAL_FS = /* glsl */ `
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform vec2 uInvProj;
uniform float uMaxJump;
varying vec2 vUv;

vec3 viewPos(vec2 uv, float z) {
  return vec3((uv * 2.0 - 1.0) * uInvProj * z, -z);
}

void main() {
  float z0 = texture2D(uTex, vUv).r;
  if (z0 <= 0.0) {
    gl_FragColor = vec4(0.0, 0.0, 1.0, 0.0);
    return;
  }
  vec2 ox = vec2(uTexel.x, 0.0);
  vec2 oy = vec2(0.0, uTexel.y);
  float zl = texture2D(uTex, vUv - ox).r;
  float zr = texture2D(uTex, vUv + ox).r;
  float zb = texture2D(uTex, vUv - oy).r;
  float zt = texture2D(uTex, vUv + oy).r;

  bool okL = zl > 0.0 && abs(zl - z0) < uMaxJump;
  bool okR = zr > 0.0 && abs(zr - z0) < uMaxJump;
  bool okB = zb > 0.0 && abs(zb - z0) < uMaxJump;
  bool okT = zt > 0.0 && abs(zt - z0) < uMaxJump;

  vec3 p0 = viewPos(vUv, z0);
  vec3 dx = vec3(2.0 * uTexel.x * uInvProj.x * z0, 0.0, 0.0);
  if (okL && okR) {
    dx = (viewPos(vUv + ox, zr) - viewPos(vUv - ox, zl)) * 0.5;
  } else if (okR) {
    dx = viewPos(vUv + ox, zr) - p0;
  } else if (okL) {
    dx = p0 - viewPos(vUv - ox, zl);
  }

  vec3 dy = vec3(0.0, 2.0 * uTexel.y * uInvProj.y * z0, 0.0);
  if (okT && okB) {
    dy = (viewPos(vUv + oy, zt) - viewPos(vUv - oy, zb)) * 0.5;
  } else if (okT) {
    dy = viewPos(vUv + oy, zt) - p0;
  } else if (okB) {
    dy = p0 - viewPos(vUv - oy, zb);
  }

  vec3 n = cross(dx, dy);
  float l = length(n);
  n = l > 1e-10 ? n / l : vec3(0.0, 0.0, 1.0);
  if (n.z < 0.0) n = -n;
  gl_FragColor = vec4(n, 1.0);
}
`;

// Physically-based culinary sauce composite: Beer-Lambert absorption, turbid subsurface scattering,
// screen-space refraction, Fresnel kitchen reflections, crisp wet specular & hardware depth occlusion
const COMPOSITE_FS = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tSceneDepth;
uniform sampler2D tDepth;
uniform sampler2D tNormal;
uniform sampler2D tThick;
uniform vec2 uTexel;
uniform vec2 uInvProj;
uniform float uNear;
uniform float uFar;
uniform mat3 uViewToWorld;
uniform vec3 uSauceColor;
uniform vec3 uDeepColor;
uniform vec3 uAbsorption;
uniform float uScatter;
uniform float uRefraction;
uniform float uRoughness;
uniform float uThickScale;
uniform vec3 uKeyDirView;
uniform vec3 uFillDirView;
uniform float uDepthBias;
varying vec2 vUv;

float linearSceneDepth(vec2 uv) {
  float z = texture2D(tSceneDepth, uv).x;
  if (z >= 0.99999) return 1e5;
  float ndc = z * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / (uFar + uNear - ndc * (uFar - uNear));
}

void tapFluid(vec2 uv, float w, inout float z, inout vec3 n, inout float cov) {
  float d = texture2D(tDepth, uv).r;
  if (d > 0.0 && d < 1e4) {
    z += d * w;
    n += texture2D(tNormal, uv).xyz * w;
    cov += w;
  }
}

vec3 kitchenEnv(vec3 dirWorld) {
  // Soft warm studio kitchen reflection (no harsh white blowout)
  float y = dirWorld.y;
  vec3 floorCol = vec3(0.08, 0.06, 0.05);
  vec3 wallCol = vec3(0.24, 0.18, 0.14);
  vec3 ceilCol = vec3(0.72, 0.64, 0.54);
  vec3 env = mix(floorCol, wallCol, smoothstep(-0.45, 0.12, y));
  env = mix(env, ceilCol, smoothstep(0.12, 0.78, y));
  float panel = smoothstep(0.45, 0.94, dot(normalize(dirWorld), normalize(vec3(0.32, 0.88, 0.35))));
  env += vec3(0.34, 0.30, 0.24) * panel;
  return env;
}

void main() {
  vec3 scene = texture2D(tScene, vUv).rgb;
  // Smooth 5-tap validity-weighted depth & normal filter (eliminates pixelation & normal spikes)
  float wz = 0.0;
  float cov = 0.0;
  vec3 nsum = vec3(0.0);
  tapFluid(vUv, 0.40, wz, nsum, cov);
  tapFluid(vUv + vec2(uTexel.x, 0.0), 0.15, wz, nsum, cov);
  tapFluid(vUv - vec2(uTexel.x, 0.0), 0.15, wz, nsum, cov);
  tapFluid(vUv + vec2(0.0, uTexel.y), 0.15, wz, nsum, cov);
  tapFluid(vUv - vec2(0.0, uTexel.y), 0.15, wz, nsum, cov);

  vec3 color = scene;
  if (cov > 0.04) {
    wz /= cov;
    float nl = length(nsum);
    vec3 N = nl > 1e-6 ? nsum / nl : vec3(0.0, 0.0, 1.0);
    vec3 V = -normalize(vec3((vUv * 2.0 - 1.0) * uInvProj, -1.0));
    float sd = linearSceneDepth(vUv);
    float thickRaw = texture2D(tThick, vUv).r;

    // Optical thickness along view ray, capped by distance to opaque geometry behind
    float L = min(thickRaw * uThickScale, max(sd - wz + uDepthBias, 0.08));
    float edgeThin = smoothstep(0.04, 0.42, thickRaw);

    // Screen-space refraction through liquid surface
    vec2 ruv = clamp(vUv + N.xy * uRefraction * min(L, 0.85), vec2(0.002), vec2(0.998));
    if (linearSceneDepth(ruv) < wz - uDepthBias) ruv = vUv;

    // Beer-Lambert transmission + turbid culinary sauce scattering
    vec3 T = exp(-uAbsorption * L);
    vec3 refracted = texture2D(tScene, ruv).rgb * T;

    // Wrap diffuse + subsurface warmth so thick sauces read as rich volumetric liquid, not flat paint
    float NdotL = dot(N, uKeyDirView);
    float wrapDiff = clamp((NdotL + 0.42) / 1.42, 0.0, 1.0);
    float fillDiff = max(dot(N, uFillDirView), 0.0) * 0.28;
    float sss = pow(clamp(1.0 - abs(NdotL), 0.0, 1.0), 2.0) * (1.0 - edgeThin * 0.55) * 0.25;

    vec3 bodyCol = mix(uSauceColor * 1.12, uDeepColor, clamp(L * 0.95, 0.0, 1.0));
    vec3 litBody = bodyCol * (0.28 + 0.78 * wrapDiff + fillDiff) + uSauceColor * sss;

    float turbMix = clamp((1.0 - (T.r + T.g + T.b) / 3.0) * (0.45 + uScatter * 0.65) + uScatter * 0.45 * edgeThin, 0.0, 0.98);
    vec3 liquidBody = mix(refracted, litBody, turbMix);

    // Velvety wet Schlick Fresnel + soft broad oil-sheen specular (zero harsh white firefly dots)
    float cosTheta = clamp(dot(N, V), 0.0, 1.0);
    float F0 = 0.028;
    float fresnel = F0 + (1.0 - F0) * pow(1.0 - cosTheta, 4.5);
    vec3 Rworld = normalize(uViewToWorld * reflect(-V, N));
    vec3 envRefl = kitchenEnv(Rworld);

    vec3 H = normalize(uKeyDirView + V);
    float shininess = mix(34.0, 14.0, uRoughness);
    float rawSpec = pow(max(dot(N, H), 0.0), shininess) * mix(0.42, 0.20, uRoughness);
    vec3 H2 = normalize(uFillDirView + V);
    rawSpec += pow(max(dot(N, H2), 0.0), 18.0) * 0.12;
    // Soft-knee highlight compression prevents any single pixel from blowing out to harsh white
    float softSpec = rawSpec / (1.0 + rawSpec * 1.4);
    vec3 sheenTint = mix(uSauceColor * 0.45 + vec3(0.55, 0.50, 0.44), vec3(1.0, 0.94, 0.86), 0.55);

    vec3 fluidCol = mix(liquidBody, envRefl, fresnel * 0.30) + sheenTint * softSpec;

    // Strict depth occlusion against opaque 3D pasta and pan walls
    float depthDiff = sd - (wz - uDepthBias);
    float occl = smoothstep(-0.008, 0.025, depthDiff);
    float alpha = occl * smoothstep(0.11, 0.42, thickRaw) * smoothstep(0.06, 0.48, cov);
    color = mix(scene, fluidCol, clamp(alpha, 0.0, 1.0));
    if (any(isnan(color)) || any(isinf(color))) color = scene;
  }

  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class ScreenSpaceFluidRenderer {
  private renderer: THREE.WebGLRenderer;
  private resScale: number;
  private rtW = 512;
  private rtH = 512;
  private fullW = 512;
  private fullH = 512;
  private footprintScale: number;
  private particleRadius: number;

  private sceneRT: THREE.WebGLRenderTarget;
  private depthRT: THREE.WebGLRenderTarget;
  private blurPingRT: THREE.WebGLRenderTarget;
  private blurPongRT: THREE.WebGLRenderTarget;
  private prevDepthRT: THREE.WebGLRenderTarget;
  private thickRT: THREE.WebGLRenderTarget;
  private thickBlurRT: THREE.WebGLRenderTarget;
  private normalRT: THREE.WebGLRenderTarget;

  private particleGeo: THREE.BufferGeometry;
  private posAttr: THREE.BufferAttribute;
  private scaleAttr: THREE.BufferAttribute;
  private depthScene: THREE.Scene;
  private thickScene: THREE.Scene;
  private depthMat: THREE.ShaderMaterial;
  private thickMat: THREE.ShaderMaterial;

  private quadCam: THREE.OrthographicCamera;
  private quadGeo: THREE.PlaneGeometry;
  private blurScene: THREE.Scene;
  private blurMat: THREE.ShaderMaterial;
  private thickBlurScene: THREE.Scene;
  private thickBlurMat: THREE.ShaderMaterial;
  private normalScene: THREE.Scene;
  private normalMat: THREE.ShaderMaterial;
  private compScene: THREE.Scene;
  private compMat: THREE.ShaderMaterial;

  private hasPrev = false;
  private viewToWorld = new THREE.Matrix3();
  private tmpKey = new THREE.Vector3();
  private tmpFill = new THREE.Vector3();
  private worldKeyDir = new THREE.Vector3(0.35, 0.85, 0.4).normalize();
  private worldFillDir = new THREE.Vector3(-0.6, 0.45, -0.5).normalize();

  constructor(opts: SauceFluidRenderOptions) {
    this.renderer = opts.renderer;
    this.resScale = opts.resolutionScale ?? 1.0;
    this.particleRadius = opts.particleRadius;
    this.footprintScale = opts.footprintScale ?? 1.85;

    // Prefer full 32-bit float RTs on WebGL2 when linear filtering is supported
    const hasFloatRT =
      this.renderer.capabilities.isWebGL2 &&
      Boolean(this.renderer.extensions.get('EXT_color_buffer_float')) &&
      Boolean(this.renderer.extensions.get('OES_texture_float_linear'));
    const fluidFloatType = hasFloatRT ? THREE.FloatType : THREE.HalfFloatType;

    const makeFloatRT = (w: number, h: number, nearest = false) =>
      new THREE.WebGLRenderTarget(w, h, {
        type: fluidFloatType,
        format: THREE.RGBAFormat,
        minFilter: nearest ? THREE.NearestFilter : THREE.LinearFilter,
        magFilter: nearest ? THREE.NearestFilter : THREE.LinearFilter,
        depthBuffer: false,
        stencilBuffer: false,
      });

    this.sceneRT = new THREE.WebGLRenderTarget(512, 512, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.sceneRT.depthTexture = new THREE.DepthTexture(512, 512);
    this.sceneRT.depthTexture.format = THREE.DepthFormat;
    this.sceneRT.depthTexture.type = THREE.UnsignedIntType;

    this.depthRT = makeFloatRT(512, 512, true);
    this.blurPingRT = makeFloatRT(512, 512);
    this.blurPongRT = makeFloatRT(512, 512);
    this.prevDepthRT = makeFloatRT(512, 512);
    this.thickRT = makeFloatRT(512, 512);
    this.thickBlurRT = makeFloatRT(512, 512);
    this.normalRT = makeFloatRT(512, 512);

    // Particle cloud geometry
    const positions = new Float32Array(opts.maxParticles * 3);
    const scales = new Float32Array(opts.maxParticles);
    this.particleGeo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(positions, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.scaleAttr = new THREE.BufferAttribute(scales, 1);
    this.scaleAttr.setUsage(THREE.DynamicDrawUsage);
    this.particleGeo.setAttribute('position', this.posAttr);
    this.particleGeo.setAttribute('aSizeScale', this.scaleAttr);
    this.particleGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 50);

    // Pass 1: MAX-blended 1/z sphere-cap depth splat
    this.depthMat = new THREE.ShaderMaterial({
      vertexShader: POINTS_VS,
      fragmentShader: DEPTH_FS,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.MaxEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      uniforms: {
        uRadius: { value: this.particleRadius },
        uFootprint: { value: this.particleRadius * this.footprintScale },
        uProj11: { value: 1.0 },
        uViewportH: { value: 512.0 },
      },
    });
    this.depthScene = new THREE.Scene();
    const depthPts = new THREE.Points(this.particleGeo, this.depthMat);
    depthPts.frustumCulled = false;
    this.depthScene.add(depthPts);

    // Pass 2: Additive thickness splat
    this.thickMat = new THREE.ShaderMaterial({
      vertexShader: POINTS_VS,
      fragmentShader: THICKNESS_FS,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uFootprint: { value: this.particleRadius * this.footprintScale * 1.15 },
        uProj11: { value: 1.0 },
        uViewportH: { value: 512.0 },
      },
    });
    this.thickScene = new THREE.Scene();
    const thickPts = new THREE.Points(this.particleGeo, this.thickMat);
    thickPts.frustumCulled = false;
    this.thickScene.add(thickPts);

    // Fullscreen quad helpers
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadGeo = new THREE.PlaneGeometry(2, 2);

    this.blurMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VS,
      fragmentShader: BILATERAL_FS,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uTex: { value: null },
        tPrev: { value: this.prevDepthRT.texture },
        uTemporal: { value: 0.0 },
        uTexel: { value: new THREE.Vector2(1 / 512, 1 / 512) },
        uDir: { value: new THREE.Vector2(1, 0) },
        uSigmaR: { value: this.particleRadius * 3.8 },
        uRecip: { value: 1.0 },
        uRadiusPx: { value: 18.0 },
      },
    });
    this.blurScene = new THREE.Scene();
    this.blurScene.add(new THREE.Mesh(this.quadGeo, this.blurMat));

    this.thickBlurMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VS,
      fragmentShader: THICK_BLUR_FS,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uTex: { value: null },
        uTexel: { value: new THREE.Vector2(1 / 512, 1 / 512) },
        uDir: { value: new THREE.Vector2(1, 0) },
      },
    });
    this.thickBlurScene = new THREE.Scene();
    this.thickBlurScene.add(new THREE.Mesh(this.quadGeo, this.thickBlurMat));

    this.normalMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VS,
      fragmentShader: NORMAL_FS,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uTex: { value: null },
        uTexel: { value: new THREE.Vector2(1 / 512, 1 / 512) },
        uInvProj: { value: new THREE.Vector2(1, 1) },
        uMaxJump: { value: this.particleRadius * 3.8 },
      },
    });
    this.normalScene = new THREE.Scene();
    this.normalScene.add(new THREE.Mesh(this.quadGeo, this.normalMat));

    this.compMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VS,
      fragmentShader: COMPOSITE_FS,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tScene: { value: this.sceneRT.texture },
        tSceneDepth: { value: this.sceneRT.depthTexture },
        tDepth: { value: this.blurPongRT.texture },
        tNormal: { value: this.normalRT.texture },
        tThick: { value: this.thickRT.texture },
        uTexel: { value: new THREE.Vector2(1 / 512, 1 / 512) },
        uInvProj: { value: new THREE.Vector2(1, 1) },
        uNear: { value: 0.1 },
        uFar: { value: 40.0 },
        uViewToWorld: { value: new THREE.Matrix3() },
        uSauceColor: { value: opts.sauceColor.clone() },
        uDeepColor: { value: opts.sauceColor.clone().multiplyScalar(0.45) },
        uAbsorption: { value: new THREE.Vector3(2.0, 2.0, 2.0) },
        uScatter: { value: 0.7 },
        uRefraction: { value: 0.04 },
        uRoughness: { value: 0.18 },
        uThickScale: { value: 0.32 },
        uKeyDirView: { value: new THREE.Vector3(0.3, 0.8, 0.4).normalize() },
        uFillDirView: { value: new THREE.Vector3(-0.6, 0.4, -0.5).normalize() },
        uDepthBias: { value: this.particleRadius * 0.04 },
      },
    });
    this.compScene = new THREE.Scene();
    this.compScene.add(new THREE.Mesh(this.quadGeo, this.compMat));

    this.updateSauceStyle(opts.sauceColor, opts.viscosityNorm, opts.opacity);
  }

  updateSauceStyle(sauceColor: THREE.Color, viscosityNorm: number, opacity: number) {
    const col = sauceColor.clone();
    const deep = col.clone().multiplyScalar(0.42 + (1 - opacity) * 0.25);
    // Beer-Lambert absorption inversely proportional to sauce RGB so light transmits the sauce's hue
    const absStrength = 1.6 + opacity * 4.2 + viscosityNorm * 1.4;
    const absR = (1.0 - Math.min(0.95, col.r * 0.92)) * absStrength + 0.18;
    const absG = (1.0 - Math.min(0.95, col.g * 0.92)) * absStrength + 0.18;
    const absB = (1.0 - Math.min(0.95, col.b * 0.92)) * absStrength + 0.18;

    this.compMat.uniforms.uSauceColor.value.copy(col);
    this.compMat.uniforms.uDeepColor.value.copy(deep);
    this.compMat.uniforms.uAbsorption.value.set(absR, absG, absB);
    // Thin oils/broths refract strongly & look translucent; rich sauces scatter & look creamy/velvety
    this.compMat.uniforms.uScatter.value = Math.min(0.96, Math.max(0.14, opacity * 0.72 + viscosityNorm * 0.34));
    this.compMat.uniforms.uRefraction.value = 0.055 * (1.0 - opacity * 0.55) + 0.014;
    this.compMat.uniforms.uRoughness.value = 0.10 + viscosityNorm * 0.22;
  }

  resize(cssWidth: number, cssHeight: number) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const fw = Math.max(64, Math.floor(cssWidth * dpr));
    const fh = Math.max(64, Math.floor(cssHeight * dpr));
    const rw = Math.max(64, Math.floor(fw * this.resScale));
    const rh = Math.max(64, Math.floor(fh * this.resScale));
    if (fw === this.fullW && fh === this.fullH && rw === this.rtW && rh === this.rtH) return;

    this.fullW = fw;
    this.fullH = fh;
    this.rtW = rw;
    this.rtH = rh;

    this.sceneRT.setSize(fw, fh);
    this.depthRT.setSize(rw, rh);
    this.blurPingRT.setSize(rw, rh);
    this.blurPongRT.setSize(rw, rh);
    this.prevDepthRT.setSize(rw, rh);
    this.thickRT.setSize(rw, rh);
    this.thickBlurRT.setSize(rw, rh);
    this.normalRT.setSize(rw, rh);
    this.hasPrev = false;
  }

  getPositionArray(): Float32Array {
    return this.posAttr.array as Float32Array;
  }

  getScaleArray(): Float32Array {
    return this.scaleAttr.array as Float32Array;
  }

  commitParticles(activeCount: number) {
    this.particleGeo.setDrawRange(0, activeCount);
    this.posAttr.needsUpdate = true;
    this.scaleAttr.needsUpdate = true;
  }

  render(opaqueScene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    const r = this.renderer;
    const prevAutoClear = r.autoClear;
    const prevClearColor = new THREE.Color();
    r.getClearColor(prevClearColor);
    const prevClearAlpha = r.getClearAlpha();

    // 0. Render opaque 3D scene (pan, pasta, burner/plate, solid chunks) + hardware depth
    r.autoClear = true;
    r.setRenderTarget(this.sceneRT);
    r.setClearColor(0x0b0a09, 1);
    r.clear(true, true, false);
    r.render(opaqueScene, camera);

    // Projection metrics
    const proj11 = camera.projectionMatrix.elements[5];
    const invProjX = 1.0 / camera.projectionMatrix.elements[0];
    const invProjY = 1.0 / proj11;
    const tx = 1.0 / this.rtW;
    const ty = 1.0 / this.rtH;

    // 1. Splat 1/z sphere caps with MAX blending
    this.depthMat.uniforms.uProj11.value = proj11;
    this.depthMat.uniforms.uViewportH.value = this.rtH;
    r.setRenderTarget(this.depthRT);
    r.setClearColor(0x000000, 0);
    r.clear(true, false, false);
    r.render(this.depthScene, camera);

    // 2. Splat additive optical thickness + 2-pass Gaussian blur
    this.thickMat.uniforms.uProj11.value = proj11;
    this.thickMat.uniforms.uViewportH.value = this.rtH;
    r.setRenderTarget(this.thickRT);
    r.setClearColor(0x000000, 0);
    r.clear(true, false, false);
    r.render(this.thickScene, camera);

    this.thickBlurMat.uniforms.uTexel.value.set(tx, ty);
    this.thickBlurMat.uniforms.uTex.value = this.thickRT.texture;
    this.thickBlurMat.uniforms.uDir.value.set(1, 0);
    r.setRenderTarget(this.thickBlurRT);
    r.render(this.thickBlurScene, this.quadCam);

    this.thickBlurMat.uniforms.uTex.value = this.thickBlurRT.texture;
    this.thickBlurMat.uniforms.uDir.value.set(0, 1);
    r.setRenderTarget(this.thickRT);
    r.render(this.thickBlurScene, this.quadCam);

    // 3. 6-pass separable depth-scaled bilateral blur (converts 1/z -> linear z on first pass)
    const radiusPx = this.particleRadius * this.footprintScale * proj11 * this.rtH * 0.5;
    this.blurMat.uniforms.uTexel.value.set(tx, ty);
    this.blurMat.uniforms.uRadiusPx.value = radiusPx;
    this.blurMat.uniforms.tPrev.value = this.prevDepthRT.texture;

    let srcTex: THREE.Texture = this.depthRT.texture;
    for (let pass = 0; pass < 4; pass++) {
      // Horizontal
      this.blurMat.uniforms.uTex.value = srcTex;
      this.blurMat.uniforms.uDir.value.set(1, 0);
      this.blurMat.uniforms.uRecip.value = pass === 0 ? 1.0 : 0.0;
      this.blurMat.uniforms.uTemporal.value = 0.0;
      r.setRenderTarget(this.blurPingRT);
      r.render(this.blurScene, this.quadCam);

      // Vertical (light temporal blend on final pass to eliminate flicker)
      this.blurMat.uniforms.uTex.value = this.blurPingRT.texture;
      this.blurMat.uniforms.uDir.value.set(0, 1);
      this.blurMat.uniforms.uRecip.value = 0.0;
      this.blurMat.uniforms.uTemporal.value = pass === 3 && this.hasPrev ? 0.22 : 0.0;
      r.setRenderTarget(this.blurPongRT);
      r.render(this.blurScene, this.quadCam);

      srcTex = this.blurPongRT.texture;
    }

    // Swap prevDepthRT with latest smoothed depth
    const tmpRT = this.prevDepthRT;
    this.prevDepthRT = this.blurPongRT;
    this.blurPongRT = tmpRT;
    this.hasPrev = true;
    const finalDepthRT = this.prevDepthRT;

    // 4. Silhouette-safe view-space normals
    this.normalMat.uniforms.uTex.value = finalDepthRT.texture;
    this.normalMat.uniforms.uTexel.value.set(tx, ty);
    this.normalMat.uniforms.uInvProj.value.set(invProjX, invProjY);
    r.setRenderTarget(this.normalRT);
    r.render(this.normalScene, this.quadCam);

    // 5. Final composite to screen
    this.viewToWorld.setFromMatrix4(camera.matrixWorld);
    this.tmpKey.copy(this.worldKeyDir).transformDirection(camera.matrixWorldInverse).normalize();
    this.tmpFill.copy(this.worldFillDir).transformDirection(camera.matrixWorldInverse).normalize();

    this.compMat.uniforms.tDepth.value = finalDepthRT.texture;
    this.compMat.uniforms.tNormal.value = this.normalRT.texture;
    this.compMat.uniforms.tThick.value = this.thickRT.texture;
    this.compMat.uniforms.uTexel.value.set(tx, ty);
    this.compMat.uniforms.uInvProj.value.set(invProjX, invProjY);
    this.compMat.uniforms.uNear.value = camera.near;
    this.compMat.uniforms.uFar.value = camera.far;
    this.compMat.uniforms.uViewToWorld.value.copy(this.viewToWorld);
    this.compMat.uniforms.uKeyDirView.value.copy(this.tmpKey);
    this.compMat.uniforms.uFillDirView.value.copy(this.tmpFill);

    r.setRenderTarget(null);
    r.clear(true, true, false);
    r.render(this.compScene, this.quadCam);

    r.autoClear = prevAutoClear;
    r.setClearColor(prevClearColor, prevClearAlpha);
  }

  dispose() {
    this.sceneRT.depthTexture?.dispose();
    this.sceneRT.dispose();
    this.depthRT.dispose();
    this.blurPingRT.dispose();
    this.blurPongRT.dispose();
    this.prevDepthRT.dispose();
    this.thickRT.dispose();
    this.thickBlurRT.dispose();
    this.normalRT.dispose();
    this.particleGeo.dispose();
    this.quadGeo.dispose();
    this.depthMat.dispose();
    this.thickMat.dispose();
    this.blurMat.dispose();
    this.thickBlurMat.dispose();
    this.normalMat.dispose();
    this.compMat.dispose();
  }
}
