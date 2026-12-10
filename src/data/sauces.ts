export interface SauceModifierDef {
  id: string;
  name: string;
  shortName: string;
  color: string;
  secondaryColor: string;
  sizeMm: number;
  density: number; // g/cm3
  shape: 'cube' | 'flake' | 'speck' | 'granule' | 'crumble';
  viscosityBoost: number; // fractional viscosity increase at full intensity
  capillaryCling: number; // 0-1 natural stickiness to wet sauce film
  description: string;
}

export interface SauceState {
  presetId: string;
  name: string;
  color: string;
  highlightColor: string;
  viscosityCp: number; // 10 to 3500 cP
  shearThinning: number; // 0 (Newtonian) to 1 (strongly shear-thinning)
  emulsionCohesion: number; // 0 (broken oil/water) to 1 (glossy bound emulsion)
  starchPct: number; // 0 to 100 (pasta cooking water mantecatura)
  temperatureC: number; // 45 to 95 C
  bronzeDie: boolean; // true = bronze-die extruded (rough), false = teflon (smooth)
  modifiers: Record<string, number>; // modifierId -> intensity 0..1
}

export const SAUCE_MODIFIERS: SauceModifierDef[] = [
  {
    id: 'guanciale',
    name: 'Crispy Guanciale',
    shortName: 'Guanciale',
    color: '#8f3b28',
    secondaryColor: '#d9a48f',
    sizeMm: 6.5,
    density: 1.08,
    shape: 'cube',
    viscosityBoost: 0.06,
    capillaryCling: 0.22,
    description: 'Dense rendered pork jowl cubes. High inertia makes them slide off smooth strands unless mechanically trapped by tubes, cups, or deep ridges.',
  },
  {
    id: 'parsley',
    name: 'Chopped Flat-Leaf Parsley',
    shortName: 'Parsley',
    color: '#3f8f47',
    secondaryColor: '#66b860',
    sizeMm: 2.8,
    density: 0.85,
    shape: 'flake',
    viscosityBoost: 0.02,
    capillaryCling: 0.88,
    description: 'Ultra-thin planar herb leaves with high surface-area-to-weight ratio. Strong capillary tension glues them flat onto wet sauce films.',
  },
  {
    id: 'black_pepper',
    name: 'Coarse Black Pepper',
    shortName: 'Black Pepper',
    color: '#221d1a',
    secondaryColor: '#4a403a',
    sizeMm: 1.1,
    density: 1.15,
    shape: 'speck',
    viscosityBoost: 0.03,
    capillaryCling: 0.82,
    description: 'Fine aromatic grains that stay suspended in emulsions and nestle effortlessly into bronze-die micro-grooves.',
  },
  {
    id: 'pecorino',
    name: 'Grated Pecorino Romano',
    shortName: 'Pecorino',
    color: '#f2e3bc',
    secondaryColor: '#fff6dc',
    sizeMm: 0.9,
    density: 1.12,
    shape: 'granule',
    viscosityBoost: 0.42,
    capillaryCling: 0.92,
    description: 'Melts partially into the emulsion, dramatically raising apparent viscosity and yield stress while adding micro-grain cling.',
  },
  {
    id: 'chili_flakes',
    name: 'Peperoncino Chili Flakes',
    shortName: 'Chili Flakes',
    color: '#c92a1d',
    secondaryColor: '#e8a238',
    sizeMm: 2.4,
    density: 0.92,
    shape: 'flake',
    viscosityBoost: 0.02,
    capillaryCling: 0.72,
    description: 'Crisp pepper flakes and seeds. Light enough to ride oil films, lodging cleanly into helical grooves and ruffled edges.',
  },
  {
    id: 'ragu_bits',
    name: 'Slow-Braised Ragù Crumbles',
    shortName: 'Ragù Meat',
    color: '#6b2c1d',
    secondaryColor: '#94432e',
    sizeMm: 5.2,
    density: 1.14,
    shape: 'crumble',
    viscosityBoost: 0.25,
    capillaryCling: 0.34,
    description: 'Heavy braised beef, pork, and soffritto crumbles. Demands wide ribbons (pappardelle), deep scoops (conchiglie), or wide ridged tubes.',
  },
  {
    id: 'pine_nuts',
    name: 'Pine Nuts & Basil Grit',
    shortName: 'Pesto Grit',
    color: '#d9c698',
    secondaryColor: '#4c8c3d',
    sizeMm: 3.4,
    density: 1.02,
    shape: 'crumble',
    viscosityBoost: 0.16,
    capillaryCling: 0.58,
    description: 'Coarse mortar-crushed pine nuts and basil fibers. Thrives in twisted shapes like trofie and fusilli that act as mechanical scoops.',
  },
  {
    id: 'garlic',
    name: 'Confit Minced Garlic',
    shortName: 'Garlic',
    color: '#ead39c',
    secondaryColor: '#c79a4b',
    sizeMm: 2.0,
    density: 1.05,
    shape: 'speck',
    viscosityBoost: 0.04,
    capillaryCling: 0.68,
    description: 'Soft golden garlic bits suspended in oil or tomato emulsions; clings well to rough bronze-die exteriors.',
  },
];

export const SAUCE_PRESETS: SauceState[] = [
  {
    presetId: 'carbonara',
    name: 'Carbonara',
    color: '#e5b546',
    highlightColor: '#fae08c',
    viscosityCp: 920,
    shearThinning: 0.72,
    emulsionCohesion: 0.88,
    starchPct: 68,
    temperatureC: 68,
    bronzeDie: true,
    modifiers: { guanciale: 0.85, black_pepper: 0.8, pecorino: 0.75 },
  },
  {
    presetId: 'marinara',
    name: 'Pomodoro / Marinara',
    color: '#c93622',
    highlightColor: '#ef6346',
    viscosityCp: 460,
    shearThinning: 0.65,
    emulsionCohesion: 0.72,
    starchPct: 45,
    temperatureC: 82,
    bronzeDie: true,
    modifiers: { parsley: 0.5, garlic: 0.55 },
  },
  {
    presetId: 'ragu',
    name: 'Ragù alla Bolognese',
    color: '#8f2e1c',
    highlightColor: '#c45238',
    viscosityCp: 2150,
    shearThinning: 0.82,
    emulsionCohesion: 0.78,
    starchPct: 50,
    temperatureC: 84,
    bronzeDie: true,
    modifiers: { ragu_bits: 0.95, pecorino: 0.45, black_pepper: 0.35 },
  },
  {
    presetId: 'pesto',
    name: 'Pesto alla Genovese',
    color: '#437c34',
    highlightColor: '#76b859',
    viscosityCp: 1280,
    shearThinning: 0.55,
    emulsionCohesion: 0.64,
    starchPct: 40,
    temperatureC: 58,
    bronzeDie: true,
    modifiers: { pine_nuts: 0.8, pecorino: 0.6, garlic: 0.35 },
  },
  {
    presetId: 'cacio_e_pepe',
    name: 'Cacio e Pepe',
    color: '#e8dec5',
    highlightColor: '#fff8e6',
    viscosityCp: 1120,
    shearThinning: 0.78,
    emulsionCohesion: 0.92,
    starchPct: 85,
    temperatureC: 66,
    bronzeDie: true,
    modifiers: { black_pepper: 0.95, pecorino: 0.95 },
  },
  {
    presetId: 'aglio_e_olio',
    name: 'Aglio e Olio',
    color: '#c9a63a',
    highlightColor: '#f2d974',
    viscosityCp: 65,
    shearThinning: 0.18,
    emulsionCohesion: 0.52,
    starchPct: 55,
    temperatureC: 78,
    bronzeDie: true,
    modifiers: { parsley: 0.85, chili_flakes: 0.7, garlic: 0.85 },
  },
  {
    presetId: 'arrabbiata',
    name: 'Arrabbiata',
    color: '#b82518',
    highlightColor: '#eb4d38',
    viscosityCp: 380,
    shearThinning: 0.6,
    emulsionCohesion: 0.68,
    starchPct: 40,
    temperatureC: 85,
    bronzeDie: true,
    modifiers: { chili_flakes: 0.9, parsley: 0.75, garlic: 0.65 },
  },
  {
    presetId: 'alfredo',
    name: 'Burro e Parmigiano',
    color: '#f0dfba',
    highlightColor: '#fff6de',
    viscosityCp: 1650,
    shearThinning: 0.74,
    emulsionCohesion: 0.94,
    starchPct: 75,
    temperatureC: 72,
    bronzeDie: true,
    modifiers: { pecorino: 0.85, black_pepper: 0.45, parsley: 0.25 },
  },
];
