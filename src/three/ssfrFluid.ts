import * as THREE from 'three';

const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const PARTICLE_VERT = /* glsl */ `
attribute float aRadius;
uniform float uProjScale;
varying vec3 vViewPos;
varying float vRadius;
void main() {
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  vViewPos = mvPos.xyz;
  vRadius = aRadius;
  float dist = max(0.2, -mvPos.z);
  gl_PointSize = clamp((aRadius * 2.0 * uProjScale) / dist, 2.0, 260.0);
  gl_Position = projectionMatrix * mvPos;
}
`;

const PARTICLE_DEPTH_FRAG = /* glsl */ `
uniform sampler2D uSceneDepth;
uniform vec2 uViewport;
uniform mat4 uProjMatrix;
varying vec3 vViewPos;
varying float vRadius;

void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  p.y = -p.y;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;

  float nz = sqrt(1.0 - r2);
  vec3 surfView = vViewPos + vec3(p * vRadius, nz * vRadius);
  vec4 clipPos = uProjMatrix * vec4(surfView, 1.0);
  float fragDepth = (clipPos.z / clipPos.w) * 0.5 + 0.5;

  vec2 screenUV = gl_FragCoord.xy / uViewport;
  float sceneDepth = texture2D(uSceneDepth, screenUV).r;
  if (fragDepth > sceneDepth + 0.00015) discard;

  gl_FragDepth = fragDepth;
  gl_FragColor = vec4(-surfView.z, 0.0, 0.0, 1.0);
}
`;

const PARTICLE_THICK_FRAG = /* glsl */ `
uniform sampler2D uSceneDepth;
uniform vec2 uViewport;
uniform mat4 uProjMatrix;
varying vec3 vViewPos;
varying float vRadius;

void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  p.y = -p.y;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;

  float nz = sqrt(1.0 - r2);
  vec3 surfView = vViewPos + vec3(p * vRadius, nz * vRadius);
  vec4 clipPos = uProjMatrix * vec4(surfView, 1.0);
  float fragDepth = (clipPos.z / clipPos.w) * 0.5 + 0.5;

  vec2 screenUV = gl_FragCoord.xy / uViewport;
  float sceneDepth = texture2D(uSceneDepth, screenUV).r;
  if (fragDepth > sceneDepth + 0.0003) discard;

  float thick = nz * vRadius * 2.4;
  gl_FragColor = vec4(thick, 0.0, 0.0, 1.0);
}
`;

const BILATERAL_BLUR_FRAG = /* glsl */ `
uniform sampler2D uDepthTex;
uniform vec2 uDir;
uniform float uSigmaSpace;
uniform float uDepthFalloff;
varying vec2 vUv;

void main() {
  float centerZ = texture2D(uDepthTex, vUv).r;
  if (centerZ > 500.0) {
    gl_FragColor = vec4(1000.0, 0.0, 0.0, 1.0);
    return;
  }

  float sum = centerZ;
  float wSum = 1.0;
  float inv2Sigma2 = 0.5 / (uSigmaSpace * uSigmaSpace);

  for (int i = -7; i <= 7; i++) {
    if (i == 0) continue;
    float fi = float(i);
    float sampleZ = texture2D(uDepthTex, vUv + uDir * (fi * 1.35)).r;
    if (sampleZ > 500.0) continue;
    float wSpace = exp(-(fi * fi) * inv2Sigma2);
    float dz = (sampleZ - centerZ) / uDepthFalloff;
    float wDepth = exp(-dz * dz);
    float w = wSpace * wDepth;
    sum += sampleZ * w;
    wSum += w;
  }

  gl_FragColor = vec4(sum / wSum, 0.0, 0.0, 1.0);
}
`;

const THICK_BLUR_FRAG = /* glsl */ `
uniform sampler2D uThickTex;
uniform vec2 uDir;
varying vec2 vUv;

void main() {
  float sum = 0.0;
  float wSum = 0.0;
  for (int i = -4; i <= 4; i++) {
    float fi = float(i);
    float w = exp(-(fi * fi) * 0.14);
    sum += texture2D(uThickTex, vUv + uDir * (fi * 1.6)).r * w;
    wSum += w;
  }
  gl_FragColor = vec4(sum / wSum, 0.0, 0.0, 1.0);
}
`;

const COMPOSITE_FRAG = /* glsl */ `
uniform sampler2D uSceneTex;
uniform sampler2D uFluidDepth;
uniform sampler2D uFluidThick;
uniform vec2 uTexelSize;
uniform float uProj00;
uniform float uProj11;
uniform vec3 uSauceColor;
uniform vec3 uSauceDeep;
uniform float uViscNorm;
uniform float uCohesion;
uniform float uOpacity;
uniform vec3 uKeyLightView;
uniform vec3 uRimLightView;
uniform float uTime;
varying vec2 vUv;

vec3 uvToView(vec2 uv, float zEye) {
  vec2 ndc = uv * 2.0 - 1.0;
  return vec3(ndc.x * zEye / uProj00, ndc.y * zEye / uProj11, -zEye);
}

// Warm culinary studio reflection probe for crisp wet highlights
vec3 sampleStudioEnv(vec3 R) {
  float y = R.y;
  // Warm studio ceiling softbox + dark stove floor
  vec3 floorCol = vec3(0.06, 0.04, 0.03);
  vec3 wallCol = vec3(0.22, 0.17, 0.14);
  vec3 ceilCol = vec3(1.15, 1.05, 0.92);
  vec3 col = mix(floorCol, wallCol, smoothstep(-0.4, 0.15, y));
  col = mix(col, ceilCol, smoothstep(0.15, 0.78, y));
  // Overhead studio softbox strip
  float box1 = smoothstep(0.55, 0.92, dot(R, normalize(vec3(0.35, 0.88, 0.3))));
  float box2 = smoothstep(0.7, 0.96, dot(R, normalize(vec3(-0.6, 0.65, 0.4))));
  col += vec3(1.6, 1.48, 1.32) * box1 * 0.95;
  col += vec3(1.1, 0.82, 0.65) * box2 * 0.55;
  return col;
}

void main() {
  vec4 sceneSample = texture2D(uSceneTex, vUv);
  float eyeZ = texture2D(uFluidDepth, vUv).r;

  if (eyeZ > 500.0) {
    gl_FragColor = sceneSample;
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    return;
  }

  vec3 P = uvToView(vUv, eyeZ);

  // Silhouette-safe central/one-sided normal reconstruction
  float zR = texture2D(uFluidDepth, vUv + vec2(uTexelSize.x, 0.0)).r;
  float zL = texture2D(uFluidDepth, vUv - vec2(uTexelSize.x, 0.0)).r;
  float zU = texture2D(uFluidDepth, vUv + vec2(0.0, uTexelSize.y)).r;
  float zD = texture2D(uFluidDepth, vUv - vec2(0.0, uTexelSize.y)).r;

  vec3 dPdx;
  bool okR = zR < 500.0;
  bool okL = zL < 500.0;
  if (okR && okL) {
    vec3 dR = uvToView(vUv + vec2(uTexelSize.x, 0.0), zR) - P;
    vec3 dL = P - uvToView(vUv - vec2(uTexelSize.x, 0.0), zL);
    dPdx = abs(dR.z) < abs(dL.z) ? dR : dL;
  } else if (okR) {
    dPdx = uvToView(vUv + vec2(uTexelSize.x, 0.0), zR) - P;
  } else if (okL) {
    dPdx = P - uvToView(vUv - vec2(uTexelSize.x, 0.0), zL);
  } else {
    dPdx = vec3(1.0, 0.0, 0.0);
  }

  vec3 dPdy;
  bool okU = zU < 500.0;
  bool okD = zD < 500.0;
  if (okU && okD) {
    vec3 dU = uvToView(vUv + vec2(0.0, uTexelSize.y), zU) - P;
    vec3 dD = P - uvToView(vUv - vec2(0.0, uTexelSize.y), zD);
    dPdy = abs(dU.z) < abs(dD.z) ? dU : dD;
  } else if (okU) {
    dPdy = uvToView(vUv + vec2(0.0, uTexelSize.y), zU) - P;
  } else if (okD) {
    dPdy = P - uvToView(vUv - vec2(0.0, uTexelSize.y), zD);
  } else {
    dPdy = vec3(0.0, 1.0, 0.0);
  }

  vec3 N = normalize(cross(dPdx, dPdy));
  if (N.z < 0.0) N = -N;

  // Subtle surface micro-ripple perturbation for thin/simmering sauces
  float microAmp = (1.0 - uViscNorm * 0.65) * 0.025;
  float rip = sin(P.x * 26.0 + uTime * 3.8) * cos(P.y * 24.0 - uTime * 3.1);
  N = normalize(N + vec3(rip * microAmp, rip * microAmp * 0.8, 0.0));

  vec3 V = normalize(-P);
  float thick = max(0.02, texture2D(uFluidThick, vUv).r);

  // Screen-space refraction of underlying pasta & pan
  float refractAmt = (0.028 - uViscNorm * 0.012) * min(thick, 1.4);
  vec2 refractUv = clamp(vUv + N.xy * refractAmt, vec2(0.002), vec2(0.998));
  vec3 bgRefract = texture2D(uSceneTex, refractUv).rgb;

  // Beer-Lambert depth absorption: thin edges glow translucent, deep pool is rich & velvety
  float densityCoeff = 1.65 + uViscNorm * 2.8;
  vec3 absorption = exp(-thick * densityCoeff * (vec3(1.0) - uSauceColor * 0.82));
  vec3 transmitted = bgRefract * absorption;

  // Physically-inspired lighting: wrap diffuse + subsurface glow + dual-lobe wet specular
  vec3 L1 = normalize(uKeyLightView);
  vec3 L2 = normalize(uRimLightView);
  float NdotL1 = dot(N, L1);
  float wrapDiff = clamp((NdotL1 + 0.38) / 1.38, 0.0, 1.0);
  float rimDiff = clamp(dot(N, L2), 0.0, 1.0);

  // Depth-modulated rich sauce color (deeper crevices/thick pools darken naturally)
  vec3 baseBody = mix(uSauceColor, uSauceDeep, smoothstep(0.15, 1.35, thick) * 0.52);
  vec3 litBody = baseBody * (0.34 + 0.92 * wrapDiff + 0.28 * rimDiff);

  // Subsurface scattering through thin wave crests & drips
  float sss = pow(clamp(dot(V, -L1 + N * 0.55), 0.0, 1.0), 2.4) * exp(-thick * 0.9);
  litBody += uSauceColor * sss * (0.65 - uViscNorm * 0.25);

  // Blend refracted background with emulsified sauce body
  float bodyBlend = clamp(1.0 - exp(-thick * (1.2 + uOpacity * 3.2)), 0.0, 0.97);
  vec3 liquidColor = mix(transmitted, litBody, bodyBlend);

  // Wet Fresnel reflection + sharp clearcoat specular highlights
  float NdotV = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = 0.032 + 0.968 * pow(1.0 - NdotV, 4.4);
  vec3 R = reflect(-V, N);
  vec3 envRefl = sampleStudioEnv(R);

  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);
  float specPower = 110.0 + uCohesion * 150.0;
  float specSharp = pow(clamp(dot(N, H1), 0.0, 1.0), specPower) * (1.15 + uCohesion * 0.45);
  float specBroad = pow(clamp(dot(N, H1), 0.0, 1.0), 24.0) * 0.18;
  float specRim = pow(clamp(dot(N, H2), 0.0, 1.0), 64.0) * 0.32;

  liquidColor = mix(liquidColor, envRefl, fresnel * (0.58 + uCohesion * 0.24));
  liquidColor += vec3(1.0, 0.97, 0.92) * (specSharp + specBroad) + vec3(1.0, 0.65, 0.45) * specRim;

  // Smooth edge feathering so liquid never has harsh pixel stairs
  float edgeAlpha = smoothstep(0.015, 0.095, thick);
  vec3 finalRgb = mix(sceneSample.rgb, liquidColor, edgeAlpha);

  gl_FragColor = vec4(finalRgb, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export interface SSFRFluidOptions {
  particleCount: number;
  width: number;
  height: number;
  pixelRatio: number;
  sauceColor: THREE.Color;
  viscNorm: number;
  cohesion: number;
}

export class SSFRFluidRenderer {
  private sceneRT: THREE.WebGLRenderTarget;
  private depthRT: THREE.WebGLRenderTarget;
  private blurRT: THREE.WebGLRenderTarget;
  private thickRT: THREE.WebGLRenderTarget;
  private thickBlurRT: THREE.WebGLRenderTarget;

  private particleGeo: THREE.BufferGeometry;
  private positions: Float32Array;
  private radii: Float32Array;
  private depthMat: THREE.ShaderMaterial;
  private thickMat: THREE.ShaderMaterial;
  private depthPoints: THREE.Points;
  private thickPoints: THREE.Points;
  private depthScene: THREE.Scene;
  private thickScene: THREE.Scene;

  private quadGeo: THREE.PlaneGeometry;
  private quadCam: THREE.OrthographicCamera;
  private blurMat: THREE.ShaderMaterial;
  private blurScene: THREE.Scene;
  private thickBlurMat: THREE.ShaderMaterial;
  private thickBlurScene: THREE.Scene;
  private compMat: THREE.ShaderMaterial;
  private compScene: THREE.Scene;

  private rtW: number;
  private rtH: number;
  private tmpClearColor = new THREE.Color();
  private keyWorldDir = new THREE.Vector3(3.5, 9.5, 5.5).normalize();
  private rimWorldDir = new THREE.Vector3(-6, 4.5, -4).normalize();
  private tmpNormalMat = new THREE.Matrix3();

  constructor(opts: SSFRFluidOptions) {
    this.rtW = Math.max(2, Math.floor(opts.width * opts.pixelRatio));
    this.rtH = Math.max(2, Math.floor(opts.height * opts.pixelRatio));

    const depthTex = new THREE.DepthTexture(this.rtW, this.rtH);
    depthTex.type = THREE.FloatType;

    this.sceneRT = new THREE.WebGLRenderTarget(this.rtW, this.rtH, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      depthTexture: depthTex,
    });

    const floatTargetOpts: THREE.RenderTargetOptions = {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    };

    this.depthRT = new THREE.WebGLRenderTarget(this.rtW, this.rtH, {
      ...floatTargetOpts,
      depthBuffer: true,
    });
    this.blurRT = new THREE.WebGLRenderTarget(this.rtW, this.rtH, floatTargetOpts);
    this.thickRT = new THREE.WebGLRenderTarget(this.rtW, this.rtH, floatTargetOpts);
    this.thickBlurRT = new THREE.WebGLRenderTarget(this.rtW, this.rtH, floatTargetOpts);

    // Fluid point cloud geometry
    this.positions = new Float32Array(opts.particleCount * 3);
    this.radii = new Float32Array(opts.particleCount);
    this.particleGeo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(this.positions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    const radAttr = new THREE.BufferAttribute(this.radii, 1);
    radAttr.setUsage(THREE.DynamicDrawUsage);
    this.particleGeo.setAttribute('position', posAttr);
    this.particleGeo.setAttribute('aRadius', radAttr);

    this.depthMat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_DEPTH_FRAG,
      uniforms: {
        uProjScale: { value: 400 },
        uSceneDepth: { value: this.sceneRT.depthTexture },
        uViewport: { value: new THREE.Vector2(this.rtW, this.rtH) },
        uProjMatrix: { value: new THREE.Matrix4() },
      },
      depthTest: true,
      depthWrite: true,
    });

    this.thickMat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_THICK_FRAG,
      uniforms: {
        uProjScale: { value: 400 },
        uSceneDepth: { value: this.sceneRT.depthTexture },
        uViewport: { value: new THREE.Vector2(this.rtW, this.rtH) },
        uProjMatrix: { value: new THREE.Matrix4() },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false,
    });

    this.depthPoints = new THREE.Points(this.particleGeo, this.depthMat);
    this.depthPoints.frustumCulled = false;
    this.depthScene = new THREE.Scene();
    this.depthScene.add(this.depthPoints);

    this.thickPoints = new THREE.Points(this.particleGeo, this.thickMat);
    this.thickPoints.frustumCulled = false;
    this.thickScene = new THREE.Scene();
    this.thickScene.add(this.thickPoints);

    this.quadGeo = new THREE.PlaneGeometry(2, 2);
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    // Bilateral depth smoother (wider & smoother meniscus for thicker sauces)
    this.blurMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BILATERAL_BLUR_FRAG,
      uniforms: {
        uDepthTex: { value: null },
        uDir: { value: new THREE.Vector2() },
        uSigmaSpace: { value: 3.8 + opts.viscNorm * 1.4 },
        uDepthFalloff: { value: 0.28 + opts.viscNorm * 0.16 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.blurScene = new THREE.Scene();
    this.blurScene.add(new THREE.Mesh(this.quadGeo, this.blurMat));

    this.thickBlurMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: THICK_BLUR_FRAG,
      uniforms: {
        uThickTex: { value: null },
        uDir: { value: new THREE.Vector2() },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.thickBlurScene = new THREE.Scene();
    this.thickBlurScene.add(new THREE.Mesh(this.quadGeo, this.thickBlurMat));

    const deepCol = opts.sauceColor.clone().multiplyScalar(0.46);
    this.compMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: COMPOSITE_FRAG,
      uniforms: {
        uSceneTex: { value: this.sceneRT.texture },
        uFluidDepth: { value: this.depthRT.texture },
        uFluidThick: { value: this.thickRT.texture },
        uTexelSize: { value: new THREE.Vector2(1 / this.rtW, 1 / this.rtH) },
        uProj00: { value: 1 },
        uProj11: { value: 1 },
        uSauceColor: { value: opts.sauceColor.clone() },
        uSauceDeep: { value: deepCol },
        uViscNorm: { value: opts.viscNorm },
        uCohesion: { value: opts.cohesion },
        uOpacity: { value: 0.25 + opts.viscNorm * 0.75 },
        uKeyLightView: { value: new THREE.Vector3(0.4, 0.8, 0.5) },
        uRimLightView: { value: new THREE.Vector3(-0.6, 0.4, -0.4) },
        uTime: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.compScene = new THREE.Scene();
    this.compScene.add(new THREE.Mesh(this.quadGeo, this.compMat));
  }

  public getPositionArray(): Float32Array {
    return this.positions;
  }

  public getRadiusArray(): Float32Array {
    return this.radii;
  }

  public markParticlesUpdated() {
    (this.particleGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.particleGeo.attributes.aRadius as THREE.BufferAttribute).needsUpdate = true;
  }

  public setSize(width: number, height: number, pixelRatio: number) {
    this.rtW = Math.max(2, Math.floor(width * pixelRatio));
    this.rtH = Math.max(2, Math.floor(height * pixelRatio));
    this.sceneRT.setSize(this.rtW, this.rtH);
    this.depthRT.setSize(this.rtW, this.rtH);
    this.blurRT.setSize(this.rtW, this.rtH);
    this.thickRT.setSize(this.rtW, this.rtH);
    this.thickBlurRT.setSize(this.rtW, this.rtH);
    this.depthMat.uniforms.uViewport.value.set(this.rtW, this.rtH);
    this.thickMat.uniforms.uViewport.value.set(this.rtW, this.rtH);
    this.compMat.uniforms.uTexelSize.value.set(1 / this.rtW, 1 / this.rtH);
  }

  public render(
    renderer: THREE.WebGLRenderer,
    opaqueScene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    elapsedTime: number
  ) {
    const prevAlpha = renderer.getClearAlpha();
    renderer.getClearColor(this.tmpClearColor);

    // 1. Render opaque 3D scene (pan, pasta, stove, solid bits) + hardware depth texture
    renderer.setRenderTarget(this.sceneRT);
    renderer.setClearColor(0x120e0b, 1);
    renderer.clear(true, true, false);
    renderer.render(opaqueScene, camera);

    // Update shared camera uniforms for particle impostors
    const projScale = camera.projectionMatrix.elements[5] * this.rtH * 0.5;
    this.depthMat.uniforms.uProjScale.value = projScale;
    this.depthMat.uniforms.uProjMatrix.value.copy(camera.projectionMatrix);
    this.thickMat.uniforms.uProjScale.value = projScale;
    this.thickMat.uniforms.uProjMatrix.value.copy(camera.projectionMatrix);

    // 2. Render fluid eye-space depth (occluded against scene depth)
    renderer.setRenderTarget(this.depthRT);
    renderer.setClearColor(new THREE.Color(1000, 0, 0), 1);
    renderer.clear(true, true, false);
    renderer.render(this.depthScene, camera);

    // 3. Render additive optical fluid thickness
    renderer.setRenderTarget(this.thickRT);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, false, false);
    renderer.render(this.thickScene, camera);

    // 4. 6-pass separable bilateral depth smoothing (creates silky continuous liquid surface)
    const tx = 1 / this.rtW;
    const ty = 1 / this.rtH;
    for (let pass = 0; pass < 3; pass++) {
      this.blurMat.uniforms.uDepthTex.value = this.depthRT.texture;
      this.blurMat.uniforms.uDir.value.set(tx, 0);
      renderer.setRenderTarget(this.blurRT);
      renderer.render(this.blurScene, this.quadCam);

      this.blurMat.uniforms.uDepthTex.value = this.blurRT.texture;
      this.blurMat.uniforms.uDir.value.set(0, ty);
      renderer.setRenderTarget(this.depthRT);
      renderer.render(this.blurScene, this.quadCam);
    }

    // 5. Smooth thickness buffer (H + V)
    this.thickBlurMat.uniforms.uThickTex.value = this.thickRT.texture;
    this.thickBlurMat.uniforms.uDir.value.set(tx, 0);
    renderer.setRenderTarget(this.thickBlurRT);
    renderer.render(this.thickBlurScene, this.quadCam);

    this.thickBlurMat.uniforms.uThickTex.value = this.thickBlurRT.texture;
    this.thickBlurMat.uniforms.uDir.value.set(0, ty);
    renderer.setRenderTarget(this.thickRT);
    renderer.render(this.thickBlurScene, this.quadCam);

    // 6. Final physically-based liquid composite onto the screen
    this.tmpNormalMat.getNormalMatrix(camera.matrixWorldInverse);
    this.compMat.uniforms.uKeyLightView.value.copy(this.keyWorldDir).applyMatrix3(this.tmpNormalMat).normalize();
    this.compMat.uniforms.uRimLightView.value.copy(this.rimWorldDir).applyMatrix3(this.tmpNormalMat).normalize();
    this.compMat.uniforms.uProj00.value = camera.projectionMatrix.elements[0];
    this.compMat.uniforms.uProj11.value = camera.projectionMatrix.elements[5];
    this.compMat.uniforms.uTime.value = elapsedTime;

    renderer.setRenderTarget(null);
    renderer.setClearColor(this.tmpClearColor, prevAlpha);
    renderer.render(this.compScene, this.quadCam);
  }

  public dispose() {
    this.sceneRT.depthTexture?.dispose();
    this.sceneRT.dispose();
    this.depthRT.dispose();
    this.blurRT.dispose();
    this.thickRT.dispose();
    this.thickBlurRT.dispose();
    this.particleGeo.dispose();
    this.depthMat.dispose();
    this.thickMat.dispose();
    this.quadGeo.dispose();
    this.blurMat.dispose();
    this.thickBlurMat.dispose();
    this.compMat.dispose();
  }
}
