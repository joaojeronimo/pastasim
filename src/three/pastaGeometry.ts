import * as THREE from 'three';
import { GeometryKind } from '../data/pastaShapes';

/**
 * Generates a procedural 3D BufferGeometry for any of the 32 pasta shapes.
 * Every geometry includes a custom vertex attribute `crevice` (float in 0..1)
 * indicating how deeply recessed/grooved/cupped each vertex is for sauce pooling
 * and scientific film-thickness heatmap visualization.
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
  const rows = vSegs + 1;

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
    for (let iu = 0; iu < uSegs; iu++) {
      const a = iv * cols + iu;
      const b = a + 1;
      const c = (iv + 1) * cols + iu;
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
  uSegs = 96,
  vSegs = 28
): THREE.BufferGeometry {
  const outer = buildParametricSurface(uSegs, vSegs, (u, v) => {
    const theta = u * Math.PI * 2;
    const wave = ridgeCount > 0 ? Math.cos(theta * ridgeCount) : 0;
    const r = outerR + ridgeAmp * wave;
    const yBase = (v - 0.5) * length;
    const cutShift = diagCut * Math.cos(theta) * (v - 0.5) * 2;
    const y = yBase + cutShift * 0.45;
    const crevice = ridgeCount > 0 ? (1 - wave) * 0.45 : 0.12;
    return [r * Math.cos(theta), y, r * Math.sin(theta), crevice];
  });

  const inner = buildParametricSurface(uSegs, vSegs, (u, v) => {
    const theta = (1 - u) * Math.PI * 2;
    const yBase = (v - 0.5) * length;
    const cutShift = diagCut * Math.cos(theta) * (v - 0.5) * 2;
    const y = yBase + cutShift * 0.45;
    // Inner bore has high sauce pooling!
    const endFade = 1 - Math.abs(v - 0.5) * 0.35;
    return [innerR * Math.cos(theta), y, innerR * Math.sin(theta), 0.72 + 0.25 * endFade];
  });

  // End caps (annular rings)
  const makeCap = (vEnd: number, flip: boolean) =>
    buildParametricSurface(uSegs, 2, (u, rFrac) => {
      const theta = (flip ? 1 - u : u) * Math.PI * 2;
      const wave = ridgeCount > 0 ? Math.cos(theta * ridgeCount) : 0;
      const rOut = outerR + ridgeAmp * wave;
      const r = innerR + (rOut - innerR) * rFrac;
      const yBase = (vEnd - 0.5) * length;
      const cutShift = diagCut * Math.cos(theta) * (vEnd - 0.5) * 2;
      return [r * Math.cos(theta), yBase + cutShift * 0.45, r * Math.sin(theta), 0.35];
    });

  return mergeGeometries([outer, inner, makeCap(1, false), makeCap(0, true)]);
}

function buildHelixTube(
  turns: number,
  helixR: number,
  tubeR: number,
  height: number,
  ridgeCount: number,
  taper = 0
): THREE.BufferGeometry {
  return buildParametricSurface(120, 32, (u, v) => {
    const t = u * turns * Math.PI * 2;
    const hr = helixR * (1 - taper * u);
    const cx = hr * Math.cos(t);
    const cz = hr * Math.sin(t);
    const cy = (u - 0.5) * height;

    // Tangent
    const tx = -hr * Math.sin(t);
    const tz = hr * Math.cos(t);
    const ty = height / (turns * Math.PI * 2);
    const tLen = Math.hypot(tx, ty, tz) || 1;
    const nx = -Math.cos(t);
    const nz = -Math.sin(t);
    const ny = 0;
    // Binormal = T x N
    const bx = (ty * nz - tz * ny) / tLen;
    const by = (tz * nx - tx * nz) / tLen;
    const bz = (tx * ny - ty * nx) / tLen;

    const phi = v * Math.PI * 2;
    const ridge = ridgeCount > 0 ? Math.cos(phi * ridgeCount) : 0;
    const r = tubeR * (1 - taper * 0.35 * u) + (ridgeCount > 0 ? 0.032 * ridge : 0);

    const px = cx + r * (Math.cos(phi) * nx + Math.sin(phi) * bx);
    const py = cy + r * (Math.cos(phi) * ny + Math.sin(phi) * by);
    const pz = cz + r * (Math.cos(phi) * nz + Math.sin(phi) * bz);

    // Inner side of helix (cos(phi) > 0 points inward) traps sauce heavily
    const innerCrev = Math.max(0, Math.cos(phi)) * 0.65 + (1 - ridge) * 0.25;
    return [px, py, pz, Math.min(1, 0.18 + innerCrev)];
  });
}

export function createPastaGeometry(kind: GeometryKind): THREE.BufferGeometry {
  switch (kind) {
    case 'rigatoni':
      return buildHollowTube(2.5, 0.78, 0.56, 26, 0.048, 0);

    case 'mezze_maniche':
      return buildHollowTube(1.65, 0.82, 0.6, 24, 0.05, 0);

    case 'penne_rigate':
      return buildHollowTube(2.8, 0.52, 0.34, 20, 0.038, 0.55);

    case 'penne_lisce':
      return buildHollowTube(2.8, 0.52, 0.34, 0, 0, 0.55);

    case 'paccheri':
      return buildHollowTube(2.4, 1.05, 0.86, 0, 0, 0);

    case 'cavatappi':
      return buildHelixTube(2.2, 0.48, 0.28, 2.7, 16, 0);

    case 'vesuvio':
      return buildHelixTube(3.6, 0.88, 0.24, 2.2, 8, 0.82);

    case 'fusilli': {
      // 3-blade twisted corkscrew
      return buildParametricSurface(96, 72, (u, v) => {
        const theta = u * Math.PI * 2;
        const y = (v - 0.5) * 3.0;
        const twist = v * Math.PI * 5.2;
        const angle = theta + twist;
        const lobe = Math.cos(3 * theta);
        const r = 0.28 + 0.36 * Math.pow(0.5 + 0.5 * lobe, 1.6);
        const crevice = Math.pow(0.5 - 0.5 * lobe, 0.85) * 0.92;
        return [r * Math.cos(angle), y, r * Math.sin(angle), crevice];
      });
    }

    case 'gemelli': {
      // Twin twisted S-strands
      const strand = (phase: number) =>
        buildParametricSurface(80, 24, (u, v) => {
          const y = (u - 0.5) * 3.0;
          const twist = u * Math.PI * 4.5 + phase;
          const cx = 0.24 * Math.cos(twist);
          const cz = 0.24 * Math.sin(twist);
          const phi = v * Math.PI * 2;
          const r = 0.22;
          const px = cx + r * Math.cos(phi);
          const pz = cz + r * Math.sin(phi);
          const distFromCenter = Math.hypot(px, pz);
          const crevice = Math.max(0, 1 - distFromCenter / 0.45) * 0.88;
          return [px, y, pz, crevice];
        });
      return mergeGeometries([strand(0), strand(Math.PI)]);
    }

    case 'trofie': {
      // Tapered hand-rolled Ligurian twist
      return buildParametricSurface(80, 64, (u, v) => {
        const y = (v - 0.5) * 3.1;
        const taper = Math.sin(v * Math.PI); // 0 at ends, 1 at center
        const theta = u * Math.PI * 2;
        const twist = v * Math.PI * 6.5;
        const wave = Math.cos(2 * theta);
        const r = (0.06 + 0.32 * Math.pow(taper, 0.7)) * (0.72 + 0.38 * wave);
        const angle = theta + twist;
        const crevice = (0.5 - 0.5 * wave) * 0.85 + (1 - taper) * 0.1;
        return [r * Math.cos(angle), y, r * Math.sin(angle), crevice];
      });
    }

    case 'casarecce': {
      // Sicilian S-scroll rolled strip
      return buildParametricSurface(72, 48, (u, v) => {
        const y = (v - 0.5) * 3.0;
        const s = (u - 0.5) * 2; // -1..1 across S-scroll
        // Double-curled S cross-section
        const t = s * Math.PI * 1.45;
        const sx = s > 0 ? 0.26 * Math.sin(t) + 0.2 : 0.26 * Math.sin(t) - 0.2;
        const sz = s > 0 ? 0.26 * (1 - Math.cos(t)) : -0.26 * (1 - Math.cos(t));
        const slightTwist = (v - 0.5) * 0.55;
        const rx = sx * Math.cos(slightTwist) - sz * Math.sin(slightTwist);
        const rz = sx * Math.sin(slightTwist) + sz * Math.cos(slightTwist);
        const crevice = Math.abs(s) > 0.35 ? 0.85 : 0.28;
        return [rx * 1.35, y, rz * 1.35, crevice];
      });
    }

    case 'strozzapreti': {
      // Elongated twisted scroll
      return buildParametricSurface(64, 60, (u, v) => {
        const y = (v - 0.5) * 3.2;
        const s = (u - 0.5) * Math.PI * 1.65;
        const r = 0.36;
        const lx = r * Math.cos(s);
        const lz = r * Math.sin(s) * 0.85;
        const twist = v * Math.PI * 3.4;
        const x = lx * Math.cos(twist) - lz * Math.sin(twist);
        const z = lx * Math.sin(twist) + lz * Math.cos(twist);
        const crevice = Math.abs(u - 0.5) < 0.32 ? 0.82 : 0.25;
        return [x * 1.25, y, z * 1.25, crevice];
      });
    }

    case 'spaghetti':
    case 'capellini':
    case 'linguine':
    case 'bucatini': {
      // Bundle of 5 gracefully curved strands so user sees inter-strand capillary bridges
      const isHollow = kind === 'bucatini';
      const baseR =
        kind === 'capellini' ? 0.075 : kind === 'spaghetti' ? 0.13 : kind === 'linguine' ? 0.16 : 0.19;
      const flatY = kind === 'linguine' ? 0.52 : 1;
      const offsets = [
        [0, 0],
        [0.36, 0.2],
        [-0.34, 0.18],
        [0.2, -0.32],
        [-0.22, -0.28],
      ];
      const strands = offsets.map(([ox, oz], idx) =>
        buildParametricSurface(64, 20, (u, v) => {
          const y = (u - 0.5) * 3.6;
          const bendX = Math.sin(u * Math.PI * 1.4 + idx * 0.7) * 0.24 + ox;
          const bendZ = Math.cos(u * Math.PI * 1.1 + idx * 0.9) * 0.2 + oz;
          const phi = v * Math.PI * 2;
          const px = bendX + baseR * Math.cos(phi);
          const pz = bendZ + baseR * flatY * Math.sin(phi);
          // Inter-strand gap acts as capillary bridge
          const centerProx = Math.max(0, 1 - Math.hypot(px, pz) / 0.75);
          const crevice = (isHollow ? 0.36 : 0.12) + centerProx * 0.32;
          return [px, y, pz, crevice];
        })
      );
      return mergeGeometries(strands);
    }

    case 'tagliatelle':
    case 'pappardelle':
    case 'mafaldine': {
      const width = kind === 'pappardelle' ? 1.15 : kind === 'mafaldine' ? 0.78 : 0.54;
      const ruffled = kind === 'mafaldine';
      return buildParametricSurface(88, 28, (u, v) => {
        const t = u * Math.PI * 2.2;
        const s = (v - 0.5) * 2; // -1..1 across ribbon width
        // Graceful S-wave ribbon curl
        const cx = Math.sin(t) * 0.65;
        const cy = (u - 0.5) * 3.2;
        const cz = Math.cos(t * 0.7) * 0.35;
        const ruffleAmp = ruffled ? Math.pow(Math.abs(s), 1.6) * 0.24 * Math.sin(u * Math.PI * 26) : 0;
        const x = cx + s * width * 0.55;
        const z = cz + ruffleAmp + Math.sin(s * Math.PI) * 0.06;
        const crevice = ruffled
          ? Math.pow(Math.abs(s), 1.2) * (0.5 + 0.5 * Math.cos(u * Math.PI * 26)) * 0.95
          : 0.22 + (1 - Math.abs(s)) * 0.22;
        return [x, cy, z, crevice];
      });
    }

    case 'conchiglie': {
      // Ridged concave seashell
      return buildParametricSurface(72, 48, (u, v) => {
        const theta = (u - 0.5) * Math.PI * 1.48; // open shell arc
        const yNorm = (v - 0.5) * 2; // -1..1
        const taper = Math.sqrt(Math.max(0.02, 1 - yNorm * yNorm * 0.94));
        const ridge = Math.cos(theta * 14);
        const r = (0.95 * taper) + 0.045 * ridge * taper;
        const x = r * Math.sin(theta);
        const z = -r * Math.cos(theta) * 0.85;
        const y = yNorm * 1.38;
        // Deep interior cup + grooves
        const insideBowl = Math.max(0, Math.cos(theta)) * taper;
        const crevice = Math.min(1, 0.25 + insideBowl * 0.62 + (1 - ridge) * 0.18);
        return [x, y, z, crevice];
      });
    }

    case 'orecchiette': {
      // Thumb-pressed dome cup
      return buildParametricSurface(64, 36, (u, v) => {
        const theta = u * Math.PI * 2;
        const r = v * 1.15;
        const dome = -0.62 * (1 - v * v) + 0.14 * Math.pow(v, 3);
        const dimple = 0.03 * Math.sin(theta * 10) * v;
        const x = r * Math.cos(theta);
        const z = r * Math.sin(theta);
        const y = dome + dimple;
        const crevice = (1 - v * 0.8) * 0.85;
        return [x, y, z, crevice];
      });
    }

    case 'farfalle': {
      // Pinched bowtie with serrated edges
      return buildParametricSurface(72, 44, (u, v) => {
        const x = (u - 0.5) * 2.9;
        const xAbs = Math.abs(x) / 1.45; // 0 at center pinch, 1 at wingtips
        const pinch = 0.22 + 0.78 * Math.pow(xAbs, 0.65);
        const y = (v - 0.5) * 1.85 * pinch;
        const pleat = Math.cos((v - 0.5) * Math.PI * 5) * (1 - xAbs * 0.78) * 0.28;
        const pinked = xAbs > 0.88 ? Math.sin(v * Math.PI * 16) * 0.06 : 0;
        const crevice = (1 - xAbs) * 0.85 + Math.max(0, -pleat) * 0.8;
        return [x + Math.sign(x) * pinked, y, pleat, Math.min(1, crevice)];
      });
    }

    case 'radiatori': {
      // Industrial stacked ruffled radiator fins around a curved C-core!
      return buildParametricSurface(84, 72, (u, v) => {
        const theta = (u - 0.5) * Math.PI * 1.55;
        const y = (v - 0.5) * 2.1;
        const finWave = Math.pow(0.5 + 0.5 * Math.cos(v * Math.PI * 14), 2.2);
        const r = 0.52 + 0.52 * finWave;
        const x = r * Math.cos(theta);
        const z = r * Math.sin(theta);
        const crevice = (1 - finWave) * 0.88 + (Math.abs(u - 0.5) < 0.35 ? 0.15 : 0);
        return [x, y, z, Math.min(1, crevice)];
      });
    }

    case 'campanelle': {
      // Conical bellflower with ruffled flared petal rim
      return buildParametricSurface(88, 48, (u, v) => {
        const theta = (u - 0.5) * Math.PI * 1.85;
        const y = (v - 0.5) * 2.3;
        const flare = 0.25 + 0.82 * Math.pow(v, 1.35);
        const ruffle = Math.pow(v, 1.8) * 0.22 * Math.sin(theta * 9);
        const r = flare + ruffle;
        const x = r * Math.cos(theta);
        const z = r * Math.sin(theta);
        const crevice = 0.3 + (1 - v) * 0.45 + Math.max(0, -Math.sin(theta * 9)) * 0.35 * v;
        return [x, y, z, Math.min(1, crevice)];
      });
    }

    case 'creste_di_gallo': {
      // Curved macaroni tube + ruffled rooster-comb crest on outer spine
      const body = buildParametricSurface(64, 32, (u, v) => {
        const arc = (u - 0.5) * Math.PI * 1.15;
        const R = 0.92;
        const phi = v * Math.PI * 2;
        const r = 0.34;
        const cx = R * Math.cos(arc) - 0.3;
        const cy = R * Math.sin(arc);
        const px = cx + r * Math.cos(phi) * Math.cos(arc);
        const py = cy + r * Math.cos(phi) * Math.sin(arc);
        const pz = r * Math.sin(phi);
        return [px, py, pz, 0.35 + (Math.cos(phi) < 0 ? 0.4 : 0)];
      });
      const crest = buildParametricSurface(72, 16, (u, v) => {
        const arc = (u - 0.5) * Math.PI * 1.1;
        const R = 1.24 + v * 0.52;
        const ruffle = Math.sin(u * Math.PI * 18) * 0.22 * v;
        const x = R * Math.cos(arc) - 0.3;
        const y = R * Math.sin(arc);
        const crevice = 0.45 + Math.abs(Math.sin(u * Math.PI * 18)) * 0.5;
        return [x, y, ruffle, crevice];
      });
      return mergeGeometries([body, crest]);
    }

    case 'lorighittas': {
      // Sardinian braided double-ring loop!
      const ring = (phase: number) =>
        buildParametricSurface(120, 20, (u, v) => {
          const t = u * Math.PI * 2;
          const R = 0.95;
          const braid = 0.14 * Math.cos(t * 6 + phase);
          const braidZ = 0.14 * Math.sin(t * 6 + phase);
          const cx = (R + braid) * Math.cos(t);
          const cy = (R + braid) * Math.sin(t) * 1.25;
          const cz = braidZ;
          const phi = v * Math.PI * 2;
          const r = 0.13;
          const px = cx + r * Math.cos(phi) * Math.cos(t);
          const py = cy + r * Math.cos(phi) * Math.sin(t);
          const pz = cz + r * Math.sin(phi);
          const crevice = 0.35 + Math.abs(Math.cos(t * 6 + phase)) * 0.52;
          return [px, py, pz, crevice];
        });
      return mergeGeometries([ring(0), ring(Math.PI)]);
    }

    case 'fiori': {
      // 6-petal extruded flower with honeycomb chambers
      return buildParametricSurface(108, 20, (u, v) => {
        const theta = u * Math.PI * 2;
        const y = (v - 0.5) * 1.15;
        const petal = Math.pow(0.5 + 0.5 * Math.cos(6 * theta), 0.75);
        const r = 0.44 + 0.76 * petal;
        const crevice = (1 - petal) * 0.94;
        return [r * Math.cos(theta), y, r * Math.sin(theta), crevice];
      });
    }

    case 'sagne_ncannulate': {
      // Long twisted open ribbon-tube
      return buildParametricSurface(88, 36, (u, v) => {
        const y = (u - 0.5) * 3.4;
        const ribbonAngle = (v - 0.5) * Math.PI * 1.35;
        const twist = u * Math.PI * 5.2;
        const r = 0.44;
        const lx = r * Math.cos(ribbonAngle);
        const lz = r * Math.sin(ribbonAngle);
        const x = lx * Math.cos(twist) - lz * Math.sin(twist);
        const z = lx * Math.sin(twist) + lz * Math.cos(twist);
        const crevice = 0.3 + (1 - Math.abs(v - 0.5) * 2) * 0.62;
        return [x, y, z, crevice];
      });
    }

    case 'cavatelli': {
      // Rolled semolina pod with inner thumb hollow + ridged exterior
      return buildParametricSurface(64, 44, (u, v) => {
        const theta = (u - 0.5) * Math.PI * 1.65;
        const yNorm = (v - 0.5) * 2;
        const taper = Math.sqrt(Math.max(0.06, 1 - yNorm * yNorm * 0.88));
        const ridge = Math.cos(v * Math.PI * 16);
        const r = (0.58 + 0.04 * ridge) * taper;
        const x = r * Math.sin(theta);
        const z = -r * Math.cos(theta);
        const y = yNorm * 1.35;
        const crevice = Math.max(0, Math.cos(theta)) * 0.72 + (1 - ridge) * 0.18;
        return [x, y, z, Math.min(1, crevice)];
      });
    }

    case 'gnocchi': {
      // Plump pillow dumpling with wooden-board ridges and thumb dent
      return buildParametricSurface(56, 48, (u, v) => {
        const theta = u * Math.PI * 2;
        const phi = (v - 0.5) * Math.PI;
        const ridge = Math.cos(v * Math.PI * 16);
        const rx = 0.72 + 0.055 * ridge;
        const ry = 1.15;
        const rz = 0.64 + 0.055 * ridge;
        // Thumb indent on back side (cos(theta) < 0)
        const indent = Math.max(0, -Math.cos(theta)) * Math.cos(phi) * 0.24;
        const x = (rx - indent) * Math.cos(phi) * Math.cos(theta);
        const y = ry * Math.sin(phi);
        const z = rz * Math.cos(phi) * Math.sin(theta);
        const crevice = (1 - ridge) * 0.42 + indent * 2.1;
        return [x, y, z, Math.min(1, crevice)];
      });
    }

    case 'tortellini': {
      // Folded ring with plump stuffed belly and central navel
      return buildParametricSurface(84, 40, (u, v) => {
        const t = u * Math.PI * 2;
        const R = 0.76 + 0.12 * Math.cos(t);
        const phi = v * Math.PI * 2;
        const bulge = 0.34 + 0.14 * Math.sin(t * 0.5);
        // Flattened outer brim / seam
        const brim = Math.pow(Math.max(0, Math.cos(phi)), 4) * 0.28;
        const r = bulge + brim;
        const x = (R + r * Math.cos(phi)) * Math.cos(t);
        const z = (R + r * Math.cos(phi)) * Math.sin(t);
        const y = r * 0.72 * Math.sin(phi) + 0.14 * Math.cos(t);
        const innerNavel = Math.max(0, -Math.cos(phi)) * 0.78;
        return [x, y, z, Math.min(1, 0.18 + innerNavel)];
      });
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
        const g = buildParametricSurface(24, 20, (u, v) => {
          const theta = u * Math.PI * 2;
          const phi = (v - 0.5) * Math.PI;
          const x = 0.2 * Math.cos(phi) * Math.cos(theta);
          const y = 0.56 * Math.sin(phi);
          const z = 0.2 * Math.cos(phi) * Math.sin(theta);
          return [x, y, z, 0.26];
        });
        g.rotateX(rx);
        g.rotateZ(rz);
        g.translate(ox, oy, oz);
        return g;
      });
      return mergeGeometries(grains);
    }
  }
}
