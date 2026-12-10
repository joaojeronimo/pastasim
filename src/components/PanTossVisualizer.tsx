import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Flame, Pause, Play, RotateCcw, Video, Zap } from 'lucide-react';
import { PastaShape } from '../data/pastaShapes';
import { SAUCE_MODIFIERS, SauceState } from '../data/sauces';
import { SimulationResult } from '../physics/simulationEngine';
import { createPastaGeometry } from '../three/pastaGeometry';

interface Props {
  pasta: PastaShape;
  sauce: SauceState;
  sim: SimulationResult;
  tossIntensity: number;
  onTossIntensityChange: (v: number) => void;
}

type CameraPreset = 'side' | 'threeQuarter' | 'top';

interface PastaBody {
  mesh: THREE.Mesh;
  uniforms: {
    uCoat: { value: number };
    uSauceColor: { value: THREE.Color };
    uSauceDeep: { value: THREE.Color };
    uSemolina: { value: THREE.Color };
    uVisc: { value: number };
    uSeed: { value: number };
  };
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  quat: THREE.Quaternion;
  angVel: THREE.Vector3;
  radius: number;
  coating: number;
  inPan: boolean;
}

interface SolidBit {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  scale: THREE.Vector3;
  heavy: boolean;
  attachedTo: number;
  localOffset: THREE.Vector3;
  clingTimer: number;
}

interface SteamPuff {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  scale: number;
}

interface ClingBeadAnchor {
  localPos: THREE.Vector3;
  localQuat: THREE.Quaternion;
  crevice: number;
  baseScale: number;
}

interface RunoffDroplet {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  scale: number;
}

const R_FLAT = 1.62;
const R_RIM = 2.68;
const LIP_HEIGHT = 1.02;

function panFloorYAt(r: number): number {
  if (r <= R_FLAT) return 0;
  const t = Math.min(1.12, (r - R_FLAT) / (R_RIM - R_FLAT));
  return LIP_HEIGHT * t * t;
}

function panNormalAt(x: number, z: number): THREE.Vector3 {
  const r = Math.hypot(x, z);
  if (r <= R_FLAT || r < 1e-4) return new THREE.Vector3(0, 1, 0);
  const t = Math.min(1.12, (r - R_FLAT) / (R_RIM - R_FLAT));
  const dydr = (2 * LIP_HEIGHT * t) / (R_RIM - R_FLAT);
  return new THREE.Vector3(-(x / r) * dydr, 1, -(z / r) * dydr).normalize();
}

function createBrushedMetalTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#626262';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y++) {
    const v = 78 + Math.floor(Math.random() * 52);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(0, y, 256, 1);
  }
  for (let i = 0; i < 400; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const w = 18 + Math.random() * 60;
    const v = 65 + Math.floor(Math.random() * 75);
    ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
    ctx.fillRect(x, y, w, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 2);
  return tex;
}

/**
 * Organic crevice-first sauce-enveloping shader with authentic semolina micro-grain.
 */
function createSauceCoatedPastaMaterial(
  semolina: THREE.Color,
  sauceCol: THREE.Color,
  bronzeDie: boolean,
  viscNorm: number,
  seed: number
) {
  const uniforms = {
    uCoat: { value: 0.08 },
    uSauceColor: { value: sauceCol.clone() },
    uSauceDeep: { value: sauceCol.clone().multiplyScalar(0.52) },
    uSemolina: { value: semolina.clone() },
    uVisc: { value: viscNorm },
    uSeed: { value: seed },
  };

  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: bronzeDie ? 0.86 : 0.44,
    metalness: 0.01,
    clearcoat: 0.88,
    clearcoatRoughness: 0.12,
    reflectivity: 0.55,
    side: THREE.DoubleSide,
  });

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float crevice;
        uniform float uCoat;
        uniform float uVisc;
        uniform float uSeed;
        varying float vCrevice;
        varying vec3 vLocalPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vCrevice = crevice;
        vLocalPos = position;
        float waveNoise = sin(position.x * 11.0 + uSeed) * cos(position.y * 13.0 - uSeed) * sin(position.z * 10.0);
        float coatField = clamp(uCoat * 1.65 + crevice * 0.72 + waveNoise * 0.14 - 0.18, 0.0, 1.0);
        float swell = smoothstep(0.18, 0.90, coatField) * (0.016 + uVisc * 0.028) * uCoat;
        transformed += objectNormal * swell;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uCoat;
        uniform vec3 uSauceColor;
        uniform vec3 uSauceDeep;
        uniform vec3 uSemolina;
        uniform float uVisc;
        uniform float uSeed;
        varying float vCrevice;
        varying vec3 vLocalPos;
        float sauceMaskFn() {
          float n = sin(vLocalPos.x * 14.0 + uSeed) * cos(vLocalPos.y * 15.0 + uSeed * 0.7) * 0.5 + 0.5;
          float n2 = sin(vLocalPos.z * 18.0 - uSeed * 1.3) * 0.5 + 0.5;
          float patchNoise = mix(n, n2, 0.45);
          float wetness = uCoat * 1.58 + vCrevice * 0.72 + (patchNoise - 0.5) * 0.24;
          return smoothstep(0.24, 0.62, wetness);
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float sMask = sauceMaskFn();
        float grain = sin(vLocalPos.x * 78.0) * cos(vLocalPos.y * 74.0) * sin(vLocalPos.z * 70.0) * 0.036;
        vec3 pastaCol = uSemolina * (1.0 + grain);
        float deepPool = smoothstep(0.32, 0.88, vCrevice) * sMask * (0.52 + uVisc * 0.36);
        vec3 sauceShade = mix(uSauceColor, uSauceDeep, deepPool);
        diffuseColor.rgb = mix(pastaCol, sauceShade, sMask * (0.86 + uVisc * 0.13));`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float sMaskR = sauceMaskFn();
        roughnessFactor = mix(roughnessFactor, 0.08 + (1.0 - uVisc) * 0.07, sMaskR * 0.96);`
      );
  };

  return { mat, uniforms };
}

/**
 * Culinary emulsion liquid shader: rich velvety sauce body with soft wet oil sheen,
 * thin translucent meniscus edges, and subtle simmering convection ripples.
 */
function createSauceLiquidMaterial(
  sauceCol: THREE.Color,
  viscNorm: number,
  cohesion: number,
  heatNorm: number
) {
  const uniforms = {
    uSauceColor: { value: sauceCol.clone() },
    uSauceDeep: { value: sauceCol.clone().multiplyScalar(0.48) },
    uVisc: { value: viscNorm },
    uHeat: { value: heatNorm },
    uTime: { value: 0 },
  };

  const mat = new THREE.MeshPhysicalMaterial({
    color: sauceCol,
    roughness: 0.22 - cohesion * 0.08 + viscNorm * 0.06,
    metalness: 0.0,
    clearcoat: 0.55 + cohesion * 0.3,
    clearcoatRoughness: 0.14 + viscNorm * 0.1,
    reflectivity: 0.42,
    transparent: true,
    opacity: 0.94,
    side: THREE.DoubleSide,
  });

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aDepth;
        varying float vDepth;
        varying vec3 vObjPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vDepth = aDepth;
        vObjPos = position;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uSauceColor;
        uniform vec3 uSauceDeep;
        uniform float uVisc;
        uniform float uHeat;
        uniform float uTime;
        varying float vDepth;
        varying vec3 vObjPos;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float r = length(vObjPos.xz);
        float swirl = sin(vObjPos.x * 4.5 + uTime * (1.1 - uVisc * 0.6)) * cos(vObjPos.z * 4.5 - uTime * (0.9 - uVisc * 0.5));
        float simmer = sin(vObjPos.x * 16.0 + uTime * 3.8) * cos(vObjPos.z * 16.0 - uTime * 3.1) * uHeat * (1.0 - uVisc * 0.65);
        float depthFactor = clamp(vDepth * 2.2 + swirl * 0.08, 0.0, 1.0);
        vec3 bodyCol = mix(uSauceColor * 1.08, uSauceDeep, depthFactor * (0.48 + uVisc * 0.24));
        bodyCol += uSauceColor * max(0.0, simmer) * 0.09;
        diffuseColor.rgb = bodyCol;
        float edgeFade = smoothstep(0.0, 0.22, vDepth) * (1.0 - smoothstep(2.42, 2.66, r) * 0.35);
        diffuseColor.a = mix(0.32 + uVisc * 0.35, 0.96, edgeFade);`
      );
  };

  return { mat, uniforms };
}

export const PanTossVisualizer: React.FC<Props> = ({
  pasta,
  sauce,
  sim,
  tossIntensity,
  onTossIntensityChange,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [autoToss, setAutoToss] = useState(true);
  const [slowMo, setSlowMo] = useState(false);
  const [camPreset, setCamPreset] = useState<CameraPreset>('threeQuarter');
  const [hud, setHud] = useState({
    tosses: 0,
    avgCoat: 18,
    heldG: 12,
    slipCount: 0,
    regime: 'Velvety',
    phase: 'Simmering',
  });

  const controlsRef = useRef({
    autoToss: true,
    slowMo: false,
    intensity: tossIntensity,
    flickRequested: false,
    resetRequested: false,
    tossActive: false,
    tossClock: 0,
    tossCooldown: 0.7,
    tossCount: 0,
    theta: 0.42,
    phi: 0.48,
    dist: 6.3,
    dragging: false,
    lastX: 0,
    lastY: 0,
  });

  useEffect(() => {
    controlsRef.current.autoToss = autoToss;
  }, [autoToss]);

  useEffect(() => {
    controlsRef.current.slowMo = slowMo;
  }, [slowMo]);

  useEffect(() => {
    controlsRef.current.intensity = tossIntensity;
  }, [tossIntensity]);

  useEffect(() => {
    if (camPreset === 'side') {
      controlsRef.current.theta = 0.04;
      controlsRef.current.phi = 0.28;
      controlsRef.current.dist = 6.6;
    } else if (camPreset === 'threeQuarter') {
      controlsRef.current.theta = 0.42;
      controlsRef.current.phi = 0.48;
      controlsRef.current.dist = 6.3;
    } else {
      controlsRef.current.theta = 0.16;
      controlsRef.current.phi = 1.18;
      controlsRef.current.dist = 6.4;
    }
  }, [camPreset]);

  const triggerFlick = () => {
    controlsRef.current.flickRequested = true;
  };

  const triggerReset = () => {
    controlsRef.current.resetRequested = true;
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space' && document.activeElement?.tagName !== 'INPUT') {
        e.preventDefault();
        controlsRef.current.flickRequested = true;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 680;
    const height = container.clientHeight || 470;
    const dpr = Math.min(window.devicePixelRatio, 2);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x120e0b);
    scene.fog = new THREE.FogExp2(0x120e0b, 0.032);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 60);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Studio reflections for brushed copper/steel pan & glossy sauce
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.65;

    // Warm culinary kitchen lighting
    const hemi = new THREE.HemisphereLight(0xfff4e0, 0x241913, 0.9);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.2);
    keyLight.position.set(3.5, 9.5, 5.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 22;
    keyLight.shadow.camera.left = -4.5;
    keyLight.shadow.camera.right = 4.5;
    keyLight.shadow.camera.top = 4.5;
    keyLight.shadow.camera.bottom = -4.5;
    keyLight.shadow.bias = -0.0008;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xff8e5a, 0.95);
    rimLight.position.set(-6, 4.5, -4);
    scene.add(rimLight);

    const burnerLight = new THREE.PointLight(0xff6b2b, 1.35, 7);
    burnerLight.position.set(0, -0.55, 0);
    scene.add(burnerLight);

    // --- STOVETOP & GAS BURNER ---
    const stoveGroup = new THREE.Group();
    stoveGroup.position.y = -0.45;
    scene.add(stoveGroup);

    const stoveTop = new THREE.Mesh(
      new THREE.CylinderGeometry(5.6, 5.8, 0.14, 48),
      new THREE.MeshStandardMaterial({ color: 0x161210, roughness: 0.78, metalness: 0.35 })
    );
    stoveTop.position.y = -0.22;
    stoveTop.receiveShadow = true;
    stoveGroup.add(stoveTop);

    const grateMat = new THREE.MeshStandardMaterial({ color: 0x262220, roughness: 0.84, metalness: 0.55 });
    const burnerRing = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.055, 10, 42), grateMat);
    burnerRing.rotation.x = Math.PI / 2;
    stoveGroup.add(burnerRing);

    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2;
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.07, 0.07), grateMat);
      spoke.position.set(Math.cos(angle) * 1.25, 0, Math.sin(angle) * 1.25);
      spoke.rotation.y = -angle;
      stoveGroup.add(spoke);
    }

    const heatNorm = Math.max(0.15, (sauce.temperatureC - 40) / 55);
    const flameRingMat = new THREE.MeshBasicMaterial({
      color: sauce.temperatureC > 75 ? 0x4ca8ff : 0xff7b33,
      transparent: true,
      opacity: 0.35 + heatNorm * 0.45,
    });
    const flameRing = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.055, 8, 36), flameRingMat);
    flameRing.rotation.x = Math.PI / 2;
    flameRing.position.y = -0.05;
    stoveGroup.add(flameRing);

    // --- 3D SAUTÉ PAN WITH BRUSHED METAL & COPPER EXTERIOR ---
    const brushedTex = createBrushedMetalTexture();
    const panGroup = new THREE.Group();
    scene.add(panGroup);

    const lathePts: THREE.Vector2[] = [];
    lathePts.push(new THREE.Vector2(0.01, -0.09));
    lathePts.push(new THREE.Vector2(R_FLAT, -0.09));
    for (let i = 1; i <= 14; i++) {
      const t = i / 14;
      const r = R_FLAT + (R_RIM - R_FLAT) * t + 0.065;
      const y = LIP_HEIGHT * t * t - 0.05;
      lathePts.push(new THREE.Vector2(r, y));
    }
    lathePts.push(new THREE.Vector2(R_RIM + 0.045, LIP_HEIGHT + 0.025));
    lathePts.push(new THREE.Vector2(R_RIM - 0.02, LIP_HEIGHT + 0.025));
    for (let i = 13; i >= 0; i--) {
      const t = i / 14;
      const r = R_FLAT + (R_RIM - R_FLAT) * t;
      const y = LIP_HEIGHT * t * t;
      lathePts.push(new THREE.Vector2(r, y));
    }
    lathePts.push(new THREE.Vector2(0.01, 0));

    const panGeo = new THREE.LatheGeometry(lathePts, 64);
    const panMat = new THREE.MeshStandardMaterial({
      color: 0x524c47,
      roughness: 0.38,
      roughnessMap: brushedTex,
      bumpMap: brushedTex,
      bumpScale: 0.004,
      metalness: 0.88,
    });
    const panMesh = new THREE.Mesh(panGeo, panMat);
    panMesh.receiveShadow = true;
    panGroup.add(panMesh);

    const copperBandPts: THREE.Vector2[] = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const r = R_FLAT + (R_RIM - R_FLAT) * t + 0.08;
      const y = LIP_HEIGHT * t * t - 0.06;
      copperBandPts.push(new THREE.Vector2(r, y));
    }
    const copperGeo = new THREE.LatheGeometry(copperBandPts, 48);
    const copperMat = new THREE.MeshStandardMaterial({
      color: 0xd17946,
      roughness: 0.3,
      roughnessMap: brushedTex,
      metalness: 0.9,
      side: THREE.DoubleSide,
    });
    panGroup.add(new THREE.Mesh(copperGeo, copperMat));

    const handleGroup = new THREE.Group();
    handleGroup.position.set(R_RIM - 0.02, LIP_HEIGHT - 0.05, 0);
    handleGroup.rotation.z = 0.24;
    const handleMat = new THREE.MeshStandardMaterial({
      color: 0xc8bfb6,
      roughness: 0.25,
      metalness: 0.9,
    });
    const handleBar = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.145, 2.8, 16), handleMat);
    handleBar.rotation.z = -Math.PI / 2;
    handleBar.position.x = 1.4;
    handleGroup.add(handleBar);

    const gripMat = new THREE.MeshStandardMaterial({ color: 0x1a1715, roughness: 0.78, metalness: 0.1 });
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.138, 0.132, 1.55, 16), gripMat);
    grip.rotation.z = -Math.PI / 2;
    grip.position.x = 1.82;
    handleGroup.add(grip);
    panGroup.add(handleGroup);

    // --- CONTINUOUS 3D SHALLOW-WATER SAUCE SURFACE + LAUNCH WAVE SHEET + TENDRILS ---
    const sauceColor = new THREE.Color(sauce.color);
    const semolinaColor = new THREE.Color(sauce.bronzeDie ? '#e7c67c' : '#ecc460');
    const viscNorm = Math.min(1, Math.max(0, Math.log10(sim.effectiveViscosityCp / 10) / Math.log10(350)));
    const regimeLabel =
      viscNorm < 0.25
        ? 'Thin / Oily'
        : viscNorm < 0.55
        ? 'Silky Liquid'
        : viscNorm < 0.8
        ? 'Rich & Velvety'
        : 'Thick & Syrupy';

    const { mat: sauceMat, uniforms: sauceUniforms } = createSauceLiquidMaterial(
      sauceColor,
      viscNorm,
      sauce.emulsionCohesion,
      heatNorm
    );

    // 1) High-resolution polar shallow-water pool mesh inside the pan
    const RAD_SEGS = 24;
    const ANG_SEGS = 48;
    const POOL_R = R_RIM - 0.14;
    const poolVertCount = 1 + RAD_SEGS * ANG_SEGS;
    const poolPositions = new Float32Array(poolVertCount * 3);
    const poolDepths = new Float32Array(poolVertCount);
    const poolBaseX = new Float32Array(poolVertCount);
    const poolBaseZ = new Float32Array(poolVertCount);
    const poolBaseFloor = new Float32Array(poolVertCount);
    const poolH = new Float32Array(poolVertCount);
    const poolV = new Float32Array(poolVertCount);
    const poolNextH = new Float32Array(poolVertCount);

    // Center vertex = 0
    poolBaseX[0] = 0;
    poolBaseZ[0] = 0;
    poolBaseFloor[0] = 0;
    for (let ir = 1; ir <= RAD_SEGS; ir++) {
      const rFrac = ir / RAD_SEGS;
      const r = Math.pow(rFrac, 0.92) * POOL_R;
      const fl = panFloorYAt(r);
      for (let ia = 0; ia < ANG_SEGS; ia++) {
        const idx = 1 + (ir - 1) * ANG_SEGS + ia;
        const theta = (ia / ANG_SEGS) * Math.PI * 2;
        poolBaseX[idx] = Math.cos(theta) * r;
        poolBaseZ[idx] = Math.sin(theta) * r;
        poolBaseFloor[idx] = fl;
      }
    }

    const poolIndices: number[] = [];
    for (let ia = 0; ia < ANG_SEGS; ia++) {
      const nextA = (ia + 1) % ANG_SEGS;
      poolIndices.push(0, 1 + nextA, 1 + ia);
    }
    for (let ir = 1; ir < RAD_SEGS; ir++) {
      const row0 = 1 + (ir - 1) * ANG_SEGS;
      const row1 = 1 + ir * ANG_SEGS;
      for (let ia = 0; ia < ANG_SEGS; ia++) {
        const nextA = (ia + 1) % ANG_SEGS;
        const a = row0 + ia;
        const b = row0 + nextA;
        const c = row1 + ia;
        const d = row1 + nextA;
        poolIndices.push(a, b, d, a, d, c);
      }
    }

    const poolGeo = new THREE.BufferGeometry();
    poolGeo.setAttribute('position', new THREE.BufferAttribute(poolPositions, 3));
    poolGeo.setAttribute('aDepth', new THREE.BufferAttribute(poolDepths, 1));
    poolGeo.setIndex(poolIndices);
    const poolMesh = new THREE.Mesh(poolGeo, sauceMat);
    poolMesh.receiveShadow = true;
    panGroup.add(poolMesh);

    const restPoolLevel = 0.24 + viscNorm * 0.05;

    const resetPool = () => {
      poolH.fill(0);
      poolV.fill(0);
    };

    // 2) Dynamic 3D launching sauce wave-sheet (lifts off front lip during toss!)
    const SHEET_U = 22;
    const SHEET_V = 14;
    const sheetVertCount = (SHEET_U + 1) * (SHEET_V + 1);
    const sheetPos = new Float32Array(sheetVertCount * 3);
    const sheetDepth = new Float32Array(sheetVertCount);
    const sheetIdx: number[] = [];
    for (let iv = 0; iv < SHEET_V; iv++) {
      for (let iu = 0; iu < SHEET_U; iu++) {
        const a = iv * (SHEET_U + 1) + iu;
        const b = a + 1;
        const c = a + (SHEET_U + 1);
        const d = c + 1;
        sheetIdx.push(a, c, b, b, c, d);
      }
    }
    const sheetGeo = new THREE.BufferGeometry();
    sheetGeo.setAttribute('position', new THREE.BufferAttribute(sheetPos, 3));
    sheetGeo.setAttribute('aDepth', new THREE.BufferAttribute(sheetDepth, 1));
    sheetGeo.setIndex(sheetIdx);
    const sheetMesh = new THREE.Mesh(sheetGeo, sauceMat);
    sheetMesh.visible = false;
    scene.add(sheetMesh);

    // 3) Smooth viscous sauce bridges (pasta-to-pasta AND pasta-to-pool)
    const MAX_TENDRILS = 18;
    const TENDRIL_SEGS = 10;
    const TENDRIL_RAD = 7;
    const tendrilMeshes: { mesh: THREE.Mesh; geo: THREE.BufferGeometry; pos: Float32Array }[] = [];
    for (let t = 0; t < MAX_TENDRILS; t++) {
      const vCount = (TENDRIL_SEGS + 1) * (TENDRIL_RAD + 1);
      const pos = new Float32Array(vCount * 3);
      const dep = new Float32Array(vCount);
      dep.fill(0.32);
      const idx: number[] = [];
      for (let s = 0; s < TENDRIL_SEGS; s++) {
        for (let r = 0; r < TENDRIL_RAD; r++) {
          const a = s * (TENDRIL_RAD + 1) + r;
          const b = a + 1;
          const c = a + (TENDRIL_RAD + 1);
          const d = c + 1;
          idx.push(a, c, b, b, c, d);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('aDepth', new THREE.BufferAttribute(dep, 1));
      geo.setIndex(idx);
      const mesh = new THREE.Mesh(geo, sauceMat);
      mesh.visible = false;
      scene.add(mesh);
      tendrilMeshes.push({ mesh, geo, pos });
    }

    // --- 3D PROCEDURAL THICK PASTA PIECES ---
    const basePastaGeo = createPastaGeometry(pasta.id);
    basePastaGeo.computeBoundingSphere();
    const rawRadius = basePastaGeo.boundingSphere?.radius || 1.2;
    const targetScale =
      pasta.category === 'Long Strands' || pasta.category === 'Ribbons & Sheets'
        ? 0.44 / rawRadius
        : 0.42 / rawRadius;
    basePastaGeo.scale(targetScale, targetScale, targetScale);
    basePastaGeo.computeBoundingSphere();
    const pieceRadius = Math.max(0.24, Math.min(0.4, (basePastaGeo.boundingSphere?.radius || 0.34) * 0.8));

    const pieceCount = pasta.category === 'Long Strands' ? 14 : 18;
    const bodies: PastaBody[] = [];

    // Physics-driven equilibrium cling capacity & airborne slip rate
    const totalClingNorm = Math.min(1, Math.max(0.16, sim.tossBreakdown.totalG / 88));
    const bronzeGrip = sauce.bronzeDie ? 1.18 : 0.66;
    const creviceGrip = 0.38 + pasta.creviceIndex * 0.42 + pasta.cavityVolume * 0.28;
    const maxCling = Math.min(
      1.0,
      Math.max(0.2, totalClingNorm * (0.76 + 0.24 * sauce.emulsionCohesion) * (sauce.bronzeDie ? 1.05 : 0.84))
    );
    const slipRate = Math.max(
      0.015,
      (1.05 - viscNorm * 0.72) * (1.25 - sauce.emulsionCohesion * 0.55) / (bronzeGrip * creviceGrip) * 0.36
    );

    // Sample real 3D surface vertices on basePastaGeo (biased toward ridges/crevices/bores) for 3D clinging sauce beads
    const BEADS_PER_PIECE = 10;
    const beadAnchors: ClingBeadAnchor[] = [];
    {
      const posAttr = basePastaGeo.attributes.position as THREE.BufferAttribute;
      const normAttr = basePastaGeo.attributes.normal as THREE.BufferAttribute;
      const crevAttr = basePastaGeo.attributes.crevice as THREE.BufferAttribute | undefined;
      const vCount = posAttr.count;
      const upVec = new THREE.Vector3(0, 1, 0);
      const pTmp = new THREE.Vector3();
      const nTmp = new THREE.Vector3();
      let attempts = 0;
      while (beadAnchors.length < BEADS_PER_PIECE && attempts < 800) {
        attempts++;
        const idx = Math.floor(((attempts * 7919 + 131) % vCount));
        const c = crevAttr ? crevAttr.getX(idx) : 0.35;
        if (Math.random() > c * 0.92 + 0.22) continue;
        pTmp.fromBufferAttribute(posAttr, idx);
        nTmp.fromBufferAttribute(normAttr, idx).normalize();
        // Avoid clumping two anchors right on top of each other
        let tooClose = false;
        for (const a of beadAnchors) {
          if (a.localPos.distanceToSquared(pTmp) < 0.018) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;
        const q = new THREE.Quaternion().setFromUnitVectors(upVec, nTmp);
        beadAnchors.push({
          localPos: pTmp.clone().addScaledVector(nTmp, 0.012),
          localQuat: q,
          crevice: c,
          baseScale: 0.72 + Math.random() * 0.55,
        });
      }
    }

    const clingBeadGeo = new THREE.SphereGeometry(0.044, 10, 8);
    const clingBeadMat = new THREE.MeshPhysicalMaterial({
      color: sauceColor,
      roughness: 0.09 + viscNorm * 0.05,
      metalness: 0.0,
      clearcoat: 0.94,
      clearcoatRoughness: 0.08,
      reflectivity: 0.6,
      transparent: true,
      opacity: 0.95,
    });
    const clingBeadInst = new THREE.InstancedMesh(
      clingBeadGeo,
      clingBeadMat,
      Math.max(1, pieceCount * beadAnchors.length)
    );
    scene.add(clingBeadInst);

    // Airborne slip / runoff sauce droplets falling off slippery pasta back into the pan
    const MAX_RUNOFF = 42;
    const runoffGeo = new THREE.SphereGeometry(0.032, 8, 6);
    const runoffInst = new THREE.InstancedMesh(runoffGeo, clingBeadMat, MAX_RUNOFF);
    scene.add(runoffInst);
    const runoffDrops: RunoffDroplet[] = Array.from({ length: MAX_RUNOFF }, () => ({
      active: false,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      scale: 1,
    }));
    let totalSlipDrops = 0;

    const spawnBodies = () => {
      for (const b of bodies) {
        scene.remove(b.mesh);
        (b.mesh.material as THREE.Material).dispose();
      }
      bodies.length = 0;
      totalSlipDrops = 0;
      for (const d of runoffDrops) d.active = false;
      for (let i = 0; i < pieceCount; i++) {
        const { mat, uniforms } = createSauceCoatedPastaMaterial(
          semolinaColor,
          sauceColor,
          sauce.bronzeDie,
          viscNorm,
          i * 3.17 + 1.2
        );
        const initCoat = Math.min(maxCling, 0.24 * maxCling + Math.random() * 0.08);
        uniforms.uCoat.value = initCoat;
        const mesh = new THREE.Mesh(basePastaGeo, mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const angle = (i / pieceCount) * Math.PI * 2 + Math.random() * 0.35;
        const rad = 0.25 + Math.random() * 1.15;
        const pos = new THREE.Vector3(
          Math.cos(angle) * rad - 0.1,
          0.32 + Math.random() * 0.28,
          Math.sin(angle) * rad
        );
        const quat = new THREE.Quaternion().setFromEuler(
          new THREE.Euler(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI)
        );
        mesh.position.copy(pos);
        mesh.quaternion.copy(quat);
        scene.add(mesh);
        bodies.push({
          mesh,
          uniforms,
          pos,
          vel: new THREE.Vector3(),
          quat,
          angVel: new THREE.Vector3(),
          radius: pieceRadius,
          coating: initCoat,
          inPan: true,
        });
      }
      controlsRef.current.tossCount = 0;
    };
    spawnBodies();

    // --- SOLID MODIFIER BITS (ONLY WHEN ACTIVE) ---
    const activeMods = SAUCE_MODIFIERS.filter((m) => (sauce.modifiers[m.id] ?? 0) > 0.05);
    const solidCount = activeMods.length > 0 ? 52 : 0;
    const solidGeo = new THREE.OctahedronGeometry(0.05, 0);
    const solidMat = new THREE.MeshStandardMaterial({ roughness: 0.52, metalness: 0.05 });
    const solidInst = new THREE.InstancedMesh(solidGeo, solidMat, Math.max(1, solidCount));
    solidInst.visible = solidCount > 0;
    scene.add(solidInst);

    const solidBits: SolidBit[] = [];
    const spawnSolids = () => {
      solidBits.length = 0;
      for (let i = 0; i < solidCount; i++) {
        const mod = activeMods[i % activeMods.length];
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * 1.45;
        const isLeaf = mod.id === 'basil' || mod.id === 'parsley' || mod.id === 'chili';
        const heavy = mod.sizeMm > 4;
        const sc = heavy
          ? new THREE.Vector3(1.5, 1.15, 1.35)
          : isLeaf
          ? new THREE.Vector3(1.6, 0.25, 1.1)
          : new THREE.Vector3(0.75, 0.75, 0.75);
        solidBits.push({
          pos: new THREE.Vector3(Math.cos(a) * r, 0.24 + Math.random() * 0.14, Math.sin(a) * r),
          vel: new THREE.Vector3(),
          rot: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
          scale: sc,
          heavy,
          attachedTo: -1,
          localOffset: new THREE.Vector3(),
          clingTimer: 0,
        });
        solidInst.setColorAt(i, new THREE.Color(mod.color));
      }
      if (solidInst.instanceColor) solidInst.instanceColor.needsUpdate = true;
    };
    spawnSolids();

    // --- RISING STEAM WISPS ---
    const steamCount = 14;
    const steamGeo = new THREE.SphereGeometry(0.24, 8, 8);
    const steamMat = new THREE.MeshBasicMaterial({
      color: 0xf5efe6,
      transparent: true,
      opacity: 0.035,
      depthWrite: false,
    });
    const steamInst = new THREE.InstancedMesh(steamGeo, steamMat, steamCount);
    scene.add(steamInst);
    const steamPuffs: SteamPuff[] = Array.from({ length: steamCount }, () => ({
      pos: new THREE.Vector3((Math.random() - 0.5) * 2.2, 0.3 + Math.random() * 2.5, (Math.random() - 0.5) * 2.2),
      vel: new THREE.Vector3((Math.random() - 0.5) * 0.16, 0.4 + Math.random() * 0.28, (Math.random() - 0.5) * 0.16),
      age: Math.random() * 2.4,
      maxAge: 2.4 + Math.random() * 1.4,
      scale: 0.6 + Math.random() * 0.8,
    }));

    const panPos = new THREE.Vector3(0, 0, 0);
    const prevPanPos = new THREE.Vector3(0, 0, 0);
    const panVel = new THREE.Vector3(0, 0, 0);
    const prevPanVel = new THREE.Vector3(0, 0, 0);
    const panAccel = new THREE.Vector3(0, 0, 0);
    let panPitch = 0;
    let prevPanPitch = 0;
    let panPitchVel = 0;
    let phaseLabel = 'Simmering';
    let waveSheetLife = 0;
    let waveSheetPower = 0;

    const dummy = new THREE.Object3D();
    const tmpLocal = new THREE.Vector3();
    const tmpWorld = new THREE.Vector3();
    const tmpQuat = new THREE.Quaternion();
    const tmpInvQuat = new THREE.Quaternion();
    const tmpDeltaQ = new THREE.Quaternion();
    const tmpAxis = new THREE.Vector3();
    const clock = new THREE.Clock();
    let hudFrame = 0;
    let animId = 0;

    const clingHoldTimeBase =
      (1.6 + viscNorm * 5.2) *
      (0.55 + pasta.creviceIndex * 0.65 + pasta.cavityVolume * 0.35) *
      (sauce.bronzeDie ? 1.25 : 0.82);
    const coatRate = 0.095 / Math.max(8, sim.tossSaturationTimeS);

    // Helper to stamp a ripple into the polar shallow-water grid at pan-local (lx, lz)
    const stampPoolRipple = (lx: number, lz: number, strength: number) => {
      const r = Math.hypot(lx, lz);
      if (r > POOL_R) return;
      const ir = Math.min(RAD_SEGS, Math.max(0, Math.round((r / POOL_R) * RAD_SEGS)));
      if (ir === 0) {
        poolV[0] += strength;
        return;
      }
      let a = Math.atan2(lz, lx);
      if (a < 0) a += Math.PI * 2;
      const ia = Math.floor((a / (Math.PI * 2)) * ANG_SEGS) % ANG_SEGS;
      const idx = 1 + (ir - 1) * ANG_SEGS + ia;
      poolV[idx] += strength;
      // Spread slightly to immediate neighbors for smooth wavelets
      const iaL = (ia - 1 + ANG_SEGS) % ANG_SEGS;
      const iaR = (ia + 1) % ANG_SEGS;
      poolV[1 + (ir - 1) * ANG_SEGS + iaL] += strength * 0.45;
      poolV[1 + (ir - 1) * ANG_SEGS + iaR] += strength * 0.45;
    };

    const animate = () => {
      animId = requestAnimationFrame(animate);
      const rawDt = Math.min(0.033, clock.getDelta());
      const dt = rawDt * (controlsRef.current.slowMo ? 0.28 : 0.62);
      const ctrl = controlsRef.current;
      const tSim = clock.elapsedTime;
      sauceUniforms.uTime.value = tSim;

      if (ctrl.resetRequested) {
        ctrl.resetRequested = false;
        spawnBodies();
        spawnSolids();
        resetPool();
        waveSheetLife = 0;
      }

      // --- 1. SMOOTH 4-PHASE CHEF SAUTÉ PAN KINEMATICS ---
      const tossDuration = 1.1;
      if (ctrl.flickRequested && !ctrl.tossActive) {
        ctrl.flickRequested = false;
        ctrl.tossActive = true;
        ctrl.tossClock = 0;
        ctrl.tossCount += 1;
      } else if (ctrl.autoToss && !ctrl.tossActive) {
        ctrl.tossCooldown -= dt;
        if (ctrl.tossCooldown <= 0) {
          ctrl.tossActive = true;
          ctrl.tossClock = 0;
          ctrl.tossCount += 1;
          ctrl.tossCooldown = 1.6 - ctrl.intensity * 0.45;
        }
      }

      prevPanPos.copy(panPos);
      prevPanVel.copy(panVel);
      prevPanPitch = panPitch;

      if (ctrl.tossActive) {
        const prevU = ctrl.tossClock / tossDuration;
        ctrl.tossClock += dt;
        const u = Math.min(1, ctrl.tossClock / tossDuration);
        const amp = 0.52 + ctrl.intensity * 0.55;

        let tx = 0;
        let ty = 0;
        let tp = 0;
        if (u < 0.36) {
          phaseLabel = 'Forward Slide';
          const k = u / 0.36;
          const ease = Math.sin(k * Math.PI * 0.5);
          tx = -0.92 * amp * ease;
          ty = -0.15 * amp * ease;
          tp = 0.14 * amp * ease;
          for (const b of bodies) {
            if (b.inPan) b.vel.x -= 1.35 * amp * dt;
          }
        } else if (u < 0.64) {
          phaseLabel = 'Wrist Snap';
          const k = (u - 0.36) / 0.28;
          const snap = Math.sin(k * Math.PI * 0.5);
          tx = (-0.92 + 1.42 * snap) * amp;
          ty = (-0.15 + 0.62 * Math.sin(k * Math.PI)) * amp;
          tp = (0.14 - 0.38 * snap) * amp;
        } else {
          phaseLabel = 'Catch & Coat';
          const k = (u - 0.64) / 0.36;
          const settle = 1 - Math.pow(1 - k, 2.2);
          tx = 0.5 * amp * (1 - settle);
          ty = -0.09 * amp * Math.sin(k * Math.PI);
          tp = -0.24 * amp * (1 - settle);
        }

        panPos.set(tx, ty, 0);
        panPitch = tp;

        // Controlled sauté wave launch: curves UP and BACK toward center of pan, gentle half-flip!
        if (prevU < 0.44 && u >= 0.44) {
          const launchPower = 2.95 + ctrl.intensity * 2.15;
          waveSheetLife = 1.0;
          waveSheetPower = 0.55 + ctrl.intensity * 0.55;

          for (const b of bodies) {
            const relX = b.pos.x - panPos.x;
            const frontBias = Math.max(0, Math.min(1, (-relX + 1.4) / 2.8));
            // Arc upward and gently BACK toward pan center (x ~ 0.15)
            b.vel.y = Math.max(b.vel.y, 0) + launchPower * (0.72 + frontBias * 0.42) * (0.92 + Math.random() * 0.16);
            const inwardX = (0.15 - relX) * 0.85;
            b.vel.x = inwardX + (0.45 + frontBias * 0.9) * (0.55 + ctrl.intensity * 0.38);
            b.vel.z = -b.pos.z * 0.35 + (Math.random() - 0.5) * 0.55;

            // Calm, authentic sauté flip (~1.3 to 2.4 rad/s, never helicopter spinning!)
            b.angVel.set(
              (Math.random() - 0.5) * 0.9,
              (Math.random() - 0.5) * 0.7,
              -(1.25 + frontBias * 1.15 + Math.random() * 0.45)
            );
            b.inPan = false;
          }
          for (const s of solidBits) {
            if (s.attachedTo !== -1) continue;
            const relX = s.pos.x - panPos.x;
            const frontBias = Math.max(0, Math.min(1, (-relX + 1.4) / 2.8));
            s.vel.y = launchPower * (0.68 + frontBias * 0.42);
            s.vel.x = (0.15 - relX) * 0.8 + 0.55 * frontBias;
            s.vel.z = -s.pos.z * 0.3 + (Math.random() - 0.5) * 0.5;
          }
        }

        if (u >= 1) {
          ctrl.tossActive = false;
          panPos.set(0, 0, 0);
          panPitch = 0;
          phaseLabel = 'Simmering';
        }
      } else {
        phaseLabel = 'Simmering';
        panPos.lerp(new THREE.Vector3(0, 0, 0), Math.min(1, dt * 6));
        panPitch *= Math.max(0, 1 - dt * 6);
      }

      if (dt > 1e-4) {
        panVel.copy(panPos).sub(prevPanPos).divideScalar(dt);
        panAccel.copy(panVel).sub(prevPanVel).divideScalar(dt).clampLength(0, 26);
        panPitchVel = (panPitch - prevPanPitch) / dt;
      }

      panGroup.position.copy(panPos);
      panGroup.rotation.z = panPitch;

      tmpQuat.setFromAxisAngle(new THREE.Vector3(0, 0, 1), panPitch);
      tmpInvQuat.copy(tmpQuat).invert();

      // --- 2. 3D RIGID-BODY PASTA PHYSICS (CONTAINED INSIDE PAN, CALM TUMBLING) ---
      const gravity = -9.6;
      let coatSum = 0;
      const MAX_ANG_SPEED = 2.9;

      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        b.vel.y += gravity * dt;
        // Viscous air/sauce drag
        b.vel.multiplyScalar(1 - (b.inPan ? 0.8 + viscNorm * 1.4 : 0.16) * dt);
        b.pos.addScaledVector(b.vel, dt);

        // Clamp angular speed & apply viscous rotational damping
        const angSpeed = b.angVel.length();
        if (angSpeed > MAX_ANG_SPEED) {
          b.angVel.multiplyScalar(MAX_ANG_SPEED / angSpeed);
        }
        const clampedSpeed = b.angVel.length();
        if (clampedSpeed > 1e-4) {
          tmpAxis.copy(b.angVel).divideScalar(clampedSpeed);
          tmpDeltaQ.setFromAxisAngle(tmpAxis, clampedSpeed * dt);
          b.quat.premultiply(tmpDeltaQ).normalize();
        }
        const rotDamp = b.inPan ? 4.2 + viscNorm * 5.8 : 1.15;
        b.angVel.multiplyScalar(Math.max(0, 1 - rotDamp * dt));

        // Transform into pan-local coordinates for exact containment
        tmpLocal.copy(b.pos).sub(panPos).applyQuaternion(tmpInvQuat);
        const r = Math.hypot(tmpLocal.x, tmpLocal.z);
        const maxR = R_RIM - b.radius * 0.78;

        // ALL-HEIGHT smooth curved sauté containment: nothing ever falls outside the pan!
        if (r > maxR) {
          const invR = 1 / Math.max(1e-4, r);
          const nxLocal = tmpLocal.x * invR;
          const nzLocal = tmpLocal.z * invR;
          tmpLocal.x = nxLocal * maxR;
          tmpLocal.z = nzLocal * maxR;
          b.pos.copy(tmpLocal).applyQuaternion(tmpQuat).add(panPos);

          // Deflect outward radial velocity smoothly inward along the curved rim
          const vOut = b.vel.x * nxLocal + b.vel.z * nzLocal;
          if (vOut > 0) {
            b.vel.x -= nxLocal * vOut * 1.32;
            b.vel.z -= nzLocal * vOut * 1.32;
            if (tmpLocal.y < LIP_HEIGHT + 0.35) {
              b.vel.y = Math.max(b.vel.y, 0.75 + vOut * 0.25);
            }
          }
        }

        const rClamped = Math.min(r, maxR);
        const floorY = panFloorYAt(rClamped) + b.radius * 0.72;
        const wasInPan = b.inPan;

        if (tmpLocal.y <= floorY) {
          b.inPan = true;
          const impactSpeed = -b.vel.y;
          tmpLocal.y = floorY;
          b.pos.copy(tmpLocal).applyQuaternion(tmpQuat).add(panPos);

          const nWorld = panNormalAt(tmpLocal.x, tmpLocal.z).applyQuaternion(tmpQuat);
          const surfVel = panVel.clone();
          surfVel.y += panPitchVel * tmpLocal.x;
          const relVel = b.vel.clone().sub(surfVel);
          const vn = relVel.dot(nWorld);
          if (vn < 0) {
            const restitution = 0.08;
            relVel.addScaledVector(nWorld, -(1 + restitution) * vn);
            const tangent = relVel.clone().addScaledVector(nWorld, -relVel.dot(nWorld));
            relVel.addScaledVector(tangent, -Math.min(0.82, dt * (10 + viscNorm * 10)));
            b.vel.copy(relVel).add(surfVel);
            // Gentle rolling torque only (no wild spin)
            b.angVel.z -= tangent.x * 0.22;
            b.angVel.x += tangent.z * 0.22;
          }

          // Stamp splash/ripple into the shallow-water sauce pool!
          if (!wasInPan && impactSpeed > 0.6) {
            stampPoolRipple(tmpLocal.x, tmpLocal.z, -Math.min(2.6, impactSpeed * 0.42));
          } else if (relVel.length() > 0.35) {
            stampPoolRipple(tmpLocal.x, tmpLocal.z, -0.18 * (1 - viscNorm * 0.45));
          }

          // Dipping in the pan sauce pool coats pasta toward physics-driven maxCling
          const pickupSpeed = coatRate * (1.8 + ctrl.intensity * 1.4) * (1.1 + bronzeGrip * 0.45) * 28;
          b.coating = Math.min(maxCling, b.coating + (maxCling - b.coating + 0.08) * pickupSpeed * dt);
        } else {
          b.inPan = false;
          // When airborne through the tossing wave, sauce envelops pasta; when too slippery/thin, excess drains off!
          if (waveSheetLife > 0.25 && b.pos.y < 1.35) {
            const waveCoat = coatRate * (1.5 + ctrl.intensity) * 20;
            b.coating = Math.min(maxCling, b.coating + (maxCling - b.coating + 0.04) * waveCoat * dt);
          }
          if (b.coating > 0.14) {
            const drainAmt = slipRate * b.coating * dt * (0.45 + 0.55 * (1 - b.coating / Math.max(0.25, maxCling) * 0.4));
            b.coating = Math.max(0.12 * maxCling, b.coating - drainAmt * 0.22);
            // Spawn visible falling runoff droplets when sauce slips off airborne pasta
            if (Math.random() < slipRate * dt * 4.8) {
              for (let di = 0; di < MAX_RUNOFF; di++) {
                const drop = runoffDrops[di];
                if (!drop.active) {
                  drop.active = true;
                  drop.pos.set(
                    b.pos.x + (Math.random() - 0.5) * b.radius * 0.9,
                    b.pos.y - b.radius * 0.45,
                    b.pos.z + (Math.random() - 0.5) * b.radius * 0.9
                  );
                  drop.vel.set(
                    b.vel.x * 0.45 + (Math.random() - 0.5) * 0.35,
                    Math.min(-0.3, b.vel.y * 0.3 - 0.5),
                    b.vel.z * 0.45 + (Math.random() - 0.5) * 0.35
                  );
                  drop.scale = 0.7 + (1 - viscNorm * 0.35) * 0.65;
                  totalSlipDrops += 1;
                  break;
                }
              }
            }
          }
        }

        coatSum += b.coating;
      }

      // Pasta-to-pasta soft collisions + viscous sauce cohesion (sauced pasta sticks & tumbles together!)
      const minDist = pieceRadius * 1.65;
      const cohesionDist = pieceRadius * 2.35;
      for (let i = 0; i < bodies.length; i++) {
        for (let j = i + 1; j < bodies.length; j++) {
          const a = bodies[i];
          const b = bodies[j];
          const dx = b.pos.x - a.pos.x;
          const dy = b.pos.y - a.pos.y;
          const dz = b.pos.z - a.pos.z;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 > 1e-5 && d2 < minDist * minDist) {
            const d = Math.sqrt(d2);
            const overlap = (minDist - d) * 0.34;
            const nx = dx / d;
            const ny = dy / d;
            const nz = dz / d;
            a.pos.x -= nx * overlap;
            a.pos.y -= ny * overlap;
            a.pos.z -= nz * overlap;
            b.pos.x += nx * overlap;
            b.pos.y += ny * overlap;
            b.pos.z += nz * overlap;
            a.vel.x -= nx * overlap * 2.1;
            a.vel.y -= ny * overlap * 2.1;
            a.vel.z -= nz * overlap * 2.1;
            b.vel.x += nx * overlap * 2.1;
            b.vel.y += ny * overlap * 2.1;
            b.vel.z += nz * overlap * 2.1;
            // Transfer clinging sauce evenly on contact
            const diff = (a.coating - b.coating) * 0.24;
            a.coating -= diff * 0.5;
            b.coating += diff * 0.5;
          } else if (d2 >= minDist * minDist && d2 < cohesionDist * cohesionDist) {
            // Viscous liquid-bridge damping & mild cohesion between sauced pieces
            const pairCoat = (a.coating + b.coating) * 0.5;
            const sticky = pairCoat * (0.25 + viscNorm * 0.75) * sauce.emulsionCohesion;
            if (sticky > 0.14) {
              const damp = Math.min(0.28, sticky * dt * 2.4);
              const dvx = (b.vel.x - a.vel.x) * damp;
              const dvy = (b.vel.y - a.vel.y) * damp;
              const dvz = (b.vel.z - a.vel.z) * damp;
              a.vel.x += dvx;
              a.vel.y += dvy;
              a.vel.z += dvz;
              b.vel.x -= dvx;
              b.vel.y -= dvy;
              b.vel.z -= dvz;
            }
          }
        }
      }

      const avgCoatFrac = coatSum / Math.max(1, bodies.length);

      // Update pasta transforms, shader uniforms, and 3D clinging sauce beads on every pasta piece
      let beadIdx = 0;
      for (let bi = 0; bi < bodies.length; bi++) {
        const b = bodies[bi];
        b.mesh.position.copy(b.pos);
        b.mesh.quaternion.copy(b.quat);
        b.uniforms.uCoat.value = b.coating;

        for (let ai = 0; ai < beadAnchors.length; ai++) {
          const anc = beadAnchors[ai];
          // Threshold: crevices hold beads immediately, smooth faces need higher coating
          const localCling = Math.max(0, b.coating * 1.35 + anc.crevice * 0.45 - 0.34);
          if (localCling <= 0.03) {
            dummy.scale.set(0, 0, 0);
            dummy.updateMatrix();
            clingBeadInst.setMatrixAt(beadIdx++, dummy.matrix);
            continue;
          }
          tmpWorld.copy(anc.localPos).applyQuaternion(b.quat).add(b.pos);
          dummy.position.copy(tmpWorld);
          dummy.quaternion.copy(b.quat).multiply(anc.localQuat);
          const s = anc.baseScale * Math.min(1.35, localCling) * (0.58 + viscNorm * 0.62);
          // Flattened glossy meniscus pooling inside ridges & grooves
          dummy.scale.set(s * (1.15 + anc.crevice * 0.55), s * (0.38 + viscNorm * 0.25), s * (1.15 + anc.crevice * 0.55));
          dummy.updateMatrix();
          clingBeadInst.setMatrixAt(beadIdx++, dummy.matrix);
        }
      }
      clingBeadInst.instanceMatrix.needsUpdate = true;

      // --- 3. 2D POLAR SHALLOW-WATER SAUCE WAVE SOLVER ---
      // Thin sauces have faster, livelier waves; thick sauces have slow, heavy, heavily damped waves
      const cWave = 14.5 - viscNorm * 9.2;
      const waveDamp = 1.65 + viscNorm * 4.4;
      const sloshForceX = -panAccel.x * (0.042 - viscNorm * 0.014) - Math.sin(panPitch) * (1.35 - viscNorm * 0.45);
      const subSteps = 2;
      const subDt = dt / subSteps;

      for (let step = 0; step < subSteps; step++) {
        // Center node (0): average of inner ring (ir = 1)
        let ring1Sum = 0;
        for (let ia = 0; ia < ANG_SEGS; ia++) ring1Sum += poolH[1 + ia];
        const lap0 = ring1Sum / ANG_SEGS - poolH[0];
        poolV[0] = (poolV[0] + lap0 * cWave * subDt) * Math.max(0, 1 - waveDamp * subDt);
        poolNextH[0] = Math.max(-0.18, Math.min(0.42, poolH[0] + poolV[0] * subDt));

        for (let ir = 1; ir <= RAD_SEGS; ir++) {
          const row = 1 + (ir - 1) * ANG_SEGS;
          const rowIn = ir === 1 ? -1 : 1 + (ir - 2) * ANG_SEGS;
          const rowOut = ir === RAD_SEGS ? -1 : 1 + ir * ANG_SEGS;
          const rNorm = ir / RAD_SEGS;

          for (let ia = 0; ia < ANG_SEGS; ia++) {
            const idx = row + ia;
            const iaL = (ia - 1 + ANG_SEGS) % ANG_SEGS;
            const iaR = (ia + 1) % ANG_SEGS;
            const hC = poolH[idx];
            const hIn = rowIn === -1 ? poolH[0] : poolH[rowIn + ia];
            const hOut = rowOut === -1 ? hC : poolH[rowOut + ia];
            const hL = poolH[row + iaL];
            const hR = poolH[row + iaR];

            const lap = (hIn + hOut + hL + hR) * 0.25 - hC;
            // Sloshing tilt drive proportional to x position inside pan
            const sloshDrive = sloshForceX * (poolBaseX[idx] / POOL_R) * (0.4 + 0.6 * rNorm);
            // Subtle simmering micro-undulation
            const simmerDrive =
              Math.sin(poolBaseX[idx] * 3.8 + tSim * 3.6) *
              Math.cos(poolBaseZ[idx] * 3.8 - tSim * 2.9) *
              0.08 *
              heatNorm *
              (1 - viscNorm * 0.7);

            poolV[idx] =
              (poolV[idx] + (lap * cWave + sloshDrive + simmerDrive) * subDt) *
              Math.max(0, 1 - waveDamp * subDt);
            // Soft restoring force so average level stays conserved
            poolV[idx] -= hC * (0.65 + viscNorm * 0.5) * subDt;
            poolNextH[idx] = Math.max(-0.19, Math.min(0.58, hC + poolV[idx] * subDt));
          }
        }
        poolH.set(poolNextH);
      }

      // Mass-conserving pan pool: as sauce visibly clings to the pasta, the free pool in the pan drops!
      const currentPoolLevel = Math.max(0.08, restPoolLevel * (1 - avgCoatFrac * 0.52));

      // Write pool mesh vertices hugging the pan curvature
      const pPosAttr = poolGeo.attributes.position as THREE.BufferAttribute;
      const pDepAttr = poolGeo.attributes.aDepth as THREE.BufferAttribute;
      for (let i = 0; i < poolVertCount; i++) {
        const bx = poolBaseX[i];
        const bz = poolBaseZ[i];
        const fl = poolBaseFloor[i];
        const surfY = Math.max(fl + 0.012, currentPoolLevel + poolH[i]);
        const depth = Math.max(0, surfY - fl);
        poolPositions[i * 3] = bx;
        poolPositions[i * 3 + 1] = surfY;
        poolPositions[i * 3 + 2] = bz;
        poolDepths[i] = depth;
      }
      pPosAttr.needsUpdate = true;
      pDepAttr.needsUpdate = true;
      poolGeo.computeVertexNormals();

      // --- 4. DYNAMIC 3D LAUNCHING SAUCE WAVE SHEET (DURING TOSS) ---
      if (waveSheetLife > 0.005) {
        waveSheetLife = Math.max(0, waveSheetLife - dt * (1.28 - viscNorm * 0.28));
        const p = 1 - waveSheetLife; // 0 -> 1 over arc
        const arch = Math.sin(p * Math.PI);
        const sheetHeight = (0.75 + waveSheetPower * 0.85) * arch;
        sheetMesh.visible = arch > 0.04;
        if (sheetMesh.visible) {
          const sPosAttr = sheetGeo.attributes.position as THREE.BufferAttribute;
          const sDepAttr = sheetGeo.attributes.aDepth as THREE.BufferAttribute;
          for (let iv = 0; iv <= SHEET_V; iv++) {
            const v = iv / SHEET_V; // 0 = base near front lip, 1 = curling crest
            for (let iu = 0; iu <= SHEET_U; iu++) {
              const u = iu / SHEET_U; // 0..1 across width (Z)
              const idx = iv * (SHEET_U + 1) + iu;
              const zNorm = (u - 0.5) * 2; // -1..1
              const widthEnv = Math.sqrt(Math.max(0, 1 - zNorm * zNorm * 0.85));
              const z = zNorm * 1.48 * (1 - v * 0.16);
              // Curls from front lip (-X) up and back over the pan (+X)
              const curlAngle = v * Math.PI * (0.68 + p * 0.35);
              const x = panPos.x - 1.55 + p * 1.05 + Math.sin(curlAngle) * (0.65 + v * 0.72) + (1 - widthEnv) * 0.35;
              const ripple = Math.sin(u * Math.PI * 5 + tSim * 7) * 0.06 * (1 - viscNorm * 0.65) * v;
              const y =
                panPos.y +
                restPoolLevel +
                Math.sin(v * Math.PI * 0.82) * sheetHeight * widthEnv +
                ripple;
              sheetPos[idx * 3] = x;
              sheetPos[idx * 3 + 1] = Math.max(panPos.y + 0.12, y);
              sheetPos[idx * 3 + 2] = z;
              sheetDepth[idx] = Math.max(0.02, (0.34 + viscNorm * 0.28) * widthEnv * arch * (1 - v * 0.45));
            }
          }
          sPosAttr.needsUpdate = true;
          sDepAttr.needsUpdate = true;
          sheetGeo.computeVertexNormals();
        }
      } else {
        sheetMesh.visible = false;
      }

      // --- 5. CONTINUOUS VISCOUS SAUCE BRIDGES (PASTA-TO-PASTA & PASTA-TO-POOL) ---
      const maxTendrilLen = 0.95 + viscNorm * 1.45;
      const baseTendrilR = 0.036 + viscNorm * 0.042;
      let tIdx = 0;

      const writeBridgeMesh = (
        tm: { mesh: THREE.Mesh; geo: THREE.BufferGeometry; pos: Float32Array },
        ax: number,
        ay: number,
        az: number,
        mx: number,
        my: number,
        mz: number,
        bx: number,
        by: number,
        bz: number,
        stretch: number,
        radiusScale: number
      ) => {
        tm.mesh.visible = true;
        // Compute perpendicular basis for tubular cross-section
        let dx = bx - ax;
        let dy = by - ay;
        let dz = bz - az;
        const len = Math.hypot(dx, dy, dz) || 1;
        dx /= len;
        dy /= len;
        dz /= len;
        // Pick helper axis not parallel to d
        const ux = Math.abs(dy) < 0.9 ? 0 : 1;
        const uy = Math.abs(dy) < 0.9 ? 1 : 0;
        const uz = 0;
        let px = dy * uz - dz * uy;
        let py = dz * ux - dx * uz;
        let pz = dx * uy - dy * ux;
        const plen = Math.hypot(px, py, pz) || 1;
        px /= plen;
        py /= plen;
        pz /= plen;
        const qx = dy * pz - dz * py;
        const qy = dz * px - dx * pz;
        const qz = dx * py - dy * px;

        for (let s = 0; s <= TENDRIL_SEGS; s++) {
          const frac = s / TENDRIL_SEGS;
          const inv = 1 - frac;
          const cx = inv * inv * ax + 2 * inv * frac * mx + frac * frac * bx;
          const cy = inv * inv * ay + 2 * inv * frac * my + frac * frac * by;
          const cz = inv * inv * az + 2 * inv * frac * mz + frac * frac * bz;
          const neck = 0.24 + 0.76 * Math.pow(Math.abs(frac - 0.5) * 2, 1.45);
          const rad = baseTendrilR * radiusScale * neck * Math.max(0.22, 1 - stretch * 0.62);
          for (let r = 0; r <= TENDRIL_RAD; r++) {
            const a = (r / TENDRIL_RAD) * Math.PI * 2;
            const ca = Math.cos(a) * rad;
            const sa = Math.sin(a) * rad;
            const vi = (s * (TENDRIL_RAD + 1) + r) * 3;
            tm.pos[vi] = cx + px * ca + qx * sa;
            tm.pos[vi + 1] = cy + py * ca + qy * sa;
            tm.pos[vi + 2] = cz + pz * ca + qz * sa;
          }
        }
        (tm.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        tm.geo.computeVertexNormals();
      };

      // 5a) Inter-pasta viscous sauce bridges stretching between nearby coated pieces!
      const maxBridgeDist = pieceRadius * (2.5 + viscNorm * 1.4);
      const minBridgeDist = pieceRadius * 1.25;
      if (avgCoatFrac > 0.18 && viscNorm > 0.15) {
        for (let i = 0; i < bodies.length && tIdx < 10; i++) {
          const a = bodies[i];
          if (a.coating < 0.22) continue;
          for (let j = i + 1; j < bodies.length && tIdx < 10; j++) {
            const b = bodies[j];
            if (b.coating < 0.22) continue;
            const d = a.pos.distanceTo(b.pos);
            if (d > minBridgeDist && d < maxBridgeDist) {
              const stretch = (d - minBridgeDist) / (maxBridgeDist - minBridgeDist);
              const sag = 0.06 + stretch * 0.14;
              writeBridgeMesh(
                tendrilMeshes[tIdx++],
                a.pos.x,
                a.pos.y,
                a.pos.z,
                (a.pos.x + b.pos.x) * 0.5,
                (a.pos.y + b.pos.y) * 0.5 - sag,
                (a.pos.z + b.pos.z) * 0.5,
                b.pos.x,
                b.pos.y,
                b.pos.z,
                stretch,
                0.85 * Math.min(1, (a.coating + b.coating) * 0.65)
              );
            }
          }
        }
      }

      // 5b) Pasta-to-pool viscous sauce tendrils
      const poolWorldY = panPos.y + currentPoolLevel;
      for (let bi = 0; bi < bodies.length && tIdx < MAX_TENDRILS; bi++) {
        const b = bodies[bi];
        if (b.inPan || b.coating < 0.15) continue;
        const heightAbove = b.pos.y - b.radius * 0.45 - poolWorldY;
        if (heightAbove > 0.08 && heightAbove < maxTendrilLen) {
          const stretch = heightAbove / maxTendrilLen;
          const topX = b.pos.x;
          const topY = b.pos.y - b.radius * 0.28;
          const topZ = b.pos.z;
          const botX = b.pos.x - b.vel.x * 0.08;
          const botY = poolWorldY - 0.02;
          const botZ = b.pos.z - b.vel.z * 0.08;
          writeBridgeMesh(
            tendrilMeshes[tIdx++],
            topX,
            topY,
            topZ,
            (topX + botX) * 0.5 - b.vel.x * 0.05,
            (topY + botY) * 0.5,
            (topZ + botZ) * 0.5 - b.vel.z * 0.05,
            botX,
            botY,
            botZ,
            stretch,
            Math.min(1.1, b.coating * 1.25)
          );
        }
      }
      for (let k = tIdx; k < MAX_TENDRILS; k++) {
        tendrilMeshes[k].mesh.visible = false;
      }

      // 5c) Update airborne slip / runoff sauce droplets falling back into the pan
      for (let di = 0; di < MAX_RUNOFF; di++) {
        const drop = runoffDrops[di];
        if (!drop.active) {
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          runoffInst.setMatrixAt(di, dummy.matrix);
          continue;
        }
        drop.vel.y += gravity * dt;
        drop.pos.addScaledVector(drop.vel, dt);
        tmpLocal.copy(drop.pos).sub(panPos).applyQuaternion(tmpInvQuat);
        const r = Math.hypot(tmpLocal.x, tmpLocal.z);
        const hitY = Math.max(panFloorYAt(Math.min(r, R_RIM)), currentPoolLevel);
        if (tmpLocal.y <= hitY || drop.pos.y < -0.5) {
          drop.active = false;
          if (r < POOL_R) {
            stampPoolRipple(tmpLocal.x, tmpLocal.z, -0.32 * drop.scale);
          }
          dummy.scale.set(0, 0, 0);
        } else {
          dummy.position.copy(drop.pos);
          dummy.quaternion.identity();
          dummy.scale.set(drop.scale * 0.78, drop.scale * 1.42, drop.scale * 0.78);
        }
        dummy.updateMatrix();
        runoffInst.setMatrixAt(di, dummy.matrix);
      }
      runoffInst.instanceMatrix.needsUpdate = true;

      // --- 6. SOLID MODIFIER BITS (CONTAINED INSIDE PAN) ---
      if (solidCount > 0) {
        for (let i = 0; i < solidCount; i++) {
          const s = solidBits[i];
          if (s.attachedTo !== -1) {
            const host = bodies[s.attachedTo];
            s.clingTimer -= dt;
            s.pos.copy(s.localOffset).applyQuaternion(host.quat).add(host.pos);
            s.vel.copy(host.vel);
            if (s.clingTimer <= 0) s.attachedTo = -1;
          } else {
            s.vel.y += gravity * dt;
            s.vel.multiplyScalar(1 - 0.35 * dt);
            s.pos.addScaledVector(s.vel, dt);

            for (let bi = 0; bi < bodies.length; bi++) {
              const host = bodies[bi];
              const dx = s.pos.x - host.pos.x;
              const dy = s.pos.y - host.pos.y;
              const dz = s.pos.z - host.pos.z;
              const hitR = host.radius * 1.05;
              if (dx * dx + dy * dy + dz * dz < hitR * hitR) {
                const prob = s.heavy ? 0.08 + pasta.particulateTrap * 0.32 : 0.28;
                if (Math.random() < prob) {
                  s.attachedTo = bi;
                  tmpWorld.set(dx, dy, dz).normalize().multiplyScalar(host.radius * 0.85);
                  s.localOffset.copy(tmpWorld).applyQuaternion(host.quat.clone().invert());
                  s.clingTimer = clingHoldTimeBase * (s.heavy ? 0.75 + pasta.particulateTrap : 1.7);
                  break;
                }
              }
            }

            if (s.attachedTo === -1) {
              tmpLocal.copy(s.pos).sub(panPos).applyQuaternion(tmpInvQuat);
              const r = Math.hypot(tmpLocal.x, tmpLocal.z);
              const maxSR = R_RIM - 0.2;
              if (r > maxSR) {
                const sb = maxSR / r;
                tmpLocal.x *= sb;
                tmpLocal.z *= sb;
                s.pos.copy(tmpLocal).applyQuaternion(tmpQuat).add(panPos);
                s.vel.x *= -0.35;
                s.vel.z *= -0.35;
              }
              const floorY = Math.max(panFloorYAt(Math.min(r, maxSR)) + 0.06, restPoolLevel - 0.02);
              if (tmpLocal.y < floorY) {
                tmpLocal.y = floorY;
                s.pos.copy(tmpLocal).applyQuaternion(tmpQuat).add(panPos);
                s.vel.y = Math.max(0, panVel.y * 0.35);
                s.vel.x = s.vel.x * 0.68 + panVel.x * 0.35;
                s.vel.z *= 0.68;
              }
            }
          }
          dummy.position.copy(s.pos);
          dummy.rotation.copy(s.rot);
          dummy.scale.copy(s.scale);
          dummy.updateMatrix();
          solidInst.setMatrixAt(i, dummy.matrix);
        }
        solidInst.instanceMatrix.needsUpdate = true;
      }

      // --- 7. RISING STEAM WISPS ---
      const showSteam = sauce.temperatureC >= 58;
      steamInst.visible = showSteam;
      if (showSteam) {
        for (let i = 0; i < steamPuffs.length; i++) {
          const sp = steamPuffs[i];
          sp.age += dt;
          if (sp.age >= sp.maxAge) {
            sp.age = 0;
            sp.pos.set((Math.random() - 0.5) * 2.2, 0.25, (Math.random() - 0.5) * 2.2);
          }
          sp.pos.addScaledVector(sp.vel, dt);
          const lifeFrac = sp.age / sp.maxAge;
          const sc = sp.scale * (0.5 + lifeFrac * 1.6) * Math.sin(lifeFrac * Math.PI);
          dummy.position.copy(sp.pos);
          dummy.quaternion.identity();
          dummy.scale.set(sc, sc * 1.3, sc);
          dummy.updateMatrix();
          steamInst.setMatrixAt(i, dummy.matrix);
        }
        steamInst.instanceMatrix.needsUpdate = true;
      }

      // Orbit camera
      const camX = ctrl.dist * Math.sin(ctrl.theta) * Math.cos(ctrl.phi);
      const camY = ctrl.dist * Math.sin(ctrl.phi) + 0.65;
      const camZ = ctrl.dist * Math.cos(ctrl.theta) * Math.cos(ctrl.phi);
      camera.position.set(camX + 0.35, camY, camZ);
      camera.lookAt(0.12, 0.48, 0);

      renderer.render(scene, camera);

      hudFrame++;
      if (hudFrame % 10 === 0) {
        setHud({
          tosses: ctrl.tossCount,
          avgCoat: Math.round(avgCoatFrac * 100),
          heldG: Math.round((avgCoatFrac / Math.max(0.15, maxCling)) * sim.tossBreakdown.totalG * 10) / 10,
          slipCount: totalSlipDrops,
          regime: regimeLabel,
          phase: phaseLabel,
        });
      }
    };

    animate();

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 680;
      const h = container.clientHeight || 470;
      const pr = Math.min(window.devicePixelRatio, 2);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(pr);
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', onResize);
      envTex.dispose();
      pmrem.dispose();
      brushedTex.dispose();
      basePastaGeo.dispose();
      panGeo.dispose();
      panMat.dispose();
      copperGeo.dispose();
      copperMat.dispose();
      poolGeo.dispose();
      sheetGeo.dispose();
      sauceMat.dispose();
      for (const tm of tendrilMeshes) tm.geo.dispose();
      clingBeadGeo.dispose();
      clingBeadMat.dispose();
      runoffGeo.dispose();
      solidGeo.dispose();
      solidMat.dispose();
      steamGeo.dispose();
      steamMat.dispose();
      for (const b of bodies) (b.mesh.material as THREE.Material).dispose();
      renderer.dispose();
    };
  }, [pasta, sauce, sim]);

  const onPointerDown = (e: React.PointerEvent) => {
    controlsRef.current.dragging = true;
    controlsRef.current.lastX = e.clientX;
    controlsRef.current.lastY = e.clientY;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!controlsRef.current.dragging) return;
    const dx = e.clientX - controlsRef.current.lastX;
    const dy = e.clientY - controlsRef.current.lastY;
    controlsRef.current.theta -= dx * 0.008;
    controlsRef.current.phi = Math.max(0.08, Math.min(1.42, controlsRef.current.phi + dy * 0.008));
    controlsRef.current.lastX = e.clientX;
    controlsRef.current.lastY = e.clientY;
  };
  const onPointerUp = () => {
    controlsRef.current.dragging = false;
  };
  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    controlsRef.current.dist = Math.max(4.2, Math.min(11.0, controlsRef.current.dist + e.deltaY * 0.004));
  };

  return (
    <div className="relative w-full h-[470px] rounded-2xl overflow-hidden bg-[#120e0b] border border-white/10 select-none">
      <div
        ref={mountRef}
        className="w-full h-full cursor-grab active:cursor-grabbing"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
      />

      {/* Top-left HUD */}
      <div className="pointer-events-none absolute top-3.5 left-3.5 flex flex-col gap-1">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-black/60 backdrop-blur-md border border-white/10 text-xs">
          <Flame className="w-3.5 h-3.5 text-[#e8b84b]" />
          <span className="font-medium text-[#f5efe6]">
            3D Pan Toss &amp; Shallow-Water Sauce · <span className="text-[#e8b84b]">{pasta.name}</span>
          </span>
        </div>
        <span className="px-2 text-[11px] font-mono-tech text-[#a6998a]">
          Drag to orbit · Space to flick · μ_shear = {sim.tossViscosityCp} cP
        </span>
      </div>

      {/* Top-right controls */}
      <div className="absolute top-3.5 right-3.5 flex flex-wrap items-center justify-end gap-1.5">
        <div className="hidden sm:flex items-center bg-black/60 backdrop-blur-md border border-white/10 rounded-lg p-0.5 text-[10px]">
          {(
            [
              ['side', 'Side'],
              ['threeQuarter', '3/4'],
              ['top', 'Top'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setCamPreset(id)}
              className={`px-2 py-1 rounded-md transition ${
                camPreset === id
                  ? 'bg-white/15 text-[#e8b84b] font-semibold'
                  : 'text-[#a6998a] hover:text-[#f5efe6]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          onClick={() => setSlowMo((s) => !s)}
          className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition ${
            slowMo
              ? 'bg-[#e05a33] text-white border-[#e05a33]'
              : 'bg-black/60 text-[#f5efe6] border-white/10 hover:bg-white/10'
          }`}
          title="Toggle ultra-slow motion (0.28x)"
        >
          <Video className="w-3.5 h-3.5" />
          Slow-Mo
        </button>

        <button
          onClick={triggerFlick}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#e8b84b] hover:bg-[#f5cb62] text-[#0f0c0a] transition shadow-lg shadow-[#e8b84b]/25"
        >
          <Zap className="w-3.5 h-3.5" />
          Flick Pan!
        </button>

        <button
          onClick={() => setAutoToss((a) => !a)}
          className={`p-1.5 rounded-lg border transition ${
            autoToss
              ? 'bg-white/15 text-[#e8b84b] border-[#e8b84b]/40'
              : 'bg-black/60 text-[#a6998a] border-white/10 hover:bg-white/10'
          }`}
          title={autoToss ? 'Pause auto-toss' : 'Resume auto-toss'}
        >
          {autoToss ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
        </button>

        <button
          onClick={triggerReset}
          className="p-1.5 rounded-lg bg-black/60 border border-white/10 text-[#f5efe6] hover:bg-white/10 transition"
          title="Reset pan"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Bottom HUD telemetry & Wrist Flick slider */}
      <div className="absolute bottom-3.5 left-3.5 right-3.5 flex flex-wrap items-center justify-between gap-2">
        <div className="pointer-events-none flex items-center gap-3 px-3 py-2 rounded-xl bg-black/65 backdrop-blur-md border border-white/10 text-xs font-mono-tech">
          <div>
            <span className="text-[#a6998a] block text-[10px]">PHASE</span>
            <span className="text-[#e05a33] font-semibold">{hud.phase}</span>
          </div>
          <div className="w-px h-6 bg-white/10" />
          <div>
            <span className="text-[#a6998a] block text-[10px]">LIQUID</span>
            <span className="text-[#f5efe6] font-semibold">{hud.regime}</span>
          </div>
          <div className="w-px h-6 bg-white/10" />
          <div>
            <span className="text-[#a6998a] block text-[10px]">CLING COAT</span>
            <span className="text-[#e8b84b] font-semibold">{hud.avgCoat}%</span>
          </div>
          <div className="w-px h-6 bg-white/10" />
          <div>
            <span className="text-[#a6998a] block text-[10px]">SAUCE HELD</span>
            <span className="text-[#5e9e56] font-semibold">{hud.heldG} / {sim.tossBreakdown.totalG} g</span>
          </div>
          <div className="w-px h-6 bg-white/10" />
          <div>
            <span className="text-[#a6998a] block text-[10px]">SLIP DRIPS</span>
            <span className="text-[#a6998a] font-semibold">{hud.slipCount}</span>
          </div>
        </div>

        <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-black/65 backdrop-blur-md border border-white/10 text-xs">
          <span className="text-[#a6998a] text-[11px] whitespace-nowrap">Wrist Flick</span>
          <input
            type="range"
            min={0.15}
            max={1}
            step={0.05}
            value={tossIntensity}
            onChange={(e) => onTossIntensityChange(parseFloat(e.target.value))}
            className="lab-slider w-24"
          />
          <span className="font-mono-tech text-[#e8b84b] w-8 text-right">
            {Math.round(tossIntensity * 100)}%
          </span>
        </div>
      </div>
    </div>
  );
};
