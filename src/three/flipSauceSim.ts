import * as THREE from 'three';
import { FLIPSimulator } from '@triforge/fluid-core';

interface InternalFlipParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

interface FLIPInternals {
  _particles: InternalFlipParticle[];
}

export interface PanBowlCollider {
  floorY: (r: number) => number;
  maxRadiusAtY: (y: number) => number;
  maxHeight: number;
}

export interface PastaColliderBody {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  quat: THREE.Quaternion;
  radius: number;
  coating: number;
  airborne: boolean;
}

export interface ClingAnchor {
  hostIdx: number;
  localPos: THREE.Vector3;
  crevice: number;
  life: number;
  maxLife: number;
}

/**
 * Wraps @triforge/fluid-core's FLIPSimulator (Zhu & Bridson 2005 MAC-grid FLIP)
 * with curved sauté-pan bowl collision, moving-pan inertial forces, and two-way
 * pasta cling/release coupling so real 3D liquid sloshes, coats ridges, and drips.
 */
export class PanFlipSauceSim {
  readonly flip: FLIPSimulator;
  readonly maxParticles: number;
  private particles: InternalFlipParticle[];
  private clingMap: Int32Array; // -1 = free FLIP liquid, >=0 = index into clingAnchors
  private clingAnchors: (ClingAnchor | null)[];
  private surfaceSamples: { pos: THREE.Vector3; crevice: number }[];
  private tmpWorld = new THREE.Vector3();
  private tmpRel = new THREE.Vector3();
  private tmpInvQ = new THREE.Quaternion();

  private bowl: PanBowlCollider;
  private visualRadius: number;

  constructor(opts: {
    particleCount: number;
    resolution?: number;
    viscosityNorm: number;
    bowl: PanBowlCollider;
    surfaceSamples: { pos: THREE.Vector3; crevice: number }[];
    visualRadius?: number;
  }) {
    this.maxParticles = opts.particleCount;
    this.bowl = opts.bowl;
    this.surfaceSamples = opts.surfaceSamples;
    this.visualRadius = opts.visualRadius ?? 0.16;
    // Viscosity controls FLIP/PIC blend: thin oils are energetic (0.93), thick ragu is cohesive/damped (0.38)
    const flipRatio = 0.93 - opts.viscosityNorm * 0.55;

    this.flip = new FLIPSimulator({
      resolution: opts.resolution ?? 20,
      domainSize: 5.8,
      origin: [-2.9, -0.12, -2.9],
      particleCount: opts.particleCount,
      flipRatio,
      gravity: [0, -9.8, 0],
      substeps: 1,
      solverMaxIter: 22,
      solverTolerance: 1e-3,
    });

    this.particles = (this.flip as unknown as FLIPInternals)._particles;
    this.clingMap = new Int32Array(opts.particleCount).fill(-1);
    this.clingAnchors = new Array(opts.particleCount).fill(null);
    this.resetPool();
  }

  resetPool() {
    this.particles.length = 0;
    this.clingMap.fill(-1);
    this.clingAnchors.fill(null);

    // Fill the curved sauté pan bottom with a realistic 2-layer simmering sauce pool
    // (deep enough to coat & slosh, shallow enough that golden pasta sits proudly visible)
    const target = this.maxParticles;
    const layers = 2;
    const floorMargin = Math.max(0.11, this.visualRadius * 0.96);
    for (let i = 0; i < target; i++) {
      const layer = i % layers;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * (1.64 + layer * 0.06);
      const floor = this.bowl.floorY(r) + floorMargin;
      this.particles.push({
        x: Math.cos(a) * r,
        y: floor + layer * 0.055 + Math.random() * 0.025,
        z: Math.sin(a) * r,
        vx: 0,
        vy: 0,
        vz: 0,
      });
    }
  }

  setViscosity(viscosityNorm: number) {
    this.flip.parameters.flipRatio = 0.93 - viscosityNorm * 0.55;
  }

  /**
   * Apply a controlled sauté-pan wrist-snap wave impulse to free liquid in the front half of the pan,
   * curling a cohesive 3D FLIP wave up and back over the tumbling pasta without exploding out of frame.
   */
  launchWave(intensity: number, viscosityNorm: number) {
    const power = (1.05 + intensity * 0.75) * (1.0 - viscosityNorm * 0.24);
    for (let i = 0; i < this.particles.length; i++) {
      if (this.clingMap[i] >= 0) continue;
      const p = this.particles[i];
      const frontBias = Math.max(0, Math.min(1, (-p.x + 1.45) / 2.9));
      p.vy = Math.min(2.25, Math.max(p.vy, 0) + power * (0.32 + frontBias * 0.68) * (0.88 + Math.random() * 0.22));
      p.vx = Math.min(2.1, p.vx + (0.55 + frontBias * 0.85) * (0.50 + intensity * 0.30));
      p.vz += -p.z * 0.30 + (Math.random() - 0.5) * 0.18;
    }
  }

  step(
    dt: number,
    localGravity: THREE.Vector3,
    bowl: PanBowlCollider,
    bodies: PastaColliderBody[],
    opts: {
      viscosityNorm: number;
      trapEfficiency: number;
      maxCling: number;
      slipRate: number;
    }
  ): { clungCount: number; detachedThisStep: number } {
    // Feed pan-frame gravity + inertial acceleration into @triforge/fluid-core FLIP
    this.flip.parameters.gravityX = THREE.MathUtils.clamp(localGravity.x, -22, 22);
    this.flip.parameters.gravityY = THREE.MathUtils.clamp(localGravity.y, -24, 14);
    this.flip.parameters.gravityZ = THREE.MathUtils.clamp(localGravity.z, -22, 22);

    // Step the incompressible MAC-grid FLIP solver
    this.flip.step(dt);

    const pts = this.particles;
    const n = pts.length;
    const { viscosityNorm, trapEfficiency, maxCling, slipRate } = opts;
    const maxClungTotal = Math.floor(n * (0.20 + trapEfficiency * 0.44));
    let clungCount = 0;
    let detachedThisStep = 0;

    for (let i = 0; i < n; i++) {
      if (this.clingMap[i] >= 0) clungCount++;
    }

    // Enforce curved pan bowl + two-way pasta cling/detach physics
    const damp = Math.max(0.91, 1.0 - (0.45 + viscosityNorm * 2.2) * dt);
    const maxSpeed = 4.4 - viscosityNorm * 1.3;
    const floorMargin = Math.max(0.12, this.visualRadius * 1.02);
    const wallMargin = Math.max(0.16, this.visualRadius * 1.25);

    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const anchor = this.clingAnchors[i];

      if (anchor) {
        const host = bodies[anchor.hostIdx];
        if (!host) {
          this.clingAnchors[i] = null;
          this.clingMap[i] = -1;
          continue;
        }
        // Compute world position on the pasta piece's surface
        this.tmpWorld.copy(anchor.localPos).applyQuaternion(host.quat).add(host.pos);
        p.x = this.tmpWorld.x;
        p.y = this.tmpWorld.y;
        p.z = this.tmpWorld.z;
        // Never allow clung fluid spheres to poke below the pan floor or through the sloped walls
        const crXZ = Math.hypot(p.x, p.z);
        const cMaxR = Math.max(0.2, bowl.maxRadiusAtY(Math.max(0, p.y - floorMargin * 0.5)) - wallMargin);
        if (crXZ > cMaxR && crXZ > 1e-4) {
          const sc = cMaxR / crXZ;
          p.x *= sc;
          p.z *= sc;
        }
        const cFl = bowl.floorY(Math.min(crXZ, cMaxR)) + floorMargin * 0.92;
        if (p.y < cFl) p.y = cFl;
        p.vx = host.vel.x;
        p.vy = host.vel.y;
        p.vz = host.vel.z;

        // Airborne high-slip combos shed clinging liquid back into the pan as real dripping droplets!
        if (host.airborne) {
          const creviceHold = 0.35 + anchor.crevice * 1.15;
          const shedRate = slipRate * (1.25 - creviceHold * 0.72) * (1.1 - viscosityNorm * 0.55);
          anchor.life += Math.max(0.02, shedRate) * dt;
          if (anchor.life >= anchor.maxLife) {
            // Detach with slight downward slip velocity so SSFR shows real falling drips/trails
            this.clingAnchors[i] = null;
            this.clingMap[i] = -1;
            clungCount--;
            detachedThisStep++;
            p.vy = host.vel.y - 0.55 - (1 - viscosityNorm) * 0.75;
            p.vx = host.vel.x * 0.75;
            p.vz = host.vel.z * 0.75;
          }
        } else {
          // Refresh cling life while bathing in pan
          anchor.life = Math.max(0, anchor.life - dt * 0.8);
        }
        continue;
      }

      // Free FLIP particle: sanitize & damp slightly for sauce viscosity
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) {
        p.x = (Math.random() - 0.5) * 0.8;
        p.y = 0.14;
        p.z = (Math.random() - 0.5) * 0.8;
        p.vx = 0;
        p.vy = 0;
        p.vz = 0;
      }

      p.vx *= damp;
      p.vy *= damp;
      p.vz *= damp;
      const spd = Math.hypot(p.vx, p.vy, p.vz);
      if (spd > maxSpeed) {
        const sc = maxSpeed / spd;
        p.vx *= sc;
        p.vy *= sc;
        p.vz *= sc;
      }

      // Curved sauté-pan bowl containment with full SSFR sphere clearance (zero poke-through)
      let rXZ = Math.hypot(p.x, p.z);
      const maxR = Math.max(0.2, bowl.maxRadiusAtY(Math.max(0, p.y - floorMargin * 0.5)) - wallMargin);
      if (rXZ > maxR && rXZ > 1e-4) {
        const nx = p.x / rXZ;
        const nz = p.z / rXZ;
        p.x = nx * maxR;
        p.z = nz * maxR;
        rXZ = maxR;
        const vn = p.vx * nx + p.vz * nz;
        if (vn > 0) {
          // Flared wall deflects sloshing liquid slightly upward like a real sauté pan lip!
          p.vx -= vn * 1.18 * nx;
          p.vz -= vn * 1.18 * nz;
          p.vy += vn * 0.34;
        }
      }
      const fl = bowl.floorY(rXZ) + floorMargin;
      if (p.y < fl) {
        p.y = fl;
        if (p.vy < 0) p.vy *= -0.08;
        p.vx *= 0.94 - viscosityNorm * 0.14;
        p.vz *= 0.94 - viscosityNorm * 0.14;
      }
      if (p.y > bowl.maxHeight) {
        p.y = bowl.maxHeight;
        if (p.vy > 0) p.vy *= -0.15;
      }

      // Two-way Pasta ↔ Fluid interaction & ridge clinging
      for (let bIdx = 0; bIdx < bodies.length; bIdx++) {
        const b = bodies[bIdx];
        const dx = p.x - b.pos.x;
        const dy = p.y - b.pos.y;
        const dz = p.z - b.pos.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        const reach = b.radius * 1.08;
        if (d2 < reach * reach) {
          // Pasta pushes/stirs the liquid
          p.vx += (b.vel.x - p.vx) * (0.22 + viscosityNorm * 0.35);
          p.vy += (b.vel.y - p.vy) * (0.22 + viscosityNorm * 0.35);
          p.vz += (b.vel.z - p.vz) * (0.22 + viscosityNorm * 0.35);

          // Probabilistic adhesion onto the pasta piece's actual 3D surface vertices!
          if (clungCount < maxClungTotal && this.surfaceSamples.length > 0 && b.coating < maxCling + 0.05) {
            const clingProb = (0.045 + trapEfficiency * 0.16) * (0.65 + viscosityNorm * 0.65);
            if (Math.random() < clingProb) {
              // Pick a surface vertex biased toward crevices/grooves
              const sample = this.surfaceSamples[Math.floor(Math.random() * this.surfaceSamples.length)];
              // Offset slightly outward so SSFR fluid hugs the pasta ridges cleanly
              this.tmpInvQ.copy(b.quat).invert();
              this.tmpRel.set(dx, dy, dz).applyQuaternion(this.tmpInvQ);
              const anchorPos = sample.pos.clone().lerp(this.tmpRel, 0.22);
              this.clingAnchors[i] = {
                hostIdx: bIdx,
                localPos: anchorPos,
                crevice: sample.crevice,
                life: 0,
                maxLife: 0.45 + trapEfficiency * 2.4 + sample.crevice * 1.4,
              };
              this.clingMap[i] = bIdx;
              clungCount++;
              b.coating = Math.min(maxCling, b.coating + 0.018);
              break;
            }
          }
        }
      }
    }

    return { clungCount, detachedThisStep };
  }

  /**
   * Copy pan-local FLIP + clinging particles into world-space buffers for ScreenSpaceFluidRenderer.
   */
  writeWorldParticles(
    outPos: Float32Array,
    outScale: Float32Array,
    panMatrixWorld: THREE.Matrix4,
    viscosityNorm: number,
    poolSurfaceY = -10
  ): number {
    const pts = this.particles;
    const n = pts.length;
    const e = panMatrixWorld.elements;
    const e0 = e[0], e1 = e[1], e2 = e[2];
    const e4 = e[4], e5 = e[5], e6 = e[6];
    const e8 = e[8], e9 = e[9], e10 = e[10];
    const e12 = e[12], e13 = e[13], e14 = e[14];

    const clingScale = 0.72 + viscosityNorm * 0.28;
    let outCount = 0;
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const isClung = this.clingMap[i] >= 0;
      // Skip particles submerged inside the continuous 3D liquid pool mesh (prevents blobby lumps on the smooth pool)
      if (!isClung && p.y < poolSurfaceY) continue;
      const j = outCount * 3;
      outPos[j] = e0 * p.x + e4 * p.y + e8 * p.z + e12;
      outPos[j + 1] = e1 * p.x + e5 * p.y + e9 * p.z + e13;
      outPos[j + 2] = e2 * p.x + e6 * p.y + e10 * p.z + e14;
      // Smoothly emerge from pool surface
      const emerge = isClung ? clingScale : Math.min(1.0, (p.y - poolSurfaceY) * 3.5 + 0.35);
      outScale[outCount] = emerge;
      outCount++;
    }
    return outCount;
  }
}

export interface DripSurfaceSample {
  pos: THREE.Vector3;
  normal: THREE.Vector3;
  crevice: number;
  heightNorm: number;
}

/**
 * Wraps @triforge/fluid-core's FLIPSimulator for the 3D Ladle Pour & Cling Lab.
 * Spawns real 3D liquid particles from the ladle spout, collides them with the
 * 3D pasta geometry (clinging into ridges/crevices vs sliding off smooth walls),
 * drips real 3D droplets from the underside, and pools on the ceramic plate.
 */
export class DripFlipSauceSim {
  readonly flip: FLIPSimulator;
  readonly maxParticles: number;
  private particles: InternalFlipParticle[];
  private state: Uint8Array; // 0 = free/falling/plate, 1 = clinging on pasta, 2 = sliding down pasta
  private clingTimer: Float32Array;
  private clingSampleIdx: Int32Array;
  private pastaSamples: DripSurfaceSample[];
  private plateY: number;
  private plateRadius: number;
  private pastaMinY: number;
  private pastaMaxY: number;
  private pastaRadius: number;
  private spawnAccum = 0;
  public plateHitCount = 0;
  public clungCount = 0;

  constructor(opts: {
    maxParticles: number;
    viscosityNorm: number;
    pastaSamples: DripSurfaceSample[];
    plateY: number;
    plateRadius: number;
    pastaMinY: number;
    pastaMaxY: number;
    pastaRadius: number;
  }) {
    this.maxParticles = opts.maxParticles;
    this.pastaSamples = opts.pastaSamples;
    this.plateY = opts.plateY;
    this.plateRadius = opts.plateRadius;
    this.pastaMinY = opts.pastaMinY;
    this.pastaMaxY = opts.pastaMaxY;
    this.pastaRadius = opts.pastaRadius;

    const flipRatio = 0.92 - opts.viscosityNorm * 0.56;
    this.flip = new FLIPSimulator({
      resolution: 16,
      domainSize: 3.4,
      origin: [-1.7, opts.plateY - 0.16, -1.7],
      particleCount: opts.maxParticles,
      flipRatio,
      gravity: [0, -8.8, 0],
      substeps: 1,
      solverMaxIter: 20,
      solverTolerance: 1e-3,
    });

    this.particles = (this.flip as unknown as FLIPInternals)._particles;
    this.state = new Uint8Array(opts.maxParticles);
    this.clingTimer = new Float32Array(opts.maxParticles);
    this.clingSampleIdx = new Int32Array(opts.maxParticles).fill(-1);
  }

  reset() {
    this.particles.length = 0;
    this.state.fill(0);
    this.clingTimer.fill(0);
    this.clingSampleIdx.fill(-1);
    this.spawnAccum = 0;
    this.plateHitCount = 0;
    this.clungCount = 0;
  }

  step(
    dt: number,
    spoutPos: THREE.Vector3,
    isPouring: boolean,
    burstBoost: number,
    opts: {
      viscosityNorm: number;
      trapEfficiency: number;
    }
  ): { activeCount: number; clungCount: number; plateCount: number } {
    const { viscosityNorm, trapEfficiency } = opts;
    this.flip.parameters.flipRatio = 0.92 - viscosityNorm * 0.56;

    // Spawn continuous 3D ribbon stream from ladle spout
    if (isPouring && this.particles.length < this.maxParticles) {
      const rate = (260 - viscosityNorm * 70) * burstBoost;
      this.spawnAccum += rate * dt;
      const toSpawn = Math.min(24, Math.floor(this.spawnAccum));
      this.spawnAccum -= toSpawn;
      const spoutRad = 0.028 + viscosityNorm * 0.018;
      for (let k = 0; k < toSpawn && this.particles.length < this.maxParticles; k++) {
        const a = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.random()) * spoutRad;
        const idx = this.particles.length;
        this.particles.push({
          x: spoutPos.x + Math.cos(a) * r,
          y: spoutPos.y - Math.random() * 0.04,
          z: spoutPos.z + Math.sin(a) * r,
          vx: -0.42 + (Math.random() - 0.5) * 0.14,
          vy: -1.1 - (1 - viscosityNorm) * 0.6,
          vz: (Math.random() - 0.5) * 0.14,
        });
        this.state[idx] = 0;
        this.clingTimer[idx] = 0;
      }
    }

    if (this.particles.length > 0) {
      this.flip.step(dt);
    }

    const pts = this.particles;
    const n = pts.length;
    const samples = this.pastaSamples;
    const sampleCount = samples.length;
    const maxClung = Math.floor(this.maxParticles * (0.14 + trapEfficiency * 0.58));
    const damp = Math.max(0.9, 1.0 - (0.3 + viscosityNorm * 2.2) * dt);
    const hitR2 = (this.pastaRadius * 1.15) * (this.pastaRadius * 1.15);
    const surfR2 = 0.19 * 0.19;

    let clung = 0;
    let onPlate = 0;

    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const st = this.state[i];

      if (st === 1) {
        // Clung to pasta ridge/crevice: stay pinned to exact 3D surface sample!
        const sIdx = this.clingSampleIdx[i];
        if (sIdx >= 0 && sIdx < sampleCount) {
          const sp = samples[sIdx];
          p.x = sp.pos.x + sp.normal.x * 0.036;
          p.y = sp.pos.y + sp.normal.y * 0.036;
          p.z = sp.pos.z + sp.normal.z * 0.036;
        }
        p.vx = 0;
        p.vy = 0;
        p.vz = 0;
        // Excess or low-trap sauce slowly releases into sliding droplets
        this.clingTimer[i] -= dt * (0.55 - trapEfficiency * 0.42) * (1.15 - viscosityNorm * 0.62);
        if (this.clingTimer[i] <= 0) {
          this.state[i] = 2;
          this.clingSampleIdx[i] = -1;
        }
        clung++;
        continue;
      }

      if (st === 2) {
        // Sliding down the curved pasta wall toward the underside drip point
        p.vy = Math.max(-1.6, p.vy - (3.2 - viscosityNorm * 2.1) * dt);
        p.vx *= 0.86;
        p.vz *= 0.86;
        if (p.y < this.pastaMinY - 0.04) {
          this.state[i] = 0; // Pinched off underside as a falling teardrop!
        }
        continue;
      }

      // Free FLIP particle
      p.vx *= damp;
      p.vy *= damp;
      p.vz *= damp;

      // Check collision against the 3D pasta piece
      if (sampleCount > 0 && p.y >= this.pastaMinY - 0.08 && p.y <= this.pastaMaxY + 0.14) {
        const dCenter2 = p.x * p.x + p.y * p.y + p.z * p.z;
        if (dCenter2 < hitR2) {
          // Find closest sampled surface point (strided fast search)
          let bestDist2 = surfR2;
          let bestIdx = -1;
          const stride = 2;
          const start = i % stride;
          for (let s = start; s < sampleCount; s += stride) {
            const sp = samples[s].pos;
            const dx = p.x - sp.x;
            const dy = p.y - sp.y;
            const dz = p.z - sp.z;
            const dd = dx * dx + dy * dy + dz * dz;
            if (dd < bestDist2) {
              bestDist2 = dd;
              bestIdx = s;
            }
          }
          if (bestIdx >= 0) {
            const sp = samples[bestIdx];
            // Push onto outer surface of pasta
            p.x = sp.pos.x + sp.normal.x * 0.045;
            p.y = sp.pos.y + sp.normal.y * 0.045;
            p.z = sp.pos.z + sp.normal.z * 0.045;
            const clingChance = trapEfficiency * (0.34 + sp.crevice * 0.62) * (0.52 + viscosityNorm * 0.48);
            if (clung < maxClung && Math.random() < clingChance) {
              this.state[i] = 1;
              this.clingSampleIdx[i] = bestIdx;
              this.clingTimer[i] = 0.85 + trapEfficiency * 3.6 + sp.crevice * 2.4;
              p.vx = 0;
              p.vy = 0;
              p.vz = 0;
              clung++;
              continue;
            } else {
              // Deflect tangentially along pasta surface & slide down toward plate
              this.state[i] = 2;
              this.clingSampleIdx[i] = -1;
              p.vx = sp.normal.x * 0.35 + (Math.random() - 0.5) * 0.15;
              p.vy = -0.55 - (1 - viscosityNorm) * 0.55;
              p.vz = sp.normal.z * 0.35 + (Math.random() - 0.5) * 0.15;
              continue;
            }
          }
        }
      }

      // Ceramic plate collision & glossy visible puddle spreading (cleared above plate floor for SSFR)
      const rXZ = Math.hypot(p.x, p.z);
      const plateFloor = this.plateY + 0.095 + Math.max(0, (rXZ - 0.95) * 0.12);
      if (p.y <= plateFloor) {
        p.y = plateFloor;
        if (p.vy < -0.25) {
          // Splash radially outward slightly on impact
          const ang = rXZ > 0.01 ? Math.atan2(p.z, p.x) : Math.random() * Math.PI * 2;
          const splash = Math.min(0.65, -p.vy * (0.16 - viscosityNorm * 0.09));
          p.vx += Math.cos(ang) * splash;
          p.vz += Math.sin(ang) * splash;
        }
        p.vy = 0;
        p.vx *= 0.88 - viscosityNorm * 0.22;
        p.vz *= 0.88 - viscosityNorm * 0.22;
        onPlate++;
      }
      if (rXZ > this.plateRadius) {
        const sc = this.plateRadius / rXZ;
        p.x *= sc;
        p.z *= sc;
        p.vx *= -0.15;
        p.vz *= -0.15;
      }
    }

    this.clungCount = clung;
    this.plateHitCount = onPlate;
    return { activeCount: n, clungCount: clung, plateCount: onPlate };
  }

  writeWorldParticles(outPos: Float32Array, outScale: Float32Array, viscosityNorm: number): number {
    const pts = this.particles;
    const n = pts.length;
    const clingScale = 0.72 + viscosityNorm * 0.22;
    let outCount = 0;
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      // Continuous 3D ribbon handles the pouring stream above pasta and continuous puddle mesh handles plate;
      // SSFR renders real 3D clinging film & falling underside drips!
      if (this.state[i] === 0 && (p.y > this.pastaMaxY + 0.04 || p.y <= this.plateY + 0.12)) continue;
      const j = outCount * 3;
      outPos[j] = p.x;
      outPos[j + 1] = p.y;
      outPos[j + 2] = p.z;
      outScale[outCount] = this.state[i] === 1 ? clingScale : 0.92;
      outCount++;
    }
    return outCount;
  }
}

