import * as THREE from 'three';
import { GeometryKind } from '../data/pastaShapes';

/**
 * Generates a procedural 3D BufferGeometry for any of the 32 pasta shapes.
 * Every geometry has real volumetric wall thickness (no paper-thin ribbons) and
 * includes a custom vertex attribute `crevice` (float in 0..1) indicating how
 * deeply recessed/grooved/cupped each vertex is for sauce pooling & heatmaps.
 */

function buildParametricSurface(
  uSegs: number,
  vSegs: number,
  fn: (u: number, v: number) => [number, number, number, number],
  closedU = false,
  closedV = false
): THREE.BufferGeometry {
  const positions: number[] = [];
  const crevices: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const cols = uSegs + 1;

  for (let iv = 0; iv <= vSegs; iv++) {
    const v = closedV && iv === vSegs ? 0 : iv / vSegs;
    for (let iu = 0; iu <= uSegs; iu++) {
      const u = closedU && iu === uSegs ? 0 : iu / uSegs;
      const [x, y, z, c] = fn(u, v);
      positions.push(x, y, z);
      crevices.push(Math.max(0, Math.min(1, c)));
      uvs.push(iu / uSegs, iv / vSegs);
    }
  }

  for (let iv = 0; iv < vSegs; iv++) {
    const row = iv * cols;
    const nextRow = (iv + 1) * cols;
    for (let iu = 0; iu < uSegs; iu++) {
      const a = row + iu;
      const b = a + 1;
      const c = nextRow + iu;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('crevice', new THREE.Float32BufferAttribute(crevices, 1));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Solidifies any open or partially-open parametric surface into a real 3D
 * thick dough shell with front face, back face, and stitched solid rim walls.
 */
function buildThickSurface(
  uSegs: number,
  vSegs: number,
  fn: (u: number, v: number) => [number, number, number, number],
  thickness: number | ((u: number, v: number) => number),
  closedU = false,
  closedV = false
): THREE.BufferGeometry {
  const base = buildParametricSurface(uSegs, vSegs, fn, closedU, closedV);
  const posArr = base.attributes.position.array as Float32Array;
  const normArr = base.attributes.normal.array as Float32Array;
  const crevArr = base.attributes.crevice.array as Float32Array;
  const cols = uSegs + 1;
  const count = (uSegs + 1) * (vSegs + 1);

  const frontPos = new Float32Array(count * 3);
  const backPos = new Float32Array(count * 3);
  const frontCrev = new Float32Array(count);
  const backCrev = new Float32Array(count);

  for (let iv = 0; iv <= vSegs; iv++) {
    const v = iv / vSegs;
    for (let iu = 0; iu <= uSegs; iu++) {
      const u = iu / uSegs;
      const idx = iv * cols + iu;
      const i3 = idx * 3;
      const halfT = (typeof thickness === 'function' ? thickness(u, v) : thickness) * 0.5;
      const nx = normArr[i3];
      const ny = normArr[i3 + 1];
      const nz = normArr[i3 + 2];
      frontPos[i3] = posArr[i3] + nx * halfT;
      frontPos[i3 + 1] = posArr[i3 + 1] + ny * halfT;
      frontPos[i3 + 2] = posArr[i3 + 2] + nz * halfT;
      backPos[i3] = posArr[i3] - nx * halfT;
      backPos[i3 + 1] = posArr[i3 + 1] - ny * halfT;
      backPos[i3 + 2] = posArr[i3 + 2] - nz * halfT;
      frontCrev[idx] = crevArr[idx];
      backCrev[idx] = crevArr[idx];
    }
  }

  const parts: THREE.BufferGeometry[] = [];

  // Front shell
  const frontGeo = new THREE.BufferGeometry();
  frontGeo.setAttribute('position', new THREE.BufferAttribute(frontPos, 3));
  frontGeo.setAttribute('crevice', new THREE.BufferAttribute(frontCrev, 1));
  frontGeo.setIndex(base.getIndex()!.clone());
  frontGeo.computeVertexNormals();
  parts.push(frontGeo);

  // Back shell (reversed winding)
  const backIdx = new Uint32Array(base.getIndex()!.count);
  const srcIdx = base.getIndex()!.array;
  for (let i = 0; i < srcIdx.length; i += 3) {
    backIdx[i] = srcIdx[i];
    backIdx[i + 1] = srcIdx[i + 2];
    backIdx[i + 2] = srcIdx[i + 1];
  }
  const backGeo = new THREE.BufferGeometry();
  backGeo.setAttribute('position', new THREE.BufferAttribute(backPos, 3));
  backGeo.setAttribute('crevice', new THREE.BufferAttribute(backCrev, 1));
  backGeo.setIndex(new THREE.BufferAttribute(backIdx, 1));
  backGeo.computeVertexNormals();
  parts.push(backGeo);

  // Helper to stitch an open boundary edge between frontPos and backPos
  const stitchEdge = (ringIndices: number[], flip: boolean) => {
    const n = ringIndices.length;
    const ePos = new Float32Array(n * 2 * 3);
    const eCrev = new Float32Array(n * 2);
    const eIdx: number[] = [];
    for (let k = 0; k < n; k++) {
      const vi = ringIndices[k];
      const v3 = vi * 3;
      const fOut = k * 2 * 3;
      const bOut = (k * 2 + 1) * 3;
      ePos[fOut] = frontPos[v3];
      ePos[fOut + 1] = frontPos[v3 + 1];
      ePos[fOut + 2] = frontPos[v3 + 2];
      ePos[bOut] = backPos[v3];
      ePos[bOut + 1] = backPos[v3 + 1];
      ePos[bOut + 2] = backPos[v3 + 2];
      eCrev[k * 2] = Math.min(1, crevArr[vi] * 0.75 + 0.12);
      eCrev[k * 2 + 1] = Math.min(1, crevArr[vi] * 0.75 + 0.12);
    }
    for (let k = 0; k < n - 1; k++) {
      const f0 = k * 2;
      const b0 = f0 + 1;
      const f1 = f0 + 2;
      const b1 = f0 + 3;
      if (flip) {
        eIdx.push(f0, b0, f1, f1, b0, b1);
      } else {
        eIdx.push(f0, f1, b0, f1, b1, b0);
      }
    }
    const edgeGeo = new THREE.BufferGeometry();
    edgeGeo.setAttribute('position', new THREE.BufferAttribute(ePos, 3));
    edgeGeo.setAttribute('crevice', new THREE.BufferAttribute(eCrev, 1));
    edgeGeo.setIndex(eIdx);
    edgeGeo.computeVertexNormals();
    parts.push(edgeGeo);
  };

  if (!closedV) {
    // Bottom edge (iv = 0)
    const bot: number[] = [];
    for (let iu = 0; iu <= uSegs; iu++) bot.push(iu);
    stitchEdge(bot, false);
    // Top edge (iv = vSegs)
    const top: number[] = [];
    for (let iu = 0; iu <= uSegs; iu++) top.push(vSegs * cols + iu);
    stitchEdge(top, true);
  }
  if (!closedU) {
    // Left edge (iu = 0)
    const left: number[] = [];
    for (let iv = 0; iv <= vSegs; iv++) left.push(iv * cols);
    stitchEdge(left, true);
    // Right edge (iu = uSegs)
    const right: number[] = [];
    for (let iv = 0; iv <= vSegs; iv++) right.push(iv * cols + uSegs);
    stitchEdge(right, false);
  }

  base.dispose();
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}

/**
 * Adds solid flat end caps to a closed-cross-section parametric tube
 * (where u wraps around the circumference and v runs along length, or vice versa).
 */
function capSolidTube(
  uSegs: number,
  vSegs: number,
  fn: (u: number, v: number) => [number, number, number, number],
  ringIsU = true
): THREE.BufferGeometry {
  const body = buildParametricSurface(uSegs, vSegs, fn, ringIsU, !ringIsU);
  const posArr = body.attributes.position.array as Float32Array;
  const cols = uSegs + 1;

  const makeDiskCap = (endIdx: number, flip: boolean) => {
    const ringCount = ringIsU ? uSegs : vSegs;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    const ringPts: [number, number, number][] = [];
    for (let k = 0; k < ringCount; k++) {
      const vi = ringIsU ? endIdx * cols + k : k * cols + endIdx;
      const x = posArr[vi * 3];
      const y = posArr[vi * 3 + 1];
      const z = posArr[vi * 3 + 2];
      ringPts.push([x, y, z]);
      cx += x;
      cy += y;
      cz += z;
    }
    cx /= ringCount;
    cy /= ringCount;
    cz /= ringCount;

    const cPos = new Float32Array((ringCount + 1) * 3);
    const cCrev = new Float32Array(ringCount + 1);
    cPos[0] = cx;
    cPos[1] = cy;
    cPos[2] = cz;
    cCrev[0] = 0.28;
    for (let k = 0; k < ringCount; k++) {
      cPos[(k + 1) * 3] = ringPts[k][0];
      cPos[(k + 1) * 3 + 1] = ringPts[k][1];
      cPos[(k + 1) * 3 + 2] = ringPts[k][2];
      cCrev[k + 1] = 0.25;
    }
    const idx: number[] = [];
    for (let k = 0; k < ringCount; k++) {
      const a = k + 1;
      const b = ((k + 1) % ringCount) + 1;
      if (flip) idx.push(0, b, a);
      else idx.push(0, a, b);
    }
    const cap = new THREE.BufferGeometry();
    cap.setAttribute('position', new THREE.BufferAttribute(cPos, 3));
    cap.setAttribute('crevice', new THREE.BufferAttribute(cCrev, 1));
    cap.setIndex(idx);
    cap.computeVertexNormals();
    return cap;
  };

  const cap0 = makeDiskCap(0, !ringIsU);
  const cap1 = makeDiskCap(ringIsU ? vSegs : uSegs, ringIsU);
  const merged = mergeGeometries([body, cap0, cap1]);
  body.dispose();
  cap0.dispose();
  cap1.dispose();
  return merged;
}

function mergeGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;
  for (const g of geos) {
    totalVerts += g.attributes.position.count;
    totalIndices += g.index ? g.index.count : g.attributes.position.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const crevices = new Float32Array(totalVerts);
  const indices = new Uint32Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;
  for (const g of geos) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const pos = g.attributes.position.array as Float32Array;
    const norm = g.attributes.normal.array as Float32Array;
    const crev = g.attributes.crevice
      ? (g.attributes.crevice.array as Float32Array)
      : new Float32Array(g.attributes.position.count).fill(0.2);

    positions.set(pos, vOffset * 3);
    normals.set(norm, vOffset * 3);
    crevices.set(crev, vOffset);

    if (g.index) {
      const idx = g.index.array;
      for (let i = 0; i < idx.length; i++) {
        indices[iOffset + i] = idx[i] + vOffset;
      }
      iOffset += idx.length;
    } else {
      for (let i = 0; i < g.attributes.position.count; i++) {
        indices[iOffset + i] = i + vOffset;
      }
      iOffset += g.attributes.position.count;
    }
    vOffset += g.attributes.position.count;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('crevice', new THREE.BufferAttribute(crevices, 1));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

function buildHollowTube(
  length: number,
  outerR: number,
  innerR: number,
  ridgeCount: number,
  ridgeAmp: number,
  diagCut = 0,
  uSegs = 80,
  vSegs = 24
): THREE.BufferGeometry {
  const outer = buildParametricSurface(
    uSegs,
    vSegs,
    (u, v) => {
      const theta = u * Math.PI * 2;
      const wave = ridgeCount > 0 ? Math.cos(theta * ridgeCount) : 0;
      const r = outerR + ridgeAmp * wave;
      const yBase = (v - 0.5) * length;
      const cutShift = diagCut * Math.cos(theta) * (v - 0.5) * 2;
      const y = yBase + cutShift * 0.45;
      const crevice = ridgeCount > 0 ? (1 - wave) * 0.45 : 0.12;
      return [r * Math.cos(theta), y, r * Math.sin(theta), crevice];
    },
    true,
    false
  );

  const inner = buildParametricSurface(
    uSegs,
    vSegs,
    (u, v) => {
      const theta = (1 - u) * Math.PI * 2;
      const yBase = (v - 0.5) * length;
      const cutShift = diagCut * Math.cos(theta) * (v - 0.5) * 2;
      const y = yBase + cutShift * 0.45;
      const endFade = 1 - Math.abs(v - 0.5) * 0.35;
      return [innerR * Math.cos(theta), y, innerR * Math.sin(theta), 0.72 + 0.25 * endFade];
    },
    true,
    false
  );

  const makeCap = (vEnd: number, flip: boolean) =>
    buildParametricSurface(
      uSegs,
      2,
      (u, rFrac) => {
        const theta = (flip ? 1 - u : u) * Math.PI * 2;
        const wave = ridgeCount > 0 ? Math.cos(theta * ridgeCount) : 0;
        const rOut = outerR + ridgeAmp * wave;
        const r = innerR + (rOut - innerR) * rFrac;
        const yBase = (vEnd - 0.5) * length;
        const cutShift = diagCut * Math.cos(theta) * (vEnd - 0.5) * 2;
        return [r * Math.cos(theta), yBase + cutShift * 0.45, r * Math.sin(theta), 0.32];
      },
      true,
      false
    );

  const merged = mergeGeometries([outer, inner, makeCap(1, false), makeCap(0, true)]);
  outer.dispose();
  inner.dispose();
  return merged;
}

function buildHelixTube(
  turns: number,
  helixR: number,
  tubeR: number,
  height: number,
  ridgeCount: number,
  taper = 0
): THREE.BufferGeometry {
  return capSolidTube(
    96,
    28,
    (u, v) => {
      const t = u * turns * Math.PI * 2;
      const hr = helixR * (1 - taper * u);
      const cx = hr * Math.cos(t);
      const cz = hr * Math.sin(t);
      const cy = (u - 0.5) * height;

      const tx = -hr * Math.sin(t);
      const tz = hr * Math.cos(t);
      const ty = height / (turns * Math.PI * 2);
      const tLen = Math.hypot(tx, ty, tz) || 1;
      const nx = -Math.cos(t);
      const nz = -Math.sin(t);
      const ny = 0;
      const bx = (ty * nz - tz * ny) / tLen;
      const by = (tz * nx - tx * nz) / tLen;
      const bz = (tx * ny - ty * nx) / tLen;

      const phi = v * Math.PI * 2;
      const ridge = ridgeCount > 0 ? Math.cos(phi * ridgeCount) : 0;
      const r = tubeR * (1 - taper * 0.32 * u) + (ridgeCount > 0 ? 0.036 * ridge : 0);

      const px = cx + r * (Math.cos(phi) * nx + Math.sin(phi) * bx);
      const py = cy + r * (Math.cos(phi) * ny + Math.sin(phi) * by);
      const pz = cz + r * (Math.cos(phi) * nz + Math.sin(phi) * bz);

      const innerCrev = Math.max(0, Math.cos(phi)) * 0.65 + (1 - ridge) * 0.25;
      return [px, py, pz, Math.min(1, 0.18 + innerCrev)];
    },
    false
  );
}

export function createPastaGeometry(kind: GeometryKind): THREE.BufferGeometry {
  switch (kind) {
    case 'rigatoni':
      return buildHollowTube(2.45, 0.82, 0.54, 24, 0.052, 0);

    case 'mezze_maniche':
      return buildHollowTube(1.65, 0.86, 0.58, 22, 0.055, 0);

    case 'penne_rigate':
      return buildHollowTube(2.75, 0.56, 0.33, 18, 0.042, 0.55);

    case 'penne_lisce':
      return buildHollowTube(2.75, 0.56, 0.33, 0, 0, 0.55);

    case 'paccheri':
      return buildHollowTube(2.35, 1.08, 0.82, 0, 0, 0);

    case 'cavatappi':
      return buildHelixTube(2.2, 0.48, 0.32, 2.7, 16, 0);

    case 'vesuvio':
      return buildHelixTube(3.4, 0.88, 0.28, 2.2, 8, 0.78);

    case 'fusilli': {
      // Thick 3-blade twisted corkscrew with capped ends
      return capSolidTube(
        84,
        60,
        (u, v) => {
          const theta = u * Math.PI * 2;
          const y = (v - 0.5) * 3.0;
          const twist = v * Math.PI * 5.0;
          const angle = theta + twist;
          const lobe = Math.cos(3 * theta);
          const r = 0.34 + 0.38 * Math.pow(0.5 + 0.5 * lobe, 1.45);
          const crevice = Math.pow(0.5 - 0.5 * lobe, 0.85) * 0.92;
          return [r * Math.cos(angle), y, r * Math.sin(angle), crevice];
        },
        true
      );
    }

    case 'gemelli': {
      // Twin chunky twisted S-strands with capped ends
      const strand = (phase: number) =>
        capSolidTube(
          64,
          22,
          (u, v) => {
            const y = (u - 0.5) * 3.0;
            const twist = u * Math.PI * 4.4 + phase;
            const cx = 0.26 * Math.cos(twist);
            const cz = 0.26 * Math.sin(twist);
            const phi = v * Math.PI * 2;
            const r = 0.26;
            const px = cx + r * Math.cos(phi);
            const pz = cz + r * Math.sin(phi);
            const distFromCenter = Math.hypot(px, pz);
            const crevice = Math.max(0, 1 - distFromCenter / 0.48) * 0.88;
            return [px, y, pz, crevice];
          },
          false
        );
      return mergeGeometries([strand(0), strand(Math.PI)]);
    }

    case 'trofie': {
      // Plump tapered hand-rolled Ligurian twist
      return capSolidTube(
        68,
        56,
        (u, v) => {
          const y = (v - 0.5) * 3.1;
          const taper = Math.sin(v * Math.PI);
          const theta = u * Math.PI * 2;
          const twist = v * Math.PI * 6.2;
          const wave = Math.cos(2 * theta);
          const r = (0.1 + 0.36 * Math.pow(taper, 0.65)) * (0.76 + 0.34 * wave);
          const angle = theta + twist;
          const crevice = (0.5 - 0.5 * wave) * 0.85 + (1 - taper) * 0.1;
          return [r * Math.cos(angle), y, r * Math.sin(angle), crevice];
        },
        true
      );
    }

    case 'casarecce': {
      // Thick Sicilian S-scroll rolled dough strip
      return buildThickSurface(
        60,
        40,
        (u, v) => {
          const y = (v - 0.5) * 3.0;
          const s = (u - 0.5) * 2;
          const t = s * Math.PI * 1.4;
          const sx = s > 0 ? 0.27 * Math.sin(t) + 0.21 : 0.27 * Math.sin(t) - 0.21;
          const sz = s > 0 ? 0.27 * (1 - Math.cos(t)) : -0.27 * (1 - Math.cos(t));
          const slightTwist = (v - 0.5) * 0.55;
          const rx = sx * Math.cos(slightTwist) - sz * Math.sin(slightTwist);
          const rz = sx * Math.sin(slightTwist) + sz * Math.cos(slightTwist);
          const crevice = Math.abs(s) > 0.35 ? 0.85 : 0.28;
          return [rx * 1.38, y, rz * 1.38, crevice];
        },
        0.15
      );
    }

    case 'strozzapreti': {
      // Thick elongated hand-twisted dough scroll
      return buildThickSurface(
        56,
        48,
        (u, v) => {
          const y = (v - 0.5) * 3.2;
          const s = (u - 0.5) * Math.PI * 1.62;
          const r = 0.38;
          const lx = r * Math.cos(s);
          const lz = r * Math.sin(s) * 0.85;
          const twist = v * Math.PI * 3.2;
          const x = lx * Math.cos(twist) - lz * Math.sin(twist);
          const z = lx * Math.sin(twist) + lz * Math.cos(twist);
          const crevice = Math.abs(u - 0.5) < 0.32 ? 0.82 : 0.25;
          return [x * 1.28, y, z * 1.28, crevice];
        },
        0.16
      );
    }

    case 'spaghetti':
    case 'capellini':
    case 'linguine':
    case 'bucatini': {
      // Substantial capped bundle of 5 curved strands
      const isHollow = kind === 'bucatini';
      const baseR =
        kind === 'capellini' ? 0.095 : kind === 'spaghetti' ? 0.155 : kind === 'linguine' ? 0.19 : 0.22;
      const flatY = kind === 'linguine' ? 0.56 : 1;
      const offsets = [
        [0, 0],
        [0.4, 0.22],
        [-0.38, 0.2],
        [0.22, -0.36],
        [-0.24, -0.32],
      ];
      const strands = offsets.map(([ox, oz], idx) =>
        capSolidTube(
          52,
          18,
          (u, v) => {
            const y = (u - 0.5) * 3.6;
            const bendX = Math.sin(u * Math.PI * 1.4 + idx * 0.7) * 0.24 + ox;
            const bendZ = Math.cos(u * Math.PI * 1.1 + idx * 0.9) * 0.2 + oz;
            const phi = v * Math.PI * 2;
            const px = bendX + baseR * Math.cos(phi);
            const pz = bendZ + baseR * flatY * Math.sin(phi);
            const centerProx = Math.max(0, 1 - Math.hypot(px, pz) / 0.82);
            const crevice = (isHollow ? 0.36 : 0.12) + centerProx * 0.32;
            return [px, y, pz, crevice];
          },
          false
        )
      );
      return mergeGeometries(strands);
    }

    case 'tagliatelle':
    case 'pappardelle':
    case 'mafaldine': {
      // Real volumetric egg-pasta ribbons with visible dough thickness!
      const width = kind === 'pappardelle' ? 1.18 : kind === 'mafaldine' ? 0.82 : 0.58;
      const ruffled = kind === 'mafaldine';
      const doughThick = kind === 'pappardelle' ? 0.12 : 0.11;
      return buildThickSurface(
        72,
        24,
        (u, v) => {
          const t = u * Math.PI * 2.1;
          const s = (v - 0.5) * 2;
          const cx = Math.sin(t) * 0.62;
          const cy = (u - 0.5) * 3.1;
          const cz = Math.cos(t * 0.7) * 0.35;
          const ruffleAmp = ruffled ? Math.pow(Math.abs(s), 1.55) * 0.24 * Math.sin(u * Math.PI * 24) : 0;
          const x = cx + s * width * 0.55;
          const z = cz + ruffleAmp + Math.sin(s * Math.PI) * 0.06;
          const crevice = ruffled
            ? Math.pow(Math.abs(s), 1.2) * (0.5 + 0.5 * Math.cos(u * Math.PI * 24)) * 0.95
            : 0.22 + (1 - Math.abs(s)) * 0.22;
          return [x, cy, z, crevice];
        },
        doughThick
      );
    }

    case 'conchiglie': {
      // Chunky ridged concave seashell with real wall thickness
      return buildThickSurface(
        60,
        40,
        (u, v) => {
          const theta = (u - 0.5) * Math.PI * 1.48;
          const yNorm = (v - 0.5) * 2;
          const taper = Math.sqrt(Math.max(0.05, 1 - yNorm * yNorm * 0.92));
          const ridge = Math.cos(theta * 14);
          const r = 0.95 * taper + 0.048 * ridge * taper;
          const x = r * Math.sin(theta);
          const z = -r * Math.cos(theta) * 0.85;
          const y = yNorm * 1.38;
          const insideBowl = Math.max(0, Math.cos(theta)) * taper;
          const crevice = Math.min(1, 0.25 + insideBowl * 0.62 + (1 - ridge) * 0.18);
          return [x, y, z, crevice];
        },
        0.16
      );
    }

    case 'orecchiette': {
      // Thick thumb-pressed Pugliese dough dome (thicker rim, thinner center)
      return buildThickSurface(
        56,
        28,
        (u, v) => {
          const theta = u * Math.PI * 2;
          const r = 0.04 + v * 1.12;
          const dome = -0.62 * (1 - v * v) + 0.14 * Math.pow(v, 3);
          const dimple = 0.03 * Math.sin(theta * 10) * v;
          const x = r * Math.cos(theta);
          const z = r * Math.sin(theta);
          const y = dome + dimple;
          const crevice = (1 - v * 0.8) * 0.85;
          return [x, y, z, crevice];
        },
        (_u, v) => 0.14 + v * 0.12,
        true,
        false
      );
    }

    case 'farfalle': {
      // Thick pinched bowtie (extra plump at the folded center pinch!)
      return buildThickSurface(
        60,
        36,
        (u, v) => {
          const x = (u - 0.5) * 2.9;
          const xAbs = Math.abs(x) / 1.45;
          const pinch = 0.26 + 0.74 * Math.pow(xAbs, 0.65);
          const y = (v - 0.5) * 1.85 * pinch;
          const pleat = Math.cos((v - 0.5) * Math.PI * 5) * (1 - xAbs * 0.78) * 0.28;
          const pinked = xAbs > 0.88 ? Math.sin(v * Math.PI * 16) * 0.06 : 0;
          const crevice = (1 - xAbs) * 0.85 + Math.max(0, -pleat) * 0.8;
          return [x + Math.sign(x) * pinked, y, pleat, Math.min(1, crevice)];
        },
        (u) => {
          const xAbs = Math.abs(u - 0.5) * 2;
          return 0.13 + (1 - xAbs) * 0.12;
        }
      );
    }

    case 'radiatori': {
      // Thick industrial stacked ruffled radiator fins around a solid C-core
      return buildThickSurface(
        68,
        56,
        (u, v) => {
          const theta = (u - 0.5) * Math.PI * 1.55;
          const y = (v - 0.5) * 2.1;
          const finWave = Math.pow(0.5 + 0.5 * Math.cos(v * Math.PI * 12), 2.0);
          const r = 0.52 + 0.52 * finWave;
          const x = r * Math.cos(theta);
          const z = r * Math.sin(theta);
          const crevice = (1 - finWave) * 0.88 + (Math.abs(u - 0.5) < 0.35 ? 0.15 : 0);
          return [x, y, z, Math.min(1, crevice)];
        },
        0.15
      );
    }

    case 'campanelle': {
      // Thick conical bellflower with ruffled flared petal rim
      return buildThickSurface(
        72,
        40,
        (u, v) => {
          const theta = (u - 0.5) * Math.PI * 1.85;
          const y = (v - 0.5) * 2.3;
          const flare = 0.28 + 0.82 * Math.pow(v, 1.35);
          const ruffle = Math.pow(v, 1.8) * 0.22 * Math.sin(theta * 9);
          const r = flare + ruffle;
          const x = r * Math.cos(theta);
          const z = r * Math.sin(theta);
          const crevice = 0.3 + (1 - v) * 0.45 + Math.max(0, -Math.sin(theta * 9)) * 0.35 * v;
          return [x, y, z, Math.min(1, crevice)];
        },
        0.14
      );
    }

    case 'creste_di_gallo': {
      // Plump curved macaroni tube + thick ruffled rooster-comb crest
      const body = capSolidTube(
        56,
        26,
        (u, v) => {
          const arc = (u - 0.5) * Math.PI * 1.15;
          const R = 0.92;
          const phi = v * Math.PI * 2;
          const r = 0.38;
          const cx = R * Math.cos(arc) - 0.3;
          const cy = R * Math.sin(arc);
          const px = cx + r * Math.cos(phi) * Math.cos(arc);
          const py = cy + r * Math.cos(phi) * Math.sin(arc);
          const pz = r * Math.sin(phi);
          return [px, py, pz, 0.35 + (Math.cos(phi) < 0 ? 0.4 : 0)];
        },
        false
      );
      const crest = buildThickSurface(
        60,
        14,
        (u, v) => {
          const arc = (u - 0.5) * Math.PI * 1.1;
          const R = 1.24 + v * 0.52;
          const ruffle = Math.sin(u * Math.PI * 16) * 0.22 * v;
          const x = R * Math.cos(arc) - 0.3;
          const y = R * Math.sin(arc);
          const crevice = 0.45 + Math.abs(Math.sin(u * Math.PI * 16)) * 0.5;
          return [x, y, ruffle, crevice];
        },
        0.13
      );
      return mergeGeometries([body, crest]);
    }

    case 'lorighittas': {
      // Sardinian braided double-ring loop (plump closed torus strands)
      const ring = (phase: number) =>
        buildParametricSurface(
          96,
          20,
          (u, v) => {
            const t = u * Math.PI * 2;
            const R = 0.95;
            const braid = 0.14 * Math.cos(t * 6 + phase);
            const braidZ = 0.14 * Math.sin(t * 6 + phase);
            const cx = (R + braid) * Math.cos(t);
            const cy = (R + braid) * Math.sin(t) * 1.25;
            const cz = braidZ;
            const phi = v * Math.PI * 2;
            const r = 0.165;
            const px = cx + r * Math.cos(phi) * Math.cos(t);
            const py = cy + r * Math.cos(phi) * Math.sin(t);
            const pz = cz + r * Math.sin(phi);
            const crevice = 0.35 + Math.abs(Math.cos(t * 6 + phase)) * 0.52;
            return [px, py, pz, crevice];
          },
          true,
          true
        );
      return mergeGeometries([ring(0), ring(Math.PI)]);
    }

    case 'fiori': {
      // Thick 6-petal extruded flower wall
      return buildThickSurface(
        92,
        18,
        (u, v) => {
          const theta = u * Math.PI * 2;
          const y = (v - 0.5) * 1.15;
          const petal = Math.pow(0.5 + 0.5 * Math.cos(6 * theta), 0.75);
          const r = 0.46 + 0.74 * petal;
          const crevice = (1 - petal) * 0.94;
          return [r * Math.cos(theta), y, r * Math.sin(theta), crevice];
        },
        0.15,
        true,
        false
      );
    }

    case 'sagne_ncannulate': {
      // Thick twisted open ribbon-tube
      return buildThickSurface(
        72,
        28,
        (u, v) => {
          const y = (u - 0.5) * 3.4;
          const ribbonAngle = (v - 0.5) * Math.PI * 1.35;
          const twist = u * Math.PI * 5.0;
          const r = 0.46;
          const lx = r * Math.cos(ribbonAngle);
          const lz = r * Math.sin(ribbonAngle);
          const x = lx * Math.cos(twist) - lz * Math.sin(twist);
          const z = lx * Math.sin(twist) + lz * Math.cos(twist);
          const crevice = 0.3 + (1 - Math.abs(v - 0.5) * 2) * 0.62;
          return [x, y, z, crevice];
        },
        0.14
      );
    }

    case 'cavatelli': {
      // Chunky rolled semolina pod with inner thumb hollow + ridged exterior
      return buildThickSurface(
        56,
        36,
        (u, v) => {
          const theta = (u - 0.5) * Math.PI * 1.65;
          const yNorm = (v - 0.5) * 2;
          const taper = Math.sqrt(Math.max(0.08, 1 - yNorm * yNorm * 0.88));
          const ridge = Math.cos(v * Math.PI * 16);
          const r = (0.58 + 0.042 * ridge) * taper;
          const x = r * Math.sin(theta);
          const z = -r * Math.cos(theta);
          const y = yNorm * 1.35;
          const crevice = Math.max(0, Math.cos(theta)) * 0.72 + (1 - ridge) * 0.18;
          return [x, y, z, Math.min(1, crevice)];
        },
        0.17
      );
    }

    case 'gnocchi': {
      // Plump pillow dumpling with wooden-board ridges and thumb dent
      return buildParametricSurface(
        56,
        48,
        (u, v) => {
          const theta = u * Math.PI * 2;
          const phi = (v - 0.5) * Math.PI;
          const ridge = Math.cos(v * Math.PI * 16);
          const rx = 0.74 + 0.055 * ridge;
          const ry = 1.15;
          const rz = 0.66 + 0.055 * ridge;
          const indent = Math.max(0, -Math.cos(theta)) * Math.cos(phi) * 0.24;
          const x = (rx - indent) * Math.cos(phi) * Math.cos(theta);
          const y = ry * Math.sin(phi);
          const z = rz * Math.cos(phi) * Math.sin(theta);
          const crevice = (1 - ridge) * 0.42 + indent * 2.1;
          return [x, y, z, Math.min(1, crevice)];
        },
        true,
        false
      );
    }

    case 'tortellini': {
      // Folded ring with plump stuffed belly and central navel
      return buildParametricSurface(
        80,
        36,
        (u, v) => {
          const t = u * Math.PI * 2;
          const R = 0.76 + 0.12 * Math.cos(t);
          const phi = v * Math.PI * 2;
          const bulge = 0.36 + 0.14 * Math.sin(t * 0.5);
          const brim = Math.pow(Math.max(0, Math.cos(phi)), 4) * 0.28;
          const r = bulge + brim;
          const x = (R + r * Math.cos(phi)) * Math.cos(t);
          const z = (R + r * Math.cos(phi)) * Math.sin(t);
          const y = r * 0.76 * Math.sin(phi) + 0.14 * Math.cos(t);
          const innerNavel = Math.max(0, -Math.cos(phi)) * 0.78;
          return [x, y, z, Math.min(1, 0.18 + innerNavel)];
        },
        true,
        true
      );
    }

    case 'orzo': {
      // Cluster of 7 plump barley-shaped pastina grains
      const offsets = [
        [0, 0, 0, 0.2, 0.3],
        [0.62, 0.25, 0.2, -0.4, 0.5],
        [-0.58, 0.3, -0.15, 0.5, -0.3],
        [0.45, -0.42, -0.3, -0.2, 0.8],
        [-0.48, -0.35, 0.32, 0.7, 0.2],
        [0.12, 0.55, -0.45, -0.6, -0.4],
        [-0.1, -0.58, -0.22, 0.3, 0.9],
      ];
      const grains = offsets.map(([ox, oy, oz, rx, rz]) => {
        const g = buildParametricSurface(
          24,
          20,
          (u, v) => {
            const theta = u * Math.PI * 2;
            const phi = (v - 0.5) * Math.PI;
            const x = 0.24 * Math.cos(phi) * Math.cos(theta);
            const y = 0.58 * Math.sin(phi);
            const z = 0.24 * Math.cos(phi) * Math.sin(theta);
            return [x, y, z, 0.26];
          },
          true,
          false
        );
        g.rotateX(rx);
        g.rotateZ(rz);
        g.translate(ox, oy, oz);
        return g;
      });
      return mergeGeometries(grains);
    }
  }
}
