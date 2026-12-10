import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Flame, RotateCw, Eye, Layers } from 'lucide-react';
import { PastaShape } from '../data/pastaShapes';
import { SAUCE_MODIFIERS, SauceState } from '../data/sauces';
import { SimulationResult } from '../physics/simulationEngine';
import { createPastaGeometry } from '../three/pastaGeometry';

interface Props {
  pasta: PastaShape;
  sauce: SauceState;
  sim: SimulationResult;
  simTimeS: number;
}

function heatmapColor(t: number): THREE.Color {
  // Scientific dark-indigo -> cyan -> amber -> crimson colormap
  const v = Math.max(0, Math.min(1, t));
  if (v < 0.33) {
    const k = v / 0.33;
    return new THREE.Color().setRGB(0.12 + 0.05 * k, 0.16 + 0.45 * k, 0.42 + 0.38 * k);
  } else if (v < 0.66) {
    const k = (v - 0.33) / 0.33;
    return new THREE.Color().setRGB(0.17 + 0.78 * k, 0.61 + 0.22 * k, 0.8 - 0.65 * k);
  } else {
    const k = (v - 0.66) / 0.34;
    return new THREE.Color().setRGB(0.95 + 0.03 * k, 0.83 - 0.65 * k, 0.15 - 0.05 * k);
  }
}

// Deterministic pseudo-random for stable particle placement
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const Pasta3DViewer: React.FC<Props> = ({ pasta, sauce, sim, simTimeS }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [heatmap, setHeatmap] = useState(false);
  const [autoRotate, setAutoRotate] = useState(true);
  const [wireframe, setWireframe] = useState(false);

  const stateRef = useRef({
    rotX: 0.32,
    rotY: 0.55,
    zoom: 4.4,
    dragging: false,
    lastX: 0,
    lastY: 0,
    autoRotate: true,
  });

  useEffect(() => {
    stateRef.current.autoRotate = autoRotate;
  }, [autoRotate]);

  // Compute current coating fraction from simTimeS
  const timeIdx = Math.min(
    sim.timeline.length - 1,
    Math.max(0, Math.round(simTimeS / 2))
  );
  const currentPoint = sim.timeline[timeIdx] ?? sim.timeline[sim.timeline.length - 1];
  const coatingFrac = Math.min(1, (currentPoint?.tossSaturationPct ?? 85) / 100);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 420;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.set(0, 0.3, stateRef.current.zoom);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Studio culinary lighting
    const ambient = new THREE.HemisphereLight(0xfff5e4, 0x2a1f18, 0.95);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xfff0d8, 1.8);
    keyLight.position.set(4, 6, 5);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xe05a33, 0.85);
    rimLight.position.set(-5, 2, -4);
    scene.add(rimLight);

    const fillLight = new THREE.PointLight(0xffe0a3, 0.65, 16);
    fillLight.position.set(0, -4, 3);
    scene.add(fillLight);

    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    // Build procedural pasta mesh
    const geo = createPastaGeometry(pasta.id);
    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    const normAttr = geo.attributes.normal as THREE.BufferAttribute;
    const crevAttr = geo.attributes.crevice as THREE.BufferAttribute;
    const vertCount = posAttr.count;

    const colors = new Float32Array(vertCount * 3);
    const semolinaBase = new THREE.Color(sauce.bronzeDie ? '#e6c57a' : '#e8be5a');
    const sauceCol = new THREE.Color(sauce.color);
    const sauceDark = sauceCol.clone().multiplyScalar(0.68);

    // Coating intensity scales with film thickness & simulation progress
    const filmNorm = Math.min(1, sim.filmThicknessUm / 480);
    const effectiveCoat = coatingFrac * (0.35 + 0.65 * filmNorm);

    const tmpCol = new THREE.Color();
    for (let i = 0; i < vertCount; i++) {
      const c = crevAttr ? crevAttr.getX(i) : 0.2;
      if (heatmap) {
        // Map local film + crevice pooling to heatmap
        const localThickness = Math.min(1, coatingFrac * (0.22 * filmNorm + 0.88 * c * (sim.creviceFillPct / 100)));
        tmpCol.copy(heatmapColor(localThickness));
      } else {
        // Realistic semolina + rich glossy sauce clinging & pooling in crevices
        const poolBlend = Math.min(1, effectiveCoat * (0.62 + 1.15 * c));
        const deepPool = Math.max(0, c - 0.42) * coatingFrac * 0.78;
        tmpCol.copy(semolinaBase).lerp(sauceCol, poolBlend).lerp(sauceDark, deepPool);
      }
      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: heatmap ? 0.45 : Math.max(0.1, (sauce.bronzeDie ? 0.76 : 0.38) - coatingFrac * 0.56),
      metalness: 0.02,
      clearcoat: heatmap ? 0.1 : coatingFrac * (0.65 + 0.35 * sauce.emulsionCohesion),
      clearcoatRoughness: 0.12,
      side: THREE.DoubleSide,
      wireframe,
    });

    const pastaMesh = new THREE.Mesh(geo, mat);
    rootGroup.add(pastaMesh);

    // 3D glossy clinging sauce meniscus beads nestled inside ridges & crevices
    if (!heatmap && coatingFrac > 0.12) {
      const beadRng = mulberry32(pasta.id.length * 1337 + 19);
      const beadCount = Math.round((28 + 82 * (sim.creviceFillPct / 100)) * coatingFrac);
      const beadGeo = new THREE.SphereGeometry(0.055, 10, 8);
      const beadMat = new THREE.MeshPhysicalMaterial({
        color: sauceCol,
        roughness: 0.1,
        metalness: 0.0,
        clearcoat: 0.92,
        clearcoatRoughness: 0.08,
        transparent: true,
        opacity: 0.94,
      });
      const beadInst = new THREE.InstancedMesh(beadGeo, beadMat, beadCount);
      const bDummy = new THREE.Object3D();
      const bPos = new THREE.Vector3();
      const bNorm = new THREE.Vector3();
      const bUp = new THREE.Vector3(0, 1, 0);
      const bQuat = new THREE.Quaternion();
      let bPlaced = 0;
      let bAttempts = 0;
      while (bPlaced < beadCount && bAttempts < beadCount * 14) {
        bAttempts++;
        const idx = Math.floor(beadRng() * vertCount);
        const c = crevAttr ? crevAttr.getX(idx) : 0.25;
        if (beadRng() > c * 0.95 + 0.18) continue;
        bPos.fromBufferAttribute(posAttr, idx);
        bNorm.fromBufferAttribute(normAttr, idx).normalize();
        const thick = (0.45 + filmNorm * 0.85) * (0.65 + beadRng() * 0.7);
        bDummy.position.copy(bPos).addScaledVector(bNorm, 0.012 * thick);
        bQuat.setFromUnitVectors(bUp, bNorm);
        bDummy.quaternion.copy(bQuat);
        bDummy.scale.set(thick * (1.1 + c * 0.7), thick * 0.42, thick * (1.1 + c * 0.7));
        bDummy.updateMatrix();
        beadInst.setMatrixAt(bPlaced, bDummy.matrix);
        bPlaced++;
      }
      beadInst.count = bPlaced;
      beadInst.instanceMatrix.needsUpdate = true;
      rootGroup.add(beadInst);
    }

    // Scatter 3D particulate inclusions (guanciale, parsley, pepper, etc.) on the pasta surface
    const rng = mulberry32(pasta.id.length * 997 + 42);
    if (!heatmap && coatingFrac > 0.08) {
      for (const retention of sim.particulateRetentions) {
        const mod = retention.modifier;
        const count = Math.round(
          (mod.sizeMm > 4 ? 18 : mod.sizeMm > 2 ? 48 : 85) *
            retention.intensity *
            (retention.retentionPct / 100) *
            coatingFrac
        );
        if (count <= 0) continue;

        let pGeo: THREE.BufferGeometry;
        if (mod.shape === 'cube') {
          pGeo = new THREE.BoxGeometry(0.14, 0.11, 0.12);
        } else if (mod.shape === 'flake') {
          pGeo = new THREE.BoxGeometry(0.11, 0.018, 0.075);
        } else if (mod.shape === 'crumble') {
          pGeo = new THREE.DodecahedronGeometry(0.075, 0);
        } else {
          pGeo = new THREE.SphereGeometry(0.032, 6, 6);
        }

        const pMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(mod.color),
          roughness: 0.42,
          metalness: 0.05,
        });

        const inst = new THREE.InstancedMesh(pGeo, pMat, count);
        const dummy = new THREE.Object3D();
        const vPos = new THREE.Vector3();
        const vNorm = new THREE.Vector3();

        let placed = 0;
        let attempts = 0;
        while (placed < count && attempts < count * 12) {
          attempts++;
          const idx = Math.floor(rng() * vertCount);
          const c = crevAttr ? crevAttr.getX(idx) : 0.2;
          // Heavy chunks strongly prefer crevices/cavities; light flakes cling anywhere
          const preferCrevice = mod.sizeMm > 3.5 ? 0.35 : 0.05;
          if (rng() > c + (1 - preferCrevice)) continue;

          vPos.fromBufferAttribute(posAttr, idx);
          vNorm.fromBufferAttribute(normAttr, idx).normalize();
          const offset = mod.shape === 'cube' ? 0.045 : 0.015;
          dummy.position.copy(vPos).addScaledVector(vNorm, offset);
          dummy.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
          const s = 0.72 + rng() * 0.58;
          dummy.scale.set(s, s, s);
          dummy.updateMatrix();
          inst.setMatrixAt(placed, dummy.matrix);
          placed++;
        }
        inst.count = placed;
        inst.instanceMatrix.needsUpdate = true;
        rootGroup.add(inst);
      }
    }

    // Subtle floating pedestal ring
    const ringGeo = new THREE.RingGeometry(1.45, 1.48, 64);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xe8b84b,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -1.95;
    scene.add(ring);

    let animId = 0;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      if (stateRef.current.autoRotate && !stateRef.current.dragging) {
        stateRef.current.rotY += 0.0065;
      }
      rootGroup.rotation.x = stateRef.current.rotX;
      rootGroup.rotation.y = stateRef.current.rotY;
      camera.position.z = stateRef.current.zoom;
      renderer.render(scene, camera);
    };
    animate();

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 640;
      const h = container.clientHeight || 420;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', onResize);
      geo.dispose();
      mat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      renderer.dispose();
    };
  }, [pasta.id, sauce, sim, coatingFrac, heatmap, wireframe]);

  const onPointerDown = (e: React.PointerEvent) => {
    stateRef.current.dragging = true;
    stateRef.current.lastX = e.clientX;
    stateRef.current.lastY = e.clientY;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!stateRef.current.dragging) return;
    const dx = e.clientX - stateRef.current.lastX;
    const dy = e.clientY - stateRef.current.lastY;
    stateRef.current.rotY += dx * 0.008;
    stateRef.current.rotX = Math.max(-1.4, Math.min(1.4, stateRef.current.rotX + dy * 0.008));
    stateRef.current.lastX = e.clientX;
    stateRef.current.lastY = e.clientY;
  };
  const onPointerUp = () => {
    stateRef.current.dragging = false;
  };
  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    stateRef.current.zoom = Math.max(2.6, Math.min(7.5, stateRef.current.zoom + e.deltaY * 0.003));
  };

  const activeModifierCount = Object.values(sauce.modifiers).filter((v) => v > 0.05).length;

  return (
    <div className="relative w-full h-[430px] rounded-2xl overflow-hidden bg-gradient-to-b from-[#1a1511] via-[#130f0c] to-[#0d0a08] border border-white/10 select-none">
      <div
        ref={mountRef}
        className="w-full h-full cursor-grab active:cursor-grabbing"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
      />

      {/* Top-left geometry badge */}
      <div className="pointer-events-none absolute top-3.5 left-3.5 flex flex-col gap-1">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-black/55 backdrop-blur-md border border-white/10 text-xs">
          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: sauce.color }} />
          <span className="font-medium text-[#f5efe6]">
            {pasta.name} <span className="text-[#a6998a]">· {pasta.region}</span>
          </span>
        </div>
        <div className="px-2.5 py-0.5 text-[11px] font-mono-tech text-[#a6998a]">
          Drag to orbit · Scroll to zoom · {sauce.bronzeDie ? 'Bronze-die rough' : 'Teflon-die smooth'}
        </div>
      </div>

      {/* Top-right view controls */}
      <div className="absolute top-3.5 right-3.5 flex items-center gap-1.5">
        <button
          onClick={() => setHeatmap((v) => !v)}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition ${
            heatmap
              ? 'bg-[#e05a33] text-white border-[#e05a33]'
              : 'bg-black/55 text-[#f5efe6] border-white/10 hover:bg-white/10'
          }`}
          title="Toggle local sauce film & crevice pooling heatmap"
        >
          <Flame className="w-3.5 h-3.5" />
          Heatmap
        </button>
        <button
          onClick={() => setWireframe((v) => !v)}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition ${
            wireframe
              ? 'bg-[#e8b84b] text-[#0f0c0a] border-[#e8b84b]'
              : 'bg-black/55 text-[#f5efe6] border-white/10 hover:bg-white/10'
          }`}
          title="Inspect 3D mesh topology"
        >
          <Layers className="w-3.5 h-3.5" />
          Mesh
        </button>
        <button
          onClick={() => setAutoRotate((v) => !v)}
          className={`p-1.5 rounded-lg border transition ${
            autoRotate
              ? 'bg-white/15 text-[#e8b84b] border-[#e8b84b]/40'
              : 'bg-black/55 text-[#a6998a] border-white/10 hover:bg-white/10'
          }`}
          title="Toggle auto-rotation"
        >
          <RotateCw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Bottom HUD telemetry */}
      <div className="pointer-events-none absolute bottom-3.5 left-3.5 right-3.5 flex flex-wrap items-end justify-between gap-2">
        <div className="flex items-center gap-3 px-3 py-2 rounded-xl bg-black/60 backdrop-blur-md border border-white/10 text-xs font-mono-tech">
          <div>
            <span className="text-[#a6998a] block text-[10px]">FILM THICKNESS</span>
            <span className="text-[#f5efe6] font-semibold">{Math.round(sim.filmThicknessUm * coatingFrac)} µm</span>
          </div>
          <div className="w-px h-6 bg-white/10" />
          <div>
            <span className="text-[#a6998a] block text-[10px]">CREVICE FILL</span>
            <span className="text-[#e8b84b] font-semibold">{Math.round(sim.creviceFillPct * coatingFrac)}%</span>
          </div>
          <div className="w-px h-6 bg-white/10" />
          <div>
            <span className="text-[#a6998a] block text-[10px]">INCLUSIONS</span>
            <span className="text-[#5e9e56] font-semibold">{activeModifierCount} active</span>
          </div>
        </div>

        {heatmap && (
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-black/65 backdrop-blur-md border border-white/10 text-[10px] font-mono-tech">
            <Eye className="w-3 h-3 text-[#a6998a]" />
            <span className="text-[#a6998a]">0.0 mm</span>
            <div
              className="w-24 h-2 rounded-full"
              style={{
                background: 'linear-gradient(90deg, #1f296b, #2b9ccc, #f2d426, #fa2e1a)',
              }}
            />
            <span className="text-[#f5efe6]">1.2+ mm</span>
          </div>
        )}
      </div>
    </div>
  );
};
