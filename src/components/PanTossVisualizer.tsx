import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Flame, Pause, Play, RotateCcw, Video, Zap } from 'lucide-react';
import { PastaShape } from '../data/pastaShapes';
import { SAUCE_MODIFIERS, SauceState } from '../data/sauces';
import { SimulationResult } from '../physics/simulationEngine';
import { createPastaGeometry } from '../three/pastaGeometry';
import { SSFRFluidRenderer } from '../three/ssfrFluid';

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

const R_FLAT = 1.62;
const R_RIM = 2.68;
const LIP_HEIGHT = 0.96;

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

/**
 * Procedural brushed-metal roughness map so the sauté pan looks like real seasoned steel/copper.
 */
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
    uCoat: { value: 0.04 },
    uSauceColor: { value: sauceCol.clone() },
    uSauceDeep: { value: sauceCol.clone().multiplyScalar(0.54) },
    uSemolina: { value: semolina.clone() },
    uVisc: { value: viscNorm },
    uSeed: { value: seed },
  };

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: bronzeDie ? 0.78 : 0.44,
    metalness: 0.03,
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
        float waveNoise = sin(position.x * 11.0 + uSeed) * cos(position.y * 13.0 - uSeed) * sin(position.z * 9.0);
        float coatField = clamp(uCoat * 1.45 + crevice * 0.62 + waveNoise * 0.14 - 0.32, 0.0, 1.0);
        float swell = smoothstep(0.25, 0.95, coatField) * (0.008 + uVisc * 0.016) * uCoat;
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
          float n2 = sin(vLocalPos.z * 19.0 - uSeed * 1.3) * 0.5 + 0.5;
          float patchNoise = mix(n, n2, 0.45);
          float wetness = uCoat * 1.38 + vCrevice * 0.58 + (patchNoise - 0.5) * 0.34;
          return smoothstep(0.42, 0.78, wetness);
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float sMask = sauceMaskFn();
        float grain = sin(vLocalPos.x * 68.0) * sin(vLocalPos.y * 62.0) * sin(vLocalPos.z * 65.0) * 0.035;
        float poolFactor = clamp(vCrevice * sMask * (0.45 + 0.55 * uCoat), 0.0, 1.0);
        vec3 sauceShade = mix(uSauceColor, uSauceDeep, poolFactor * 0.75);
        vec3 barePasta = uSemolina * (1.0 - vCrevice * 0.2 + grain);
        diffuseColor.rgb = mix(barePasta, sauceShade, sMask * (0.62 + 0.38 * min(1.0, uCoat * 1.3)));`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float rMask = sauceMaskFn();
        roughnessFactor = mix(roughnessFactor, 0.09 + (1.0 - uVisc) * 0.06, rMask);`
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
    avgCoat: 4,
    regime: 'Silky Liquid',
    phase: 'Simmering',
  });

  const controlsRef = useRef({
    autoToss: true,
    slowMo: false,
    intensity: tossIntensity,
    theta: 0.32,
    phi: 0.46,
    dist: 6.35,
    dragging: false,
    lastX: 0,
    lastY: 0,
    tossActive: false,
    tossClock: 0,
    tossCooldown: 0.85,
    tossCount: 0,
    resetRequested: false,
    flickRequested: false,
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
      controlsRef.current.theta = 0.03;
      controlsRef.current.phi = 0.24;
      controlsRef.current.dist = 6.7;
    } else if (camPreset === 'threeQuarter') {
      controlsRef.current.theta = 0.32;
      controlsRef.current.phi = 0.46;
      controlsRef.current.dist = 6.35;
    } else {
      controlsRef.current.theta = 0.1;
      controlsRef.current.phi = 1.18;
      controlsRef.current.dist = 6.4;
    }
  }, [camPreset]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && (e.target as HTMLElement)?.tagName !== 'INPUT') {
        e.preventDefault();
        controlsRef.current.flickRequested = true;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const triggerFlick = () => {
    controlsRef.current.flickRequested = true;
  };

  const triggerReset = () => {
    controlsRef.current.resetRequested = true;
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 680;
    const height = container.clientHeight || 470;
    const dpr = Math.min(window.devicePixelRatio, 2);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, width / height, 0.2, 60);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setSize(width, height);
    renderer.setPixelRatio(dpr);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Studio reflections for metallic sauté pan & glazed pasta
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.6;

    const hemi = new THREE.HemisphereLight(0xfff6e8, 0x261a12, 0.72);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff4e0, 2.25);
    keyLight.position.set(3.5, 9.5, 5.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xe05a33, 0.95);
    rimLight.position.set(-6, 4.5, -4);
    scene.add(rimLight);

    const burnerLight = new THREE.PointLight(0xff6b2b, 1.35, 8);
    burnerLight.position.set(0, -1.0, 0);
    scene.add(burnerLight);

    // --- STATIONARY GAS BURNER & GRATE ---
    const stoveGroup = new THREE.Group();
    stoveGroup.position.y = -0.86;
    scene.add(stoveGroup);

    const grateMat = new THREE.MeshStandardMaterial({
      color: 0x1e1b18,
      roughness: 0.84,
      metalness: 0.45,
    });
    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(1.78, 0.055, 10, 48), grateMat);
    outerRing.rotation.x = Math.PI / 2;
    stoveGroup.add(outerRing);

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

    // --- SCREEN-SPACE FLUID RENDERER (SSFR) + 850 SPATIAL-HASH SPH VISCOUS PARTICLES ---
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

    const fluidCount = 850;
    const ssfr = new SSFRFluidRenderer({
      particleCount: fluidCount,
      width,
      height,
      pixelRatio: dpr,
      sauceColor,
      viscNorm,
      cohesion: sauce.emulsionCohesion,
    });

    // Flat SoA typed arrays for fast, zero-GC 850-particle SPH simulation
    const px = new Float32Array(fluidCount);
    const py = new Float32Array(fluidCount);
    const pz = new Float32Array(fluidCount);
    const vx = new Float32Array(fluidCount);
    const vy = new Float32Array(fluidCount);
    const vz = new Float32Array(fluidCount);
    const attachedTo = new Int16Array(fluidCount);
    const locX = new Float32Array(fluidCount);
    const locY = new Float32Array(fluidCount);
    const locZ = new Float32Array(fluidCount);
    const clingTimer = new Float32Array(fluidCount);

    // Spatial hash grid (zero allocations per frame)
    const HASH_SIZE = 2048;
    const cellHead = new Int32Array(HASH_SIZE);
    const cellNext = new Int32Array(fluidCount);
    const cellSize = 0.29;
    const invCellSize = 1 / cellSize;
    const hashCoords = (cx: number, cy: number, cz: number) =>
      ((cx * 73856093) ^ (cy * 19349663) ^ (cz * 83492791)) & (HASH_SIZE - 1);

    const baseFluidRadius = 0.138 + viscNorm * 0.022;
    const posOut = ssfr.getPositionArray();
    const radOut = ssfr.getRadiusArray();

    const spawnFluid = () => {
      for (let i = 0; i < fluidCount; i++) {
        const layer = Math.floor(i / 284);
        const idxInLayer = i % 284;
        const ring = Math.sqrt((idxInLayer + 0.5) / 284);
        const a = idxInLayer * 2.3999632 + layer * 1.1;
        const r = ring * (R_FLAT + 0.25);
        px[i] = Math.cos(a) * r;
        pz[i] = Math.sin(a) * r;
        py[i] = panFloorYAt(r) + 0.075 + layer * 0.075;
        vx[i] = 0;
        vy[i] = 0;
        vz[i] = 0;
        attachedTo[i] = -1;
        clingTimer[i] = 0;
        radOut[i] = baseFluidRadius * (0.9 + (i % 5) * 0.045);
      }
    };
    spawnFluid();

    // --- 3D PROCEDURAL PASTA PIECES ---
    const basePastaGeo = createPastaGeometry(pasta.id);
    basePastaGeo.computeBoundingSphere();
    const rawRadius = basePastaGeo.boundingSphere?.radius || 1.2;
    const targetScale =
      pasta.category === 'Long Strands' || pasta.category === 'Ribbons & Sheets'
        ? 0.44 / rawRadius
        : 0.41 / rawRadius;
    basePastaGeo.scale(targetScale, targetScale, targetScale);
    basePastaGeo.computeBoundingSphere();
    const pieceRadius = Math.max(0.24, Math.min(0.42, (basePastaGeo.boundingSphere?.radius || 0.34) * 0.82));

    const pieceCount = pasta.category === 'Long Strands' ? 14 : 18;
    const bodies: PastaBody[] = [];

    const spawnBodies = () => {
      for (const b of bodies) {
        scene.remove(b.mesh);
        (b.mesh.material as THREE.Material).dispose();
      }
      bodies.length = 0;
      for (let i = 0; i < pieceCount; i++) {
        const { mat, uniforms } = createSauceCoatedPastaMaterial(
          semolinaColor,
          sauceColor,
          sauce.bronzeDie,
          viscNorm,
          i * 3.17 + 1.2
        );
        const mesh = new THREE.Mesh(basePastaGeo, mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const angle = (i / pieceCount) * Math.PI * 2 + Math.random() * 0.4;
        const rad = 0.22 + Math.random() * 1.1;
        const pos = new THREE.Vector3(
          Math.cos(angle) * rad - 0.12,
          0.32 + Math.random() * 0.42,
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
          vel: new THREE.Vector3((Math.random() - 0.5) * 0.15, 0, (Math.random() - 0.5) * 0.15),
          quat,
          angVel: new THREE.Vector3(
            (Math.random() - 0.5) * 0.7,
            (Math.random() - 0.5) * 0.7,
            (Math.random() - 0.5) * 0.7
          ),
          radius: pieceRadius,
          coating: 0.04,
        });
      }
      controlsRef.current.tossCount = 0;
    };
    spawnBodies();

    // --- SOLID MODIFIER BITS (FACETED CHIPS/FLAKES — ONLY IF ACTIVE) ---
    const activeMods = SAUCE_MODIFIERS.filter((m) => (sauce.modifiers[m.id] ?? 0) > 0.05);
    const solidCount = activeMods.length > 0 ? 52 : 0;
    const solidGeo = new THREE.OctahedronGeometry(0.052, 0);
    const solidMat = new THREE.MeshStandardMaterial({
      roughness: 0.52,
      metalness: 0.05,
    });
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
          pos: new THREE.Vector3(Math.cos(a) * r, 0.16 + Math.random() * 0.16, Math.sin(a) * r),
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
      opacity: 0.038,
      depthWrite: false,
    });
    const steamInst = new THREE.InstancedMesh(steamGeo, steamMat, steamCount);
    scene.add(steamInst);
    const steamPuffs: SteamPuff[] = Array.from({ length: steamCount }, () => ({
      pos: new THREE.Vector3((Math.random() - 0.5) * 2.2, 0.3 + Math.random() * 2.5, (Math.random() - 0.5) * 2.2),
      vel: new THREE.Vector3((Math.random() - 0.5) * 0.16, 0.42 + Math.random() * 0.32, (Math.random() - 0.5) * 0.16),
      age: Math.random() * 2.4,
      maxAge: 2.4 + Math.random() * 1.4,
      scale: 0.6 + Math.random() * 0.8,
    }));

    const panPos = new THREE.Vector3(0, 0, 0);
    const prevPanPos = new THREE.Vector3(0, 0, 0);
    const panVel = new THREE.Vector3(0, 0, 0);
    let panPitch = 0;
    let prevPanPitch = 0;
    let panPitchVel = 0;
    let phaseLabel = 'Simmering';

    const dummy = new THREE.Object3D();
    const tmpLocal = new THREE.Vector3();
    const tmpWorld = new THREE.Vector3();
    const tmpQuat = new THREE.Quaternion();
    const tmpInvQuat = new THREE.Quaternion();
    const tmpBodyInvQ = new THREE.Quaternion();
    const tmpDeltaQ = new THREE.Quaternion();
    const tmpAxis = new THREE.Vector3();
    const clock = new THREE.Clock();
    let hudFrame = 0;
    let animId = 0;

    // Viscosity-driven SPH fluid parameters
    const hSmooth = cellSize; // 0.29
    const hSmooth2 = hSmooth * hSmooth;
    const coreR = 0.165; // incompressible equilibrium spacing
    const pressureK = 22.0 - viscNorm * 4.5;
    const cohesionK = (2.6 + viscNorm * 10.5) * (0.45 + 0.55 * sauce.emulsionCohesion);
    const xsphK = (0.045 + viscNorm * 0.28) * (0.5 + 0.5 * sauce.emulsionCohesion);
    const clingHoldTimeBase =
      (1.5 + viscNorm * 5.8) *
      (0.55 + pasta.creviceIndex * 0.65 + pasta.cavityVolume * 0.35) *
      (sauce.bronzeDie ? 1.25 : 0.82);
    const coatRate = 0.085 / Math.max(8, sim.tossSaturationTimeS);

    const animate = () => {
      animId = requestAnimationFrame(animate);
      const rawDt = Math.min(0.033, clock.getDelta());
      const dt = rawDt * (controlsRef.current.slowMo ? 0.28 : 0.64);
      const ctrl = controlsRef.current;

      if (ctrl.resetRequested) {
        ctrl.resetRequested = false;
        spawnBodies();
        spawnFluid();
        spawnSolids();
      }

      // --- 1. SMOOTH 4-PHASE CHEF SAUTÉ PAN KINEMATICS ---
      const tossDuration = 1.05;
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
          ctrl.tossCooldown = 1.55 - ctrl.intensity * 0.45;
        }
      }

      prevPanPos.copy(panPos);
      prevPanPitch = panPitch;

      if (ctrl.tossActive) {
        const prevU = ctrl.tossClock / tossDuration;
        ctrl.tossClock += dt;
        const u = Math.min(1, ctrl.tossClock / tossDuration);
        const amp = 0.56 + ctrl.intensity * 0.66;

        let tx = 0;
        let ty = 0;
        let tp = 0;
        if (u < 0.35) {
          phaseLabel = 'Forward Slide';
          const k = u / 0.35;
          const ease = Math.sin(k * Math.PI * 0.5);
          tx = -1.02 * amp * ease;
          ty = -0.18 * amp * ease;
          tp = 0.15 * amp * ease;
          for (const b of bodies) {
            if (b.pos.y < 0.85) b.vel.x -= 1.85 * amp * dt;
          }
          const slideAccel = (2.35 - viscNorm * 0.7) * amp * dt;
          for (let i = 0; i < fluidCount; i++) {
            if (attachedTo[i] === -1 && py[i] < 0.85) vx[i] -= slideAccel;
          }
        } else if (u < 0.62) {
          phaseLabel = 'Wrist Snap';
          const k = (u - 0.35) / 0.27;
          const snap = Math.sin(k * Math.PI * 0.5);
          tx = (-1.02 + 1.58 * snap) * amp;
          ty = (-0.18 + 0.72 * Math.sin(k * Math.PI)) * amp;
          tp = (0.15 - 0.44 * snap) * amp;
        } else {
          phaseLabel = 'Catch & Coat';
          const k = (u - 0.62) / 0.38;
          const settle = 1 - Math.pow(1 - k, 2.2);
          tx = 0.56 * amp * (1 - settle);
          ty = -0.11 * amp * Math.sin(k * Math.PI);
          tp = -0.29 * amp * (1 - settle);
        }

        panPos.set(tx, ty, 0);
        panPitch = tp;

        // Cresting wave launch for pasta, 850-particle liquid wave, and solid bits
        if (prevU < 0.43 && u >= 0.43) {
          const launchPower = 3.55 + ctrl.intensity * 3.4;
          for (const b of bodies) {
            const frontBias = Math.max(0, Math.min(1, (-b.pos.x + 1.6) / 3.4));
            b.vel.y += launchPower * (0.72 + frontBias * 0.56) * (0.9 + Math.random() * 0.2);
            b.vel.x += (0.95 + frontBias * 2.15) * (0.65 + ctrl.intensity * 0.52);
            b.vel.z += (Math.random() - 0.5) * 0.85;
            b.angVel.z -= 3.6 + frontBias * 4.8 + Math.random() * 1.6;
            b.angVel.x += (Math.random() - 0.5) * 3.0;
            b.angVel.y += (Math.random() - 0.5) * 2.4;
          }
          const scatter = 1.0 - viscNorm * 0.72;
          for (let i = 0; i < fluidCount; i++) {
            if (attachedTo[i] !== -1) continue;
            const frontBias = Math.max(0, Math.min(1, (-px[i] + 1.6) / 3.4));
            const waveLift = 0.62 + frontBias * (0.68 - viscNorm * 0.14);
            vy[i] += launchPower * waveLift * (0.88 + (Math.random() - 0.5) * 0.34 * scatter);
            vx[i] += (0.85 + frontBias * 2.25) * (0.65 + ctrl.intensity * 0.5);
            vz[i] += (Math.random() - 0.5) * 1.15 * scatter;
          }
          for (const s of solidBits) {
            if (s.attachedTo !== -1) continue;
            const frontBias = Math.max(0, Math.min(1, (-s.pos.x + 1.6) / 3.4));
            s.vel.y += launchPower * (0.65 + frontBias * 0.55);
            s.vel.x += (0.8 + frontBias * 2.0) * (0.65 + ctrl.intensity * 0.5);
            s.vel.z += (Math.random() - 0.5) * 1.0;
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
        panPitchVel = (panPitch - prevPanPitch) / dt;
      }

      panGroup.position.copy(panPos);
      panGroup.rotation.z = panPitch;

      tmpQuat.setFromAxisAngle(new THREE.Vector3(0, 0, 1), panPitch);
      tmpInvQuat.copy(tmpQuat).invert();

      // --- 2. 3D RIGID-BODY PASTA PHYSICS ---
      const gravity = -10.0;
      let coatSum = 0;

      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        b.vel.y += gravity * dt;
        b.vel.multiplyScalar(1 - 0.14 * dt);
        b.pos.addScaledVector(b.vel, dt);

        const angSpeed = b.angVel.length();
        if (angSpeed > 1e-4) {
          tmpAxis.copy(b.angVel).divideScalar(angSpeed);
          tmpDeltaQ.setFromAxisAngle(tmpAxis, angSpeed * dt);
          b.quat.premultiply(tmpDeltaQ).normalize();
        }
        b.angVel.multiplyScalar(1 - 0.55 * dt);

        tmpLocal.copy(b.pos).sub(panPos).applyQuaternion(tmpInvQuat);
        const r = Math.hypot(tmpLocal.x, tmpLocal.z);
        const floorY = panFloorYAt(r) + b.radius * 0.78;

        if (r > R_RIM - b.radius * 0.5 && tmpLocal.y < LIP_HEIGHT + 0.55) {
          const scaleBack = (R_RIM - b.radius * 0.5) / r;
          tmpLocal.x *= scaleBack;
          tmpLocal.z *= scaleBack;
          b.pos.copy(tmpLocal).applyQuaternion(tmpQuat).add(panPos);
          b.vel.x *= -0.4;
          b.vel.z *= -0.4;
          b.vel.y = Math.max(b.vel.y, 1.05);
        }

        if (tmpLocal.y < floorY) {
          tmpLocal.y = floorY;
          b.pos.copy(tmpLocal).applyQuaternion(tmpQuat).add(panPos);
          const nWorld = panNormalAt(tmpLocal.x, tmpLocal.z).applyQuaternion(tmpQuat);
          const surfVel = panVel.clone();
          surfVel.y += panPitchVel * tmpLocal.x;
          const relVel = b.vel.clone().sub(surfVel);
          const vn = relVel.dot(nWorld);
          if (vn < 0) {
            const restitution = 0.12;
            relVel.addScaledVector(nWorld, -(1 + restitution) * vn);
            const tangent = relVel.clone().addScaledVector(nWorld, -relVel.dot(nWorld));
            relVel.addScaledVector(tangent, -Math.min(0.75, dt * (9 + viscNorm * 8)));
            b.vel.copy(relVel).add(surfVel);
            b.angVel.z -= tangent.x * 0.85;
            b.angVel.x += tangent.z * 0.85;
          }
          b.coating = Math.min(1, b.coating + coatRate * (1.2 + ctrl.intensity) * dt * 16);
        } else if (ctrl.tossActive && b.pos.y > 0.35) {
          b.coating = Math.min(1, b.coating + coatRate * (1.5 + ctrl.intensity) * dt * 11);
        }

        if (b.pos.y < -1.5 || Math.hypot(b.pos.x, b.pos.z) > 4.2) {
          b.pos.set((Math.random() - 0.5) * 1.3, 1.3, (Math.random() - 0.5) * 1.3);
          b.vel.set(0, -0.8, 0);
        }

        coatSum += b.coating;
      }

      // Pasta-to-pasta collisions
      const minDist = pieceRadius * 1.72;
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
            const overlap = (minDist - d) * 0.36;
            const nx = dx / d;
            const ny = dy / d;
            const nz = dz / d;
            a.pos.x -= nx * overlap;
            a.pos.y -= ny * overlap;
            a.pos.z -= nz * overlap;
            b.pos.x += nx * overlap;
            b.pos.y += ny * overlap;
            b.pos.z += nz * overlap;
            a.vel.x -= nx * overlap * 2.8;
            a.vel.y -= ny * overlap * 2.8;
            a.vel.z -= nz * overlap * 2.8;
            b.vel.x += nx * overlap * 2.8;
            b.vel.y += ny * overlap * 2.8;
            b.vel.z += nz * overlap * 2.8;
            const diff = (a.coating - b.coating) * 0.12;
            a.coating -= diff * 0.4;
            b.coating += diff * 0.4;
          }
        }
      }

      for (const b of bodies) {
        b.mesh.position.copy(b.pos);
        b.mesh.quaternion.copy(b.quat);
        b.uniforms.uCoat.value = b.coating;
      }

      // --- 3. 850-PARTICLE SPATIAL-HASH SPH VISCOUS LIQUID SIMULATION (2 SUBSTEPS) ---
      const subSteps = 2;
      const subDt = dt / subSteps;
      const attachProb = (0.045 + viscNorm * 0.16 + pasta.creviceIndex * 0.09) * (sauce.bronzeDie ? 1.15 : 0.85);
      const tSim = clock.elapsedTime;
      const cosP = Math.cos(-panPitch);
      const sinP = Math.sin(-panPitch);
      const cosPf = Math.cos(panPitch);
      const sinPf = Math.sin(panPitch);

      for (let step = 0; step < subSteps; step++) {
        // Build spatial hash
        cellHead.fill(-1);
        for (let i = 0; i < fluidCount; i++) {
          if (attachedTo[i] !== -1) continue;
          const cx = Math.floor(px[i] * invCellSize);
          const cy = Math.floor(py[i] * invCellSize);
          const cz = Math.floor(pz[i] * invCellSize);
          const h = hashCoords(cx, cy, cz);
          cellNext[i] = cellHead[h];
          cellHead[h] = i;
        }

        // Pairwise SPH pressure + surface-tension cohesion + XSPH viscosity
        for (let i = 0; i < fluidCount; i++) {
          if (attachedTo[i] !== -1) continue;
          const xi = px[i];
          const yi = py[i];
          const zi = pz[i];
          const cx0 = Math.floor(xi * invCellSize);
          const cy0 = Math.floor(yi * invCellSize);
          const cz0 = Math.floor(zi * invCellSize);

          for (let ox = -1; ox <= 1; ox++) {
            for (let oy = -1; oy <= 1; oy++) {
              for (let oz = -1; oz <= 1; oz++) {
                let j = cellHead[hashCoords(cx0 + ox, cy0 + oy, cz0 + oz)];
                while (j !== -1) {
                  if (j > i) {
                    const dx = px[j] - xi;
                    const dy = py[j] - yi;
                    const dz = pz[j] - zi;
                    const d2 = dx * dx + dy * dy + dz * dz;
                    if (d2 > 1e-6 && d2 < hSmooth2) {
                      const d = Math.sqrt(d2);
                      const invD = 1 / d;
                      const nx = dx * invD;
                      const ny = dy * invD;
                      const nz = dz * invD;

                      if (d < coreR) {
                        const push = ((coreR - d) / coreR) * pressureK * subDt;
                        vx[i] -= nx * push;
                        vy[i] -= ny * push;
                        vz[i] -= nz * push;
                        vx[j] += nx * push;
                        vy[j] += ny * push;
                        vz[j] += nz * push;
                      } else {
                        const t = 1 - (d - coreR) / (hSmooth - coreR);
                        const pull = t * (1 - t) * 4 * cohesionK * subDt;
                        vx[i] += nx * pull;
                        vy[i] += ny * pull;
                        vz[i] += nz * pull;
                        vx[j] -= nx * pull;
                        vy[j] -= ny * pull;
                        vz[j] -= nz * pull;
                      }

                      const w = 1 - d / hSmooth;
                      const blend = xsphK * w * 0.5;
                      const dvx = (vx[j] - vx[i]) * blend;
                      const dvy = (vy[j] - vy[i]) * blend;
                      const dvz = (vz[j] - vz[i]) * blend;
                      vx[i] += dvx;
                      vy[i] += dvy;
                      vz[i] += dvz;
                      vx[j] -= dvx;
                      vy[j] -= dvy;
                      vz[j] -= dvz;
                    }
                  }
                  j = cellNext[j];
                }
              }
            }
          }
        }

        // Integrate, interact with tumbling pasta, and confine in pan
        const airDrag = 1 - (0.14 + viscNorm * 0.45) * subDt;
        const wallFric = Math.min(0.88, subDt * (3.2 + viscNorm * 14.5));

        for (let i = 0; i < fluidCount; i++) {
          const hostIdx = attachedTo[i];
          if (hostIdx !== -1) {
            const host = bodies[hostIdx];
            clingTimer[i] -= subDt;
            // Slow viscous ooze downward before dripping off
            const ooze = (1.15 - viscNorm * 0.9) * 0.11 * subDt;
            locY[i] -= ooze;
            const len = Math.hypot(locX[i], locY[i], locZ[i]) || 0.1;
            const targetR = (host.radius * 0.86) / len;
            locX[i] *= targetR;
            locY[i] *= targetR;
            locZ[i] *= targetR;

            tmpWorld.set(locX[i], locY[i], locZ[i]).applyQuaternion(host.quat).add(host.pos);
            px[i] = tmpWorld.x;
            py[i] = tmpWorld.y;
            pz[i] = tmpWorld.z;
            vx[i] = host.vel.x;
            vy[i] = host.vel.y;
            vz[i] = host.vel.z;

            if (clingTimer[i] <= 0 || (host.vel.length() > 6.4 && Math.random() < (1 - viscNorm) * 0.025)) {
              attachedTo[i] = -1;
              vy[i] -= 0.35;
            }
            continue;
          }

          vy[i] += gravity * subDt;
          if (!ctrl.tossActive && py[i] < 0.32) {
            const simAmp = 0.16 * (1.1 - viscNorm * 0.72) * heatNorm * subDt;
            vx[i] += Math.sin(pz[i] * 3.4 + tSim * 3.2) * simAmp;
            vz[i] += Math.cos(px[i] * 3.4 - tSim * 2.8) * simAmp;
          }
          vx[i] *= airDrag;
          vy[i] *= airDrag;
          vz[i] *= airDrag;
          px[i] += vx[i] * subDt;
          py[i] += vy[i] * subDt;
          pz[i] += vz[i] * subDt;

          // Pasta-liquid interaction (only on substep 0 for speed)
          if (step === 0) {
            for (let bi = 0; bi < bodies.length; bi++) {
              const host = bodies[bi];
              const dx = px[i] - host.pos.x;
              const dy = py[i] - host.pos.y;
              const dz = pz[i] - host.pos.z;
              const hitR = host.radius * 1.06;
              const d2 = dx * dx + dy * dy + dz * dz;
              if (d2 < hitR * hitR) {
                if (Math.random() < attachProb * 0.14) {
                  attachedTo[i] = bi;
                  const dLen = Math.sqrt(d2) || 0.1;
                  const s = (host.radius * 0.86) / dLen;
                  tmpBodyInvQ.copy(host.quat).invert();
                  tmpLocal.set(dx * s, dy * s, dz * s).applyQuaternion(tmpBodyInvQ);
                  locX[i] = tmpLocal.x;
                  locY[i] = tmpLocal.y;
                  locZ[i] = tmpLocal.z;
                  clingTimer[i] = clingHoldTimeBase * (0.5 + Math.random() * 0.9);
                  host.coating = Math.min(1, host.coating + 0.008);
                  break;
                } else {
                  const d = Math.sqrt(d2) || 0.1;
                  const push = (hitR - d) * 0.55;
                  px[i] += (dx / d) * push;
                  py[i] += (dy / d) * push;
                  pz[i] += (dz / d) * push;
                  const drag = 0.16 + viscNorm * 0.36;
                  vx[i] += (host.vel.x - vx[i]) * drag;
                  vy[i] += (host.vel.y - vy[i]) * drag;
                  vz[i] += (host.vel.z - vz[i]) * drag;
                  host.coating = Math.min(1, host.coating + 0.003);
                }
              }
            }
          }

          if (attachedTo[i] !== -1) continue;

          // Pan local transform (fast 2D Z-rotation)
          const rx = px[i] - panPos.x;
          const ry = py[i] - panPos.y;
          const lx = rx * cosP - ry * sinP;
          let ly = rx * sinP + ry * cosP;
          let lz = pz[i];
          let r = Math.hypot(lx, lz);

          let clx = lx;
          if (r > R_RIM - 0.11 && ly < LIP_HEIGHT + 0.48) {
            const sb = (R_RIM - 0.11) / r;
            clx *= sb;
            lz *= sb;
            r = R_RIM - 0.11;
            vx[i] *= -0.22;
            vz[i] *= -0.22;
          }

          const floorY = panFloorYAt(r) + 0.065;
          if (ly < floorY) {
            ly = floorY;
            px[i] = clx * cosPf - ly * sinPf + panPos.x;
            py[i] = clx * sinPf + ly * cosPf + panPos.y;
            pz[i] = lz;

            const nWorld = panNormalAt(clx, lz).applyQuaternion(tmpQuat);
            const svx = panVel.x;
            const svy = panVel.y + panPitchVel * clx;
            const svz = panVel.z;
            let rvx = vx[i] - svx;
            let rvy = vy[i] - svy;
            let rvz = vz[i] - svz;
            const vn = rvx * nWorld.x + rvy * nWorld.y + rvz * nWorld.z;
            if (vn < 0) {
              rvx -= 1.03 * vn * nWorld.x;
              rvy -= 1.03 * vn * nWorld.y;
              rvz -= 1.03 * vn * nWorld.z;
              const vtDot = rvx * nWorld.x + rvy * nWorld.y + rvz * nWorld.z;
              const txv = rvx - vtDot * nWorld.x;
              const tyv = rvy - vtDot * nWorld.y;
              const tzv = rvz - vtDot * nWorld.z;
              rvx -= txv * wallFric;
              rvy -= tyv * wallFric;
              rvz -= tzv * wallFric;
              vx[i] = rvx + svx;
              vy[i] = rvy + svy;
              vz[i] = rvz + svz;
            }
          } else if (clx !== lx) {
            px[i] = clx * cosPf - ly * sinPf + panPos.x;
            py[i] = clx * sinPf + ly * cosPf + panPos.y;
            pz[i] = lz;
          }

          if (py[i] < -1.4 || Math.hypot(px[i], pz[i]) > 3.6) {
            px[i] = (Math.random() - 0.5) * 1.4;
            py[i] = 0.25;
            pz[i] = (Math.random() - 0.5) * 1.4;
            vx[i] = 0;
            vy[i] = 0;
            vz[i] = 0;
          }
        }
      }

      // Copy 850 fluid positions to GPU buffer for SSFR rendering
      for (let i = 0; i < fluidCount; i++) {
        const i3 = i * 3;
        posOut[i3] = px[i];
        posOut[i3 + 1] = py[i];
        posOut[i3 + 2] = pz[i];
      }
      ssfr.markParticlesUpdated();

      // --- 4. SOLID MODIFIER BITS (ONLY WHEN ACTIVE) ---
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
            s.vel.multiplyScalar(1 - 0.25 * dt);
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
              const floorY = panFloorYAt(r) + 0.08;
              if (r > R_RIM - 0.14 && tmpLocal.y < LIP_HEIGHT + 0.4) {
                const sb = (R_RIM - 0.14) / r;
                tmpLocal.x *= sb;
                tmpLocal.z *= sb;
                s.pos.copy(tmpLocal).applyQuaternion(tmpQuat).add(panPos);
                s.vel.x *= -0.3;
                s.vel.z *= -0.3;
              }
              if (tmpLocal.y < floorY) {
                tmpLocal.y = floorY;
                s.pos.copy(tmpLocal).applyQuaternion(tmpQuat).add(panPos);
                s.vel.y = Math.max(0, panVel.y * 0.4);
                s.vel.x = s.vel.x * 0.7 + panVel.x * 0.4;
                s.vel.z *= 0.7;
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

      // --- 5. RISING STEAM WISPS ---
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
      camera.lookAt(0.12, 0.52, 0);
      camera.updateMatrixWorld();

      // Render opaque 3D scene + Screen-Space Fluid Rendering (SSFR) glossy liquid pass!
      ssfr.render(renderer, scene, camera, tSim);

      hudFrame++;
      if (hudFrame % 10 === 0) {
        setHud({
          tosses: ctrl.tossCount,
          avgCoat: Math.round((coatSum / Math.max(1, bodies.length)) * 100),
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
      ssfr.setSize(w, h, pr);
    };
    window.addEventListener('resize', onResize);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', onResize);
      ssfr.dispose();
      envTex.dispose();
      pmrem.dispose();
      brushedTex.dispose();
      basePastaGeo.dispose();
      panGeo.dispose();
      panMat.dispose();
      copperGeo.dispose();
      copperMat.dispose();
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
            3D SSFR Viscous Fluid · <span className="text-[#e8b84b]">{pasta.name}</span>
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
            <span className="text-[#a6998a] block text-[10px]">ENVELOPED</span>
            <span className="text-[#e8b84b] font-semibold">{hud.avgCoat}%</span>
          </div>
          <div className="w-px h-6 bg-white/10" />
          <div>
            <span className="text-[#a6998a] block text-[10px]">TARGET CLING</span>
            <span className="text-[#5e9e56] font-semibold">{sim.tossBreakdown.totalG} g/100g</span>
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
