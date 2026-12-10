import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Droplets, Pause, Play, RotateCcw, Video } from 'lucide-react';
import { PastaShape } from '../data/pastaShapes';
import { SAUCE_MODIFIERS, SauceState } from '../data/sauces';
import { SimulationResult } from '../physics/simulationEngine';
import { createPastaGeometry } from '../three/pastaGeometry';

interface Props {
  pasta: PastaShape;
  sauce: SauceState;
  sim: SimulationResult;
}

interface HangingDrip {
  mesh: THREE.Mesh;
  anchor: THREE.Vector3;
  phase: 'growing' | 'falling';
  growProgress: number;
  pos: THREE.Vector3;
  vy: number;
  size: number;
}

interface PourBit {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  scale: THREE.Vector3;
  heavy: boolean;
  state: 'stream' | 'stuck' | 'plate';
}

interface SurfaceClingBead {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  heightNorm: number;
  crevice: number;
  pinned: boolean;
  slideOffset: number;
  baseScale: number;
}

/**
 * Top-down gravity-flow & crevice-pinning sauce-coating shader for the 3D drip lab:
 * Sauce lands on top of the 3D pasta, creeps downward, pools deeply in crevices, and
 * retains a thick glossy coat (high cling) or thins out via drainage (slippery).
 */
function createDripPastaMaterial(
  semolina: THREE.Color,
  sauceCol: THREE.Color,
  bronzeDie: boolean,
  viscNorm: number,
  minY: number,
  maxY: number
) {
  const uniforms = {
    uFlow: { value: 0.0 },
    uDrain: { value: 0.0 },
    uSauceColor: { value: sauceCol.clone() },
    uSauceDeep: { value: sauceCol.clone().multiplyScalar(0.44) },
    uSemolina: { value: semolina.clone() },
    uVisc: { value: viscNorm },
    uMinY: { value: minY },
    uMaxY: { value: maxY },
  };

  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: bronzeDie ? 0.85 : 0.42,
    metalness: 0.01,
    clearcoat: 0.9,
    clearcoatRoughness: 0.11,
    reflectivity: 0.58,
    side: THREE.DoubleSide,
  });

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float crevice;
        uniform float uFlow;
        uniform float uDrain;
        uniform float uVisc;
        uniform float uMinY;
        uniform float uMaxY;
        varying float vCrevice;
        varying vec3 vLocalPos;
        varying float vHeightNorm;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vCrevice = crevice;
        vLocalPos = position;
        vHeightNorm = clamp((position.y - uMinY) / max(0.001, uMaxY - uMinY), 0.0, 1.0);
        float dripLobe = sin(position.x * 9.0 + position.z * 7.0) * 0.14;
        float front = 1.04 - uFlow * 1.32 + dripLobe;
        float covered = smoothstep(front - 0.18, front + 0.10, vHeightNorm + crevice * 0.36);
        float retained = max(0.25, 1.0 - uDrain * (1.0 - crevice * 0.85) * 0.65);
        float swell = covered * retained * (0.014 + uVisc * 0.032) * (0.48 + crevice * 0.52);
        transformed += objectNormal * swell;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uFlow;
        uniform float uDrain;
        uniform vec3 uSauceColor;
        uniform vec3 uSauceDeep;
        uniform vec3 uSemolina;
        uniform float uVisc;
        varying float vCrevice;
        varying vec3 vLocalPos;
        varying float vHeightNorm;
        float dripMaskFn() {
          float finger = sin(vLocalPos.x * 11.0 + vLocalPos.z * 8.5) * 0.14 + cos(vLocalPos.z * 14.0 - vLocalPos.x * 6.0) * 0.08;
          float flowFront = 1.06 - uFlow * 1.42 + finger * (0.55 + uVisc * 0.45);
          float topReach = smoothstep(flowFront - 0.16, flowFront + 0.10, vHeightNorm + vCrevice * 0.42);
          float centerFocus = 1.0 - smoothstep(0.55, 1.55, length(vLocalPos.xz)) * (1.0 - uFlow) * 0.45;
          // Slippery/thin sauces drain off exposed non-crevice areas after pour; crevices stay locked!
          float drainLoss = uDrain * (1.0 - vCrevice * 0.9) * (0.55 + 0.45 * vHeightNorm);
          return clamp(topReach * centerFocus * (1.0 - drainLoss * 0.72), 0.0, 1.0);
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float dMask = dripMaskFn();
        float grain = sin(vLocalPos.x * 74.0) * cos(vLocalPos.y * 74.0) * sin(vLocalPos.z * 68.0) * 0.034;
        vec3 pastaCol = uSemolina * (1.0 + grain);
        float deepPool = smoothstep(0.32, 0.88, vCrevice) * dMask * (0.50 + uVisc * 0.36);
        vec3 sauceCol = mix(uSauceColor, uSauceDeep, deepPool);
        diffuseColor.rgb = mix(pastaCol, sauceCol, dMask * (0.88 + uVisc * 0.11));`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float dMaskR = dripMaskFn();
        roughnessFactor = mix(roughnessFactor, 0.08 + (1.0 - uVisc) * 0.07, dMaskR * 0.96);`
      );
  };

  return { mat, uniforms };
}

function createTeardropGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const segs = 14;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs; // 0 = bottom round bulb, 1 = top pinched neck
    const y = (t - 0.35) * 0.22;
    const r = t < 0.45 ? Math.sin((t / 0.45) * Math.PI * 0.5) * 0.055 : Math.pow(1 - (t - 0.45) / 0.55, 1.35) * 0.055;
    pts.push(new THREE.Vector2(Math.max(0.002, r), y));
  }
  return new THREE.LatheGeometry(pts, 14);
}

export const DripVisualizer: React.FC<Props> = ({ pasta, sauce, sim }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [running, setRunning] = useState(true);
  const [slowMo, setSlowMo] = useState(false);
  const [stats, setStats] = useState({
    clingPct: 0,
    creviceFill: 0,
    runoffDrops: 0,
  });

  const ctrlRef = useRef({
    running: true,
    slowMo: false,
    burstTimer: 0,
    resetRequested: false,
    theta: 0.42,
    phi: 0.34,
    dist: 5.4,
    dragging: false,
    lastX: 0,
    lastY: 0,
  });

  useEffect(() => {
    ctrlRef.current.running = running;
  }, [running]);

  useEffect(() => {
    ctrlRef.current.slowMo = slowMo;
  }, [slowMo]);

  const triggerPourBurst = () => {
    ctrlRef.current.burstTimer = 1.8;
  };

  const triggerReset = () => {
    ctrlRef.current.resetRequested = true;
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 470;
    const dpr = Math.min(window.devicePixelRatio, 2);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x120e0b);

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 50);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.6;

    // Culinary studio lighting
    const hemi = new THREE.HemisphereLight(0xfff5e4, 0x221914, 0.9);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.2);
    keyLight.position.set(3.5, 8.5, 4.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.0008;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xe05a33, 0.85);
    rimLight.position.set(-4.5, 3.0, -3.5);
    scene.add(rimLight);

    const viscNorm = Math.min(1, Math.max(0, Math.log10(sim.effectiveViscosityCp / 10) / Math.log10(350)));
    const sauceColor = new THREE.Color(sauce.color);
    const semolinaColor = new THREE.Color(sauce.bronzeDie ? '#e7c67c' : '#ecc460');

    // --- 1. DARK CERAMIC TASTING PLATE ---
    const plateY = -1.18;
    const platePts = [
      new THREE.Vector2(0.01, -0.08),
      new THREE.Vector2(1.45, -0.08),
      new THREE.Vector2(2.15, 0.06),
      new THREE.Vector2(2.2, 0.11),
      new THREE.Vector2(2.08, 0.11),
      new THREE.Vector2(1.42, 0.0),
      new THREE.Vector2(0.01, 0.0),
    ];
    const plateGeo = new THREE.LatheGeometry(platePts, 64);
    const plateMat = new THREE.MeshStandardMaterial({
      color: 0x201c19,
      roughness: 0.46,
      metalness: 0.08,
    });
    const plateMesh = new THREE.Mesh(plateGeo, plateMat);
    plateMesh.position.y = plateY;
    plateMesh.receiveShadow = true;
    scene.add(plateMesh);

    // --- 2. ACTUAL THICK 3D PASTA SHAPE RESTING ABOVE PLATE ---
    const pastaGeo = createPastaGeometry(pasta.id);
    pastaGeo.computeBoundingBox();
    const box = pastaGeo.boundingBox!;
    const size = new THREE.Vector3();
    box.getSize(size);
    const maxDim = Math.max(size.x, size.y, size.z) || 2;
    const normScale = 2.15 / maxDim;
    pastaGeo.scale(normScale, normScale, normScale);

    // Orient long/tubular shapes horizontally so sauce pours realistically across their ridges & cavity
    if (
      pasta.category === 'Tubular' ||
      pasta.category === 'Twisted & Helical' ||
      pasta.category === 'Long Strands' ||
      pasta.category === 'Ribbons & Sheets' ||
      pasta.id === 'radiatori' ||
      pasta.id === 'sagne_ncannulate'
    ) {
      pastaGeo.rotateZ(Math.PI * 0.44);
      pastaGeo.rotateY(0.28);
    } else if (pasta.id === 'conchiglie' || pasta.id === 'cavatelli') {
      // Open cup facing upward to catch the ladle stream!
      pastaGeo.rotateX(Math.PI * 0.48);
    }
    pastaGeo.computeBoundingBox();
    const orientedBox = pastaGeo.boundingBox!;
    const pastaCenterY = -0.35;
    const pastaMinY = orientedBox.min.y;
    const pastaMaxY = orientedBox.max.y;
    const pastaTopWorldY = pastaCenterY + pastaMaxY;
    const pastaBotWorldY = pastaCenterY + pastaMinY;

    const { mat: pastaMat, uniforms: pastaUniforms } = createDripPastaMaterial(
      semolinaColor,
      sauceColor,
      sauce.bronzeDie,
      viscNorm,
      pastaMinY,
      pastaMaxY
    );
    const pastaMesh = new THREE.Mesh(pastaGeo, pastaMat);
    pastaMesh.position.y = pastaCenterY;
    pastaMesh.castShadow = true;
    pastaMesh.receiveShadow = true;
    scene.add(pastaMesh);

    // --- 3. 3D STAINLESS STEEL CHEF'S LADLE ABOVE PASTA ---
    const ladleGroup = new THREE.Group();
    ladleGroup.position.set(0.32, 1.55, 0);
    scene.add(ladleGroup);

    const steelMat = new THREE.MeshStandardMaterial({
      color: 0xd0c9c0,
      roughness: 0.22,
      metalness: 0.92,
      side: THREE.DoubleSide,
    });
    const bowlGeo = new THREE.SphereGeometry(0.46, 28, 16, 0, Math.PI * 2, Math.PI * 0.48, Math.PI * 0.52);
    const bowlMesh = new THREE.Mesh(bowlGeo, steelMat);
    bowlMesh.castShadow = true;
    ladleGroup.add(bowlMesh);

    const ladleHandleGeo = new THREE.CylinderGeometry(0.035, 0.045, 2.2, 12);
    const ladleHandle = new THREE.Mesh(ladleHandleGeo, steelMat);
    ladleHandle.position.set(1.05, 0.42, 0);
    ladleHandle.rotation.z = -1.18;
    ladleGroup.add(ladleHandle);

    const sauceLiquidMat = new THREE.MeshPhysicalMaterial({
      color: sauceColor,
      roughness: 0.16 + viscNorm * 0.06,
      metalness: 0.0,
      clearcoat: 0.65 + sauce.emulsionCohesion * 0.25,
      clearcoatRoughness: 0.14,
      reflectivity: 0.45,
      transparent: true,
      opacity: 0.95,
    });

    const ladleSauceGeo = new THREE.CircleGeometry(0.42, 24);
    const ladleSauce = new THREE.Mesh(ladleSauceGeo, sauceLiquidMat);
    ladleSauce.rotation.x = -Math.PI / 2;
    ladleSauce.position.y = -0.05;
    ladleGroup.add(ladleSauce);

    // --- 4. CONTINUOUS 3D TAPERING VISCOUS SAUCE STREAM ---
    const STREAM_SEGS = 28;
    const STREAM_RAD = 14;
    const streamVertCount = (STREAM_SEGS + 1) * (STREAM_RAD + 1);
    const streamPos = new Float32Array(streamVertCount * 3);
    const streamIdx: number[] = [];
    for (let s = 0; s < STREAM_SEGS; s++) {
      for (let r = 0; r < STREAM_RAD; r++) {
        const a = s * (STREAM_RAD + 1) + r;
        const b = a + 1;
        const c = a + (STREAM_RAD + 1);
        const d = c + 1;
        streamIdx.push(a, c, b, b, c, d);
      }
    }
    const streamGeo = new THREE.BufferGeometry();
    streamGeo.setAttribute('position', new THREE.BufferAttribute(streamPos, 3));
    streamGeo.setIndex(streamIdx);
    const streamMesh = new THREE.Mesh(streamGeo, sauceLiquidMat);
    scene.add(streamMesh);

    // Impact meniscus cap where stream hits pasta
    const impactGeo = new THREE.SphereGeometry(0.14, 18, 12);
    const impactMesh = new THREE.Mesh(impactGeo, sauceLiquidMat);
    impactMesh.scale.set(1.4, 0.35, 1.4);
    impactMesh.position.set(0, pastaTopWorldY - 0.03, 0);
    scene.add(impactMesh);

    const trapEfficiency = Math.min(
      0.95,
      Math.max(
        0.14,
        (pasta.creviceIndex * 0.44 + pasta.cavityVolume * 0.32 + (sauce.bronzeDie ? 0.18 : 0.02)) *
          (0.38 + 0.62 * viscNorm) *
          (0.65 + 0.35 * sauce.emulsionCohesion)
      )
    );

    // --- 4b. 3D CLINGING SAUCE BEADS & RIDGE POOLS ON ACTUAL PASTA VERTICES ---
    const posAttrP = pastaGeo.attributes.position as THREE.BufferAttribute;
    const normAttrP = pastaGeo.attributes.normal as THREE.BufferAttribute;
    const crevAttrP = pastaGeo.attributes.crevice as THREE.BufferAttribute | undefined;
    const pVertCount = posAttrP.count;
    const SURFACE_BEAD_COUNT = 76;
    const surfaceBeads: SurfaceClingBead[] = [];
    const undersideAnchors: THREE.Vector3[] = [];
    {
      const upV = new THREE.Vector3(0, 1, 0);
      const vP = new THREE.Vector3();
      const vN = new THREE.Vector3();
      const ySpan = Math.max(0.01, pastaMaxY - pastaMinY);
      let tries = 0;
      while (surfaceBeads.length < SURFACE_BEAD_COUNT && tries < 2400) {
        tries++;
        const idx = (tries * 6971 + 43) % pVertCount;
        const c = crevAttrP ? crevAttrP.getX(idx) : 0.3;
        if (Math.random() > c * 0.85 + 0.25) continue;
        vP.fromBufferAttribute(posAttrP, idx);
        vN.fromBufferAttribute(normAttrP, idx).normalize();
        const hNorm = Math.max(0, Math.min(1, (vP.y - pastaMinY) / ySpan));
        const worldP = vP.clone().addScaledVector(vN, 0.016);
        worldP.y += pastaCenterY;
        const pinned = c > 0.38 || Math.random() < trapEfficiency * 0.92;
        surfaceBeads.push({
          pos: worldP,
          quat: new THREE.Quaternion().setFromUnitVectors(upV, vN),
          heightNorm: hNorm,
          crevice: c,
          pinned,
          slideOffset: 0,
          baseScale: 0.72 + Math.random() * 0.62,
        });
      }
      // Collect real underside vertices for authentic hanging teardrops
      for (let i = 0; i < pVertCount && undersideAnchors.length < 40; i += Math.max(1, Math.floor(pVertCount / 180))) {
        vP.fromBufferAttribute(posAttrP, i);
        vN.fromBufferAttribute(normAttrP, i).normalize();
        if (vN.y < -0.25 && vP.y < pastaMinY + ySpan * 0.32) {
          undersideAnchors.push(new THREE.Vector3(vP.x, vP.y + pastaCenterY, vP.z));
        }
      }
    }

    const surfaceBeadGeo = new THREE.SphereGeometry(0.062, 10, 8);
    const surfaceBeadInst = new THREE.InstancedMesh(surfaceBeadGeo, sauceLiquidMat, Math.max(1, surfaceBeads.length));
    scene.add(surfaceBeadInst);

    // --- 5. HANGING VISCOUS TEARDROPS DRIPPING OFF ACTUAL PASTA UNDERSIDE ---
    const tearGeo = createTeardropGeometry();
    const dripCount = Math.max(3, Math.round(11 * (1.12 - trapEfficiency * 0.78)));
    const drips: HangingDrip[] = [];
    const halfW = (orientedBox.max.x - orientedBox.min.x) * 0.36;
    const halfD = (orientedBox.max.z - orientedBox.min.z) * 0.32;
    for (let i = 0; i < dripCount; i++) {
      const a = (i / dripCount) * Math.PI * 2 + 0.3;
      const rad = 0.25 + (i % 3) * 0.25;
      const anchor =
        undersideAnchors.length > 0
          ? undersideAnchors[Math.floor((i / dripCount) * undersideAnchors.length)].clone()
          : new THREE.Vector3(
              Math.cos(a) * halfW * rad,
              pastaBotWorldY + 0.06,
              Math.sin(a) * halfD * rad
            );
      const mesh = new THREE.Mesh(tearGeo, sauceLiquidMat);
      mesh.visible = false;
      scene.add(mesh);
      drips.push({
        mesh,
        anchor,
        phase: 'growing',
        growProgress: -(i * 0.18),
        pos: anchor.clone(),
        vy: 0,
        size: 0.72 + Math.random() * 0.42,
      });
    }

    // --- 6. GROWING GLOSSY 3D RUNOFF PUDDLE ON PLATE ---
    const puddleGeo = new THREE.CylinderGeometry(1, 1.06, 0.032, 48);
    const puddleMesh = new THREE.Mesh(puddleGeo, sauceLiquidMat);
    puddleMesh.position.set(0, plateY + 0.018, 0);
    puddleMesh.scale.set(0.01, 1, 0.01);
    puddleMesh.visible = false;
    scene.add(puddleMesh);

    // --- 7. SOLID MODIFIER INCLUSIONS IN THE POUR ---
    const activeMods = SAUCE_MODIFIERS.filter((m) => (sauce.modifiers[m.id] ?? 0) > 0.05);
    const bitCount = activeMods.length > 0 ? 34 : 0;
    const bitGeo = new THREE.OctahedronGeometry(0.048, 0);
    const bitMat = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.05 });
    const bitInst = new THREE.InstancedMesh(bitGeo, bitMat, Math.max(1, bitCount));
    bitInst.visible = bitCount > 0;
    scene.add(bitInst);

    const bits: PourBit[] = [];
    const resetBits = () => {
      bits.length = 0;
      for (let i = 0; i < bitCount; i++) {
        const mod = activeMods[i % activeMods.length];
        const isLeaf = mod.id === 'basil' || mod.id === 'parsley' || mod.id === 'chili';
        const heavy = mod.sizeMm > 4;
        const sc = heavy
          ? new THREE.Vector3(1.5, 1.15, 1.35)
          : isLeaf
          ? new THREE.Vector3(1.6, 0.25, 1.1)
          : new THREE.Vector3(0.75, 0.75, 0.75);
        bits.push({
          pos: new THREE.Vector3((Math.random() - 0.5) * 0.08, 1.25 + Math.random() * 0.9, (Math.random() - 0.5) * 0.08),
          vel: new THREE.Vector3(0, -0.8, 0),
          rot: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
          scale: sc,
          heavy,
          state: 'stream',
        });
        bitInst.setColorAt(i, new THREE.Color(mod.color));
      }
      if (bitInst.instanceColor) bitInst.instanceColor.needsUpdate = true;
    };
    resetBits();

    const dummy = new THREE.Object3D();
    const clock = new THREE.Clock();
    let flowProgress = 0;
    let drainProgress = 0;
    let pourRemaining = 1.0; // Finite ladle dose so user sees real cling vs runoff!
    let excessRunoffPool = 1.0 - trapEfficiency * 0.82;
    let runoffDrops = 0;
    let puddleRadius = 0.05;
    let hudFrame = 0;
    let animId = 0;

    const animate = () => {
      animId = requestAnimationFrame(animate);
      const rawDt = Math.min(0.033, clock.getDelta());
      const dt = ctrlRef.current.running ? rawDt * (ctrlRef.current.slowMo ? 0.3 : 0.75) : 0;
      const t = clock.elapsedTime;

      if (ctrlRef.current.resetRequested) {
        ctrlRef.current.resetRequested = false;
        flowProgress = 0;
        drainProgress = 0;
        pourRemaining = 1.0;
        excessRunoffPool = 1.0 - trapEfficiency * 0.82;
        runoffDrops = 0;
        puddleRadius = 0.05;
        puddleMesh.visible = false;
        for (const sb of surfaceBeads) sb.slideOffset = 0;
        for (let i = 0; i < drips.length; i++) {
          drips[i].phase = 'growing';
          drips[i].growProgress = -(i * 0.18);
          drips[i].mesh.visible = false;
        }
        resetBits();
      }

      const burstBoost = ctrlRef.current.burstTimer > 0 ? 1.85 : 1.0;
      if (ctrlRef.current.burstTimer > 0) {
        // Refill ladle dose on + Ladle Pour click
        pourRemaining = Math.min(1.0, pourRemaining + rawDt * 0.65);
        excessRunoffPool = Math.min(1.0, excessRunoffPool + rawDt * 0.35 * (1.05 - trapEfficiency * 0.75));
        drainProgress = Math.max(0, drainProgress - rawDt * 0.45);
        ctrlRef.current.burstTimer = Math.max(0, ctrlRef.current.burstTimer - rawDt);
      }

      const isPouring = ctrlRef.current.running && pourRemaining > 0.01;
      if (dt > 0 && pourRemaining > 0) {
        pourRemaining = Math.max(0, pourRemaining - dt * (0.22 - viscNorm * 0.05));
      }

      // Ladle tilts to pour, then rests upright so user can inspect the clinging coat
      const targetTilt = isPouring ? (ctrlRef.current.burstTimer > 0 ? 0.62 : 0.46) : 0.06;
      ladleGroup.rotation.z += (targetTilt - ladleGroup.rotation.z) * Math.min(1, rawDt * 4.5);

      // Advance sauce flow enveloping the 3D pasta, then post-pour drainage for slippery combos
      if (dt > 0) {
        if (isPouring) {
          const flowRate = (0.26 - viscNorm * 0.08) * burstBoost;
          flowProgress = Math.min(1, flowProgress + flowRate * dt);
        } else if (flowProgress > 0.5) {
          // Only slippery/low-trap combos experience noticeable post-pour drainage!
          const maxDrain = Math.max(0.03, (1 - trapEfficiency) * 0.92);
          const drainSpeed = (0.24 - viscNorm * 0.14) * (1 - trapEfficiency * 0.65);
          drainProgress = Math.min(maxDrain, drainProgress + drainSpeed * dt);
        }
      }
      pastaUniforms.uFlow.value = flowProgress;
      pastaUniforms.uDrain.value = drainProgress;

      // Update 3D continuous tapering viscous sauce stream
      const spoutX = ladleGroup.position.x - 0.36;
      const spoutY = ladleGroup.position.y - 0.22;
      const targetY = pastaTopWorldY - 0.06;
      const pourEnv = Math.min(1, pourRemaining * 4.5);
      const streamTopR = (0.048 + viscNorm * 0.058) * pourEnv * (burstBoost > 1 ? 1.28 : 1.0);
      streamMesh.visible = pourEnv > 0.04;
      if (streamMesh.visible) {
        const coilAmp = viscNorm * 0.048; // viscous liquid rope-coiling sway near impact!
        for (let s = 0; s <= STREAM_SEGS; s++) {
          const frac = s / STREAM_SEGS; // 0 = ladle spout, 1 = pasta impact
          const y = spoutY + (targetY - spoutY) * frac;
          // Gravity acceleration thins stream naturally; thin sauces show Rayleigh-Plateau beading
          const gravityThin = 1 / Math.sqrt(1 + frac * (2.6 - viscNorm * 1.4));
          const bead = (1 - viscNorm) * 0.24 * Math.sin(frac * 24 - t * 14) * frac;
          const rad = Math.max(0.008, streamTopR * (gravityThin + bead));
          const cx = spoutX * (1 - frac) + Math.sin(t * 5.2 - frac * 6.0) * coilAmp * frac * frac;
          const cz = Math.cos(t * 4.7 - frac * 6.0) * coilAmp * frac * frac;
          for (let r = 0; r <= STREAM_RAD; r++) {
            const a = (r / STREAM_RAD) * Math.PI * 2;
            const vi = (s * (STREAM_RAD + 1) + r) * 3;
            streamPos[vi] = cx + Math.cos(a) * rad;
            streamPos[vi + 1] = y;
            streamPos[vi + 2] = cz + Math.sin(a) * rad;
          }
        }
        (streamGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        streamGeo.computeVertexNormals();
      }

      // Impact meniscus cap pulses while pouring, then settles into a clinging dome on top
      const impactScale = (0.55 + flowProgress * 0.55) * (0.45 + 0.55 * pourEnv + trapEfficiency * 0.35);
      impactMesh.scale.set(1.35 * impactScale, 0.3 * impactScale, 1.35 * impactScale);
      impactMesh.visible = flowProgress > 0.04;

      // Update 3D clinging sauce beads & ridge pools directly on the pasta vertices!
      for (let i = 0; i < surfaceBeads.length; i++) {
        const sb = surfaceBeads[i];
        const reach = (flowProgress * 1.32 + sb.crevice * 0.28) - (1.0 - sb.heightNorm);
        if (reach <= 0.02) {
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          surfaceBeadInst.setMatrixAt(i, dummy.matrix);
          continue;
        }
        if (!sb.pinned && dt > 0) {
          // Un-pinned beads on smooth/slippery surfaces slowly slide downward and drain off
          const slideSpd = (0.14 - viscNorm * 0.09) * (1.15 - trapEfficiency * 0.75);
          sb.slideOffset = Math.min(0.45, sb.slideOffset + slideSpd * dt);
        }
        const grow = Math.min(1, reach * 2.4);
        const fadeSlide = sb.pinned ? 1.0 : Math.max(0, 1.0 - sb.slideOffset / 0.42);
        const sc = sb.baseScale * grow * fadeSlide * (0.58 + viscNorm * 0.65);
        if (sc <= 0.04) {
          dummy.scale.set(0, 0, 0);
        } else {
          dummy.position.set(sb.pos.x, sb.pos.y - sb.slideOffset, sb.pos.z);
          dummy.quaternion.copy(sb.quat);
          // Pinned beads pool thickly inside ridges/grooves; sliding beads elongate vertically
          dummy.scale.set(
            sc * (1.15 + sb.crevice * 0.55),
            sc * (sb.pinned ? 0.42 + viscNorm * 0.26 : 0.78),
            sc * (1.15 + sb.crevice * 0.55)
          );
        }
        dummy.updateMatrix();
        surfaceBeadInst.setMatrixAt(i, dummy.matrix);
      }
      surfaceBeadInst.instanceMatrix.needsUpdate = true;

      // Update hanging viscous teardrops dripping off underside ONLY while un-clung excess exists!
      const dripSpeed = (0.48 - viscNorm * 0.30) * (1.28 - trapEfficiency * 0.82) * burstBoost;
      for (const d of drips) {
        if (flowProgress < 0.36) {
          d.mesh.visible = false;
          continue;
        }
        if (d.phase === 'growing') {
          if (!isPouring && excessRunoffPool <= 0.02) {
            // High-cling sauces hold a final clinging bead underneath without falling!
            if (d.growProgress > 0.15 && trapEfficiency > 0.45) {
              d.mesh.visible = true;
              const g = Math.min(0.65, d.growProgress);
              d.pos.set(d.anchor.x, d.anchor.y - g * 0.05, d.anchor.z);
              d.mesh.position.copy(d.pos);
              d.mesh.scale.set(0.55 * d.size, 0.72 * d.size, 0.55 * d.size);
            } else {
              d.mesh.visible = false;
            }
            continue;
          }
          d.growProgress += dripSpeed * dt;
          if (d.growProgress <= 0) {
            d.mesh.visible = false;
            continue;
          }
          d.mesh.visible = true;
          const g = Math.min(1, d.growProgress);
          const stretchY = 0.6 + g * (1.05 + viscNorm * 1.1);
          const bulgeXZ = (0.35 + g * 0.65) * d.size;
          d.pos.set(d.anchor.x, d.anchor.y - g * (0.07 + viscNorm * 0.08), d.anchor.z);
          d.mesh.position.copy(d.pos);
          d.mesh.scale.set(bulgeXZ, stretchY * d.size, bulgeXZ);
          if (d.growProgress >= 1) {
            d.phase = 'falling';
            d.vy = -(0.4 + (1 - viscNorm) * 0.8);
            excessRunoffPool = Math.max(0, excessRunoffPool - (0.09 + trapEfficiency * 0.16));
          }
        } else {
          d.vy -= (6.2 - viscNorm * 1.8) * dt;
          d.pos.y += d.vy * dt;
          d.mesh.position.copy(d.pos);
          d.mesh.scale.set(d.size * 0.78, d.size * 1.45, d.size * 0.78);
          if (d.pos.y <= plateY + 0.05) {
            runoffDrops += 1;
            puddleRadius = Math.min(1.42, puddleRadius + (0.048 - trapEfficiency * 0.026));
            puddleMesh.visible = true;
            d.phase = 'growing';
            d.growProgress = -Math.random() * 0.55;
            d.mesh.visible = false;
          }
        }
      }

      if (puddleMesh.visible) {
        const ripple = 1 + Math.sin(t * 5) * 0.012 * (1 - viscNorm * 0.6);
        puddleMesh.scale.set(puddleRadius * ripple, 1 + viscNorm * 0.45, puddleRadius * ripple);
      }

      // Update solid modifier bits riding the pour
      if (bitCount > 0) {
        for (let i = 0; i < bitCount; i++) {
          const b = bits[i];
          if (b.state === 'stream') {
            b.vel.y -= (3.8 - viscNorm * 1.6) * dt;
            b.pos.addScaledVector(b.vel, dt);
            if (b.pos.y <= pastaTopWorldY) {
              const stickProb = b.heavy ? trapEfficiency * (0.35 + pasta.particulateTrap * 0.7) : trapEfficiency;
              if (Math.random() < stickProb) {
                b.state = 'stuck';
                const a = Math.random() * Math.PI * 2;
                const r = 0.15 + Math.random() * 0.55;
                b.pos.set(
                  Math.cos(a) * halfW * r,
                  pastaCenterY + (Math.random() - 0.25) * (pastaMaxY - pastaMinY) * 0.55,
                  Math.sin(a) * halfD * r
                );
              } else {
                b.state = 'plate';
                b.vel.set((Math.random() - 0.5) * 1.2, -0.6, (Math.random() - 0.5) * 1.2);
              }
            }
          } else if (b.state === 'plate') {
            b.vel.y -= 5.5 * dt;
            b.pos.addScaledVector(b.vel, dt);
            if (b.pos.y <= plateY + 0.04) {
              b.pos.y = plateY + 0.04;
              b.vel.set(0, 0, 0);
            }
          }
          dummy.position.copy(b.pos);
          dummy.rotation.copy(b.rot);
          dummy.scale.copy(b.scale);
          dummy.updateMatrix();
          bitInst.setMatrixAt(i, dummy.matrix);
        }
        bitInst.instanceMatrix.needsUpdate = true;
      }

      // Orbit camera
      const c = ctrlRef.current;
      const camX = c.dist * Math.sin(c.theta) * Math.cos(c.phi);
      const camY = c.dist * Math.sin(c.phi) + 0.18;
      const camZ = c.dist * Math.cos(c.theta) * Math.cos(c.phi);
      camera.position.set(camX, camY, camZ);
      camera.lookAt(0, -0.1, 0);

      renderer.render(scene, camera);

      hudFrame++;
      if (hudFrame % 10 === 0) {
        setStats({
          clingPct: Math.round(flowProgress * trapEfficiency * 100),
          creviceFill: Math.round(flowProgress * sim.creviceFillPct),
          runoffDrops,
        });
      }
    };

    animate();

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 640;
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
      plateGeo.dispose();
      plateMat.dispose();
      pastaGeo.dispose();
      pastaMat.dispose();
      bowlGeo.dispose();
      ladleHandleGeo.dispose();
      steelMat.dispose();
      ladleSauceGeo.dispose();
      sauceLiquidMat.dispose();
      streamGeo.dispose();
      impactGeo.dispose();
      surfaceBeadGeo.dispose();
      tearGeo.dispose();
      puddleGeo.dispose();
      bitGeo.dispose();
      bitMat.dispose();
      renderer.dispose();
    };
  }, [pasta, sauce, sim]);

  const onPointerDown = (e: React.PointerEvent) => {
    ctrlRef.current.dragging = true;
    ctrlRef.current.lastX = e.clientX;
    ctrlRef.current.lastY = e.clientY;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!ctrlRef.current.dragging) return;
    const dx = e.clientX - ctrlRef.current.lastX;
    const dy = e.clientY - ctrlRef.current.lastY;
    ctrlRef.current.theta -= dx * 0.008;
    ctrlRef.current.phi = Math.max(-0.08, Math.min(1.3, ctrlRef.current.phi + dy * 0.008));
    ctrlRef.current.lastX = e.clientX;
    ctrlRef.current.lastY = e.clientY;
  };
  const onPointerUp = () => {
    ctrlRef.current.dragging = false;
  };
  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    ctrlRef.current.dist = Math.max(3.2, Math.min(9.0, ctrlRef.current.dist + e.deltaY * 0.004));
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

      <div className="pointer-events-none absolute top-3.5 left-3.5 flex flex-col gap-1">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-black/60 backdrop-blur-md border border-white/10 text-xs">
          <Droplets className="w-3.5 h-3.5 text-[#e05a33]" />
          <span className="font-medium text-[#f5efe6]">
            3D Ladle Pour &amp; Viscous Drip · <span className="text-[#e8b84b]">{pasta.name}</span>
          </span>
        </div>
        <span className="px-2 text-[11px] font-mono-tech text-[#a6998a]">
          Drag to orbit · μ_eff = {sim.effectiveViscosityCp} cP · Gravity flow vs crevice pinning
        </span>
      </div>

      <div className="absolute top-3.5 right-3.5 flex items-center gap-1.5">
        <button
          onClick={() => setSlowMo((s) => !s)}
          className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition ${
            slowMo
              ? 'bg-[#e05a33] text-white border-[#e05a33]'
              : 'bg-black/60 text-[#f5efe6] border-white/10 hover:bg-white/10'
          }`}
          title="Toggle slow motion"
        >
          <Video className="w-3.5 h-3.5" />
          Slow-Mo
        </button>
        <button
          onClick={triggerPourBurst}
          className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#e05a33] hover:bg-[#eb6942] text-white transition shadow-lg shadow-[#e05a33]/20"
        >
          + Ladle Pour
        </button>
        <button
          onClick={() => setRunning((r) => !r)}
          className="p-1.5 rounded-lg bg-black/60 border border-white/10 text-[#f5efe6] hover:bg-white/10 transition"
          title={running ? 'Pause drip' : 'Resume drip'}
        >
          {running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
        </button>
        <button
          onClick={triggerReset}
          className="p-1.5 rounded-lg bg-black/60 border border-white/10 text-[#f5efe6] hover:bg-white/10 transition"
          title="Reset drip simulation"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="pointer-events-none absolute bottom-3.5 left-3.5 right-3.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3 px-3 py-2 rounded-xl bg-black/65 backdrop-blur-md border border-white/10 text-xs font-mono-tech">
          <div>
            <span className="text-[#a6998a] block text-[10px]">CLING CAPTURE</span>
            <span className="text-[#e8b84b] font-semibold">{stats.clingPct}%</span>
          </div>
          <div className="w-px h-6 bg-white/10" />
          <div>
            <span className="text-[#a6998a] block text-[10px]">CREVICE POOL</span>
            <span className="text-[#f5efe6] font-semibold">{stats.creviceFill}%</span>
          </div>
          <div className="w-px h-6 bg-white/10" />
          <div>
            <span className="text-[#a6998a] block text-[10px]">PLATE RUNOFF</span>
            <span className="text-[#e05a33] font-semibold">{stats.runoffDrops} drips</span>
          </div>
        </div>
        <div className="px-3 py-1.5 rounded-xl bg-black/60 border border-white/10 text-[11px] text-[#a6998a]">
          Equilibrium drip cling: <strong className="text-[#f5efe6] font-mono-tech">{sim.dripBreakdown.totalG} g/100g</strong>
        </div>
      </div>
    </div>
  );
};
