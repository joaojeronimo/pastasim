import { PASTA_SHAPES, PastaShape } from '../data/pastaShapes';
import { SAUCE_MODIFIERS, SauceModifierDef, SauceState } from '../data/sauces';

export interface ClingBreakdown {
  surfaceFilmG: number;
  crevicePoolG: number;
  cavityFillG: number;
  particulateG: number;
  totalG: number;
}

export interface TimelinePoint {
  t: number; // seconds
  toss: ClingBreakdown;
  drip: ClingBreakdown;
  tossSaturationPct: number;
  dripSaturationPct: number;
}

export interface ParticulateRetention {
  modifier: SauceModifierDef;
  intensity: number;
  retentionPct: number;
  strandedPct: number;
  mechanism: string;
}

export interface SimulationResult {
  effectiveViscosityCp: number;
  tossViscosityCp: number;
  capillaryNumber: number;
  filmThicknessUm: number;
  creviceFillPct: number;
  emulsionStability: number;
  bronzeBonusPct: number;
  tossSaturationTimeS: number;
  dripSaturationTimeS: number;
  tossBreakdown: ClingBreakdown;
  dripBreakdown: ClingBreakdown;
  timeline: TimelinePoint[];
  particulateRetentions: ParticulateRetention[];
  verdict: {
    label: string;
    tone: 'optimal' | 'light' | 'heavy' | 'warning';
    summary: string;
  };
}

export interface RankedShapeEntry {
  shape: PastaShape;
  totalTossG: number;
  totalDripG: number;
  creviceAndCavityG: number;
  particulateAvgPct: number;
  saturationTimeS: number;
  score: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function computeSimulation(
  pasta: PastaShape,
  sauce: SauceState,
  tossIntensity = 0.72
): SimulationResult {
  // 1. Temperature effect on viscosity (Arrhenius-style thinning at higher temp, baseline 70 C)
  const tempFactor = Math.exp(-0.024 * (sauce.temperatureC - 70));

  // 2. Particulate suspension viscosity boost (Einstein-Krieger-Dougherty approximation)
  let modViscBoost = 0;
  const activeMods: { def: SauceModifierDef; intensity: number }[] = [];
  for (const mod of SAUCE_MODIFIERS) {
    const intensity = sauce.modifiers[mod.id] ?? 0;
    if (intensity > 0.01) {
      activeMods.push({ def: mod, intensity });
      modViscBoost += mod.viscosityBoost * intensity;
    }
  }

  // Starch water increases emulsion binding and slight body
  const starchNorm = sauce.starchPct / 100;
  const starchBody = 1 + 0.18 * starchNorm;

  const effectiveViscosityCp = clamp(
    sauce.viscosityCp * tempFactor * (1 + modViscBoost) * starchBody,
    8,
    6500
  );

  // 3. Shear-thinning during pan tossing (Herschel-Bulkley / Power-law)
  // Higher toss intensity = higher shear rate gamma_dot
  const shearRate = 8 + tossIntensity * 65; // s^-1
  const flowIndexN = 1 - 0.58 * sauce.shearThinning; // 1 = Newtonian, ~0.42 = strongly shear-thinning
  const shearRatio = Math.pow(shearRate / 10, flowIndexN - 1);
  const tossViscosityCp = clamp(effectiveViscosityCp * shearRatio, 6, 4500);

  // 4. Surface tension & emulsion cohesion (mN/m)
  // Broken oily sauces have lower wetting cohesion on starchy wet pasta; starch + emulsion boosts wetting
  const surfaceTensionMnM = 28 + 34 * (0.55 * sauce.emulsionCohesion + 0.45 * starchNorm);

  // 5. Capillary Number Ca = (mu * U) / gamma
  const charVelocityMs = 0.12 + tossIntensity * 0.48;
  const muPaS = tossViscosityCp / 1000;
  const gammaNM = surfaceTensionMnM / 1000;
  const capillaryNumber = (muPaS * charVelocityMs) / Math.max(0.01, gammaNM);

  // 6. Die surface micro-roughness (Bronze die creates micro-abrasions & starch release)
  const bronzeMultiplier = sauce.bronzeDie ? 1.24 : 0.88;
  const bronzeBonusPct = sauce.bronzeDie ? 24 : 0;

  // 7. Landau-Levich-Derjaguin film thickness (micrometers)
  // h ~ R * Ca^(2/3), bounded by gravitational drainage for very low viscosity & clumping limit for ultra-high
  const viscNorm = Math.log10(effectiveViscosityCp / 10) / Math.log10(350); // ~0..1.1
  const rawFilmUm =
    38 * Math.pow(clamp(capillaryNumber, 0.01, 25), 0.52) *
    (0.65 + 0.55 * sauce.emulsionCohesion) *
    (0.78 + 0.35 * starchNorm) *
    bronzeMultiplier;
  const filmThicknessUm = clamp(rawFilmUm, 18, 920);

  // 8. Surface film mass (g sauce per 100g dry pasta)
  // Area (cm^2 per 100g) = pasta.surfaceAreaToMass * 100
  // Volume (cm^3) = Area * (filmThicknessUm * 1e-4 cm); sauce density ~ 1.06 g/cm^3
  const areaCm2Per100g = pasta.surfaceAreaToMass * 100;
  const baseSurfaceFilmG = areaCm2Per100g * (filmThicknessUm * 1e-4) * 1.06;
  // Cap surface film reasonably when viscosity is extreme (excess sloughs off)
  const tossSurfaceFilmG = clamp(baseSurfaceFilmG * 0.52, 4, 62);
  // Dripping coats mostly the top/exposed faces unless tossed (~55-68% coverage)
  const dripCoverage = 0.46 + 0.18 * (1 - clamp(viscNorm, 0, 1) * 0.4);
  const dripSurfaceFilmG = tossSurfaceFilmG * dripCoverage;

  // 9. Crevice & Ridge Trapping (Capillary pinning in grooves, fins, pleats, helices)
  // Optimal viscosity for crevices: too watery drains out; too thick bridges over fine grooves unless shear-thinned!
  const ridgeAccessibility =
    pasta.ridgeDepthMm > 0
      ? clamp(1 - Math.max(0, (tossViscosityCp - 1800) / 5200) * (1 / Math.max(0.4, pasta.ridgeDepthMm)), 0.45, 1)
      : 0.7;
  const capillaryRetentionFactor =
    clamp(0.28 + 0.82 * Math.tanh(effectiveViscosityCp / 340), 0.25, 1.05) *
    (0.72 + 0.35 * sauce.emulsionCohesion) *
    bronzeMultiplier *
    ridgeAccessibility;
  const tossCrevicePoolG = pasta.creviceIndex * 36 * capillaryRetentionFactor;
  const dripCrevicePoolG =
    tossCrevicePoolG * (0.42 + 0.22 * (1 - clamp(effectiveViscosityCp / 3000, 0, 0.7)));

  const creviceFillPct = clamp(
    (pasta.creviceIndex > 0.05 ? capillaryRetentionFactor * 82 : 25) *
      (0.75 + 0.25 * tossIntensity),
    10,
    99
  );

  // 10. Internal Cavity / Bore / Shell Cup Filling
  // Shear-thinning during tossing forces sauce into tubes & cups; dripping struggles to enter narrow bores
  const borePenetration =
    clamp(1.15 - Math.abs(Math.log10(tossViscosityCp) - 2.65) * 0.38, 0.35, 1.08) *
    (0.68 + 0.42 * tossIntensity);
  const tossCavityFillG = pasta.cavityVolume * 34 * borePenetration * (0.7 + 0.3 * sauce.emulsionCohesion);
  const dripCavityFillG = pasta.cavityVolume * 14 * clamp(1.1 - effectiveViscosityCp / 3200, 0.25, 1);

  // 11. Particulate Modifiers Retention
  let tossParticulateG = 0;
  let dripParticulateG = 0;
  const particulateRetentions: ParticulateRetention[] = activeMods.map(({ def, intensity }) => {
    // Small/planar particles cling via capillary film; large/dense chunks need mechanical traps (cavities/crevices)
    const sizeWeight = clamp((def.sizeMm - 1.0) / 5.5, 0, 1); // 0 = fine speck, 1 = big guanciale cube
    const filmGrip =
      def.capillaryCling *
      (0.45 + 0.55 * clamp(effectiveViscosityCp / 700, 0.15, 1.15)) *
      (0.7 + 0.3 * sauce.emulsionCohesion) *
      (sauce.bronzeDie ? 1.1 : 0.9);
    const mechTrap =
      (0.55 * pasta.particulateTrap + 0.28 * pasta.cavityVolume + 0.17 * pasta.creviceIndex) *
      (0.75 + 0.35 * tossIntensity);

    const rawRetention = (1 - sizeWeight) * filmGrip + sizeWeight * (0.32 * filmGrip + 0.82 * mechTrap);
    const retentionPct = clamp(rawRetention * 100, 8, 97);
    const strandedPct = 100 - retentionPct;

    // Contribution to total clinging mass (g per 100g pasta)
    const maxModMass = def.sizeMm > 4 ? 14 : def.sizeMm > 2 ? 5.5 : 3.2;
    const heldToss = maxModMass * intensity * (retentionPct / 100);
    const heldDrip = heldToss * (sizeWeight > 0.5 ? 0.36 : 0.62);
    tossParticulateG += heldToss;
    dripParticulateG += heldDrip;

    let mechanism = 'Capillary film adhesion';
    if (sizeWeight > 0.55) {
      mechanism =
        pasta.cavityVolume > 0.55
          ? 'Internal bore / cup scooping'
          : pasta.creviceIndex > 0.7
            ? 'Deep ridge & helix wedging'
            : 'Low mechanical trap (slides off)';
    } else if (def.id === 'pecorino') {
      mechanism = 'Emulsion-thickening micro-matrix';
    } else if (sauce.bronzeDie) {
      mechanism = 'Bronze-die micro-groove pinning';
    }

    return {
      modifier: def,
      intensity,
      retentionPct: Math.round(retentionPct),
      strandedPct: Math.round(strandedPct),
      mechanism,
    };
  });

  const tossBreakdown: ClingBreakdown = {
    surfaceFilmG: round1(tossSurfaceFilmG),
    crevicePoolG: round1(tossCrevicePoolG),
    cavityFillG: round1(tossCavityFillG),
    particulateG: round1(tossParticulateG),
    totalG: round1(tossSurfaceFilmG + tossCrevicePoolG + tossCavityFillG + tossParticulateG),
  };

  const dripBreakdown: ClingBreakdown = {
    surfaceFilmG: round1(dripSurfaceFilmG),
    crevicePoolG: round1(dripCrevicePoolG),
    cavityFillG: round1(dripCavityFillG),
    particulateG: round1(dripParticulateG),
    totalG: round1(dripSurfaceFilmG + dripCrevicePoolG + dripCavityFillG + dripParticulateG),
  };

  // 12. Time-Evolution Kinetics (t = 0..90s)
  // Rate constant k_toss depends on toss intensity, shear-thinning, and cavity complexity
  // Higher viscosity & deeper cavities take longer to reach saturation; vigorous tossing speeds it up
  const kToss =
    (0.055 + 0.085 * tossIntensity) *
    (0.75 + 0.45 * sauce.shearThinning) *
    (1 / (0.7 + 0.45 * Math.log10(effectiveViscosityCp / 10 + 1))) *
    (1 / (0.85 + 0.35 * pasta.cavityVolume));

  // Dripping is slower to wet crevices & actually experiences mild gravitational drainage after peak
  const kDrip =
    0.045 * (1 / (0.65 + 0.55 * Math.log10(effectiveViscosityCp / 10 + 1)));

  // Time to reach 95% of saturation: 1 - e^(-k*t) = 0.95 => t = 3 / k
  const tossSaturationTimeS = clamp(Math.round(3.0 / kToss), 8, 86);
  const dripSaturationTimeS = clamp(Math.round(2.9 / kDrip), 14, 88);

  // Emulsion stability (overheating high-emulsion sauces or starving starch risks splitting)
  const heatPenalty = sauce.temperatureC > 82 ? (sauce.temperatureC - 82) * 2.1 * sauce.emulsionCohesion : 0;
  const emulsionStability = clamp(
    Math.round(52 + 32 * sauce.emulsionCohesion + 24 * starchNorm - heatPenalty),
    18,
    99
  );

  const timeline: TimelinePoint[] = [];
  for (let t = 0; t <= 90; t += 2) {
    // Different compartments saturate at slightly different rates:
    // Surface wets fastest, crevices medium, internal cavities & particulates slowest
    const fSurfToss = 1 - Math.exp(-kToss * 1.45 * t);
    const fCrevToss = 1 - Math.exp(-kToss * 0.98 * t);
    const fCavToss = 1 - Math.exp(-kToss * 0.72 * t);
    const fPartToss = 1 - Math.exp(-kToss * 0.82 * t);

    // Slight over-toss emulsion fatigue past 1.6x saturation time if stability is low
    const overTossFatigue =
      t > tossSaturationTimeS * 1.45 && emulsionStability < 65
        ? 1 - 0.08 * ((t - tossSaturationTimeS * 1.45) / 40) * ((65 - emulsionStability) / 45)
        : 1;

    const tSurf = tossBreakdown.surfaceFilmG * fSurfToss * overTossFatigue;
    const tCrev = tossBreakdown.crevicePoolG * fCrevToss;
    const tCav = tossBreakdown.cavityFillG * fCavToss;
    const tPart = tossBreakdown.particulateG * fPartToss;
    const tTot = tSurf + tCrev + tCav + tPart;

    const fSurfDrip = 1 - Math.exp(-kDrip * 1.3 * t);
    const fCrevDrip = 1 - Math.exp(-kDrip * 0.85 * t);
    const fCavDrip = 1 - Math.exp(-kDrip * 0.55 * t);
    const fPartDrip = 1 - Math.exp(-kDrip * 0.65 * t);

    // Low-viscosity drip runoff slightly drains off exposed film after wetting
    const dripDrain =
      effectiveViscosityCp < 220 && t > 18
        ? 1 - 0.1 * ((220 - effectiveViscosityCp) / 220) * Math.min(1, (t - 18) / 45)
        : 1;

    const dSurf = dripBreakdown.surfaceFilmG * fSurfDrip * dripDrain;
    const dCrev = dripBreakdown.crevicePoolG * fCrevDrip;
    const dCav = dripBreakdown.cavityFillG * fCavDrip;
    const dPart = dripBreakdown.particulateG * fPartDrip;
    const dTot = dSurf + dCrev + dCav + dPart;

    timeline.push({
      t,
      toss: {
        surfaceFilmG: round1(tSurf),
        crevicePoolG: round1(tCrev),
        cavityFillG: round1(tCav),
        particulateG: round1(tPart),
        totalG: round1(tTot),
      },
      drip: {
        surfaceFilmG: round1(dSurf),
        crevicePoolG: round1(dCrev),
        cavityFillG: round1(dCav),
        particulateG: round1(dPart),
        totalG: round1(dTot),
      },
      tossSaturationPct: Math.min(100, Math.round((tTot / Math.max(1, tossBreakdown.totalG)) * 100)),
      dripSaturationPct: Math.min(100, Math.round((dTot / Math.max(1, tossBreakdown.totalG)) * 100)),
    });
  }

  // 13. Culinary Verdict
  const total = tossBreakdown.totalG;
  let verdict: SimulationResult['verdict'];
  if (emulsionStability < 45) {
    verdict = {
      label: 'Broken Emulsion Risk',
      tone: 'warning',
      summary:
        'Low starch or excessive heat reduces interfacial cohesion — oil separates from the pasta film. Add pasta water or lower pan heat.',
    };
  } else if (total < 32) {
    verdict = {
      label: 'Light Glossy Coat',
      tone: 'light',
      summary:
        'Thin, delicate film with high runoff. Ideal for aglio e olio or delicate seafood sauces, but chunky inclusions will pool in the bowl.',
    };
  } else if (total <= 78) {
    verdict = {
      label: 'Balanced Mantecatura',
      tone: 'optimal',
      summary:
        'Sweet spot for Italian dining: sauce coats every ridge and fills crevices cleanly without drowning the semolina texture.',
    };
  } else {
    verdict = {
      label: 'Maximum Sauce Payload',
      tone: 'heavy',
      summary:
        'Ultra-high sauce & particulate retention driven by deep crevices and cavities. Every forkful carries a dense pocket of sauce.',
    };
  }

  return {
    effectiveViscosityCp: Math.round(effectiveViscosityCp),
    tossViscosityCp: Math.round(tossViscosityCp),
    capillaryNumber: Number(capillaryNumber.toFixed(2)),
    filmThicknessUm: Math.round(filmThicknessUm),
    creviceFillPct: Math.round(creviceFillPct),
    emulsionStability,
    bronzeBonusPct,
    tossSaturationTimeS,
    dripSaturationTimeS,
    tossBreakdown,
    dripBreakdown,
    timeline,
    particulateRetentions,
    verdict,
  };
}

export function rankAllShapes(
  sauce: SauceState,
  tossIntensity = 0.72
): RankedShapeEntry[] {
  return PASTA_SHAPES.map((shape) => {
    const res = computeSimulation(shape, sauce, tossIntensity);
    const avgPart =
      res.particulateRetentions.length > 0
        ? Math.round(
            res.particulateRetentions.reduce((acc, p) => acc + p.retentionPct, 0) /
              res.particulateRetentions.length
          )
        : Math.round(shape.particulateTrap * 100);

    const score = Math.round(
      res.tossBreakdown.totalG * 0.72 + avgPart * 0.35 + (res.creviceFillPct * 0.12)
    );

    return {
      shape,
      totalTossG: res.tossBreakdown.totalG,
      totalDripG: res.dripBreakdown.totalG,
      creviceAndCavityG: round1(res.tossBreakdown.crevicePoolG + res.tossBreakdown.cavityFillG),
      particulateAvgPct: avgPart,
      saturationTimeS: res.tossSaturationTimeS,
      score,
    };
  }).sort((a, b) => b.score - a.score);
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
