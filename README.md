# PastaSim — Culinary Fluid Dynamics & Sauce Adhesion Lab

An interactive, pure-frontend physics simulator modeling how **32 Italian pasta shapes** (from classics like *Rigatoni* and *Spaghetti* to obscure regional shapes like *Lorighittas*, *Radiatori*, *Vesuvio*, *Creste di Gallo*, *Fiori*, and *Sagne 'ncannulate*) interact with sauces, viscosity, shear-thinning, and solid inclusions.

**Live App:** https://joaojeronimo.github.io/pastasim/

## Features
- **32 Procedural 3D Pasta Shapes (Three.js):** Orbit, zoom, inspect wireframe topology, and toggle a **Crevice & Film Thickness Heatmap** showing local pooling in grooves, folds, and internal bores.
- **Sauce Rheology & Modifiers:** Tune base viscosity (10–3500 cP), Herschel-Bulkley shear-thinning, emulsion cohesion, pasta water starch, pan temperature, Bronze vs. Teflon extrusion die, and 8 physical inclusions (*Guanciale*, *Chopped Parsley*, *Coarse Black Pepper*, *Grated Pecorino*, *Chili Flakes*, *Ragù Crumbles*, *Pine Nuts & Basil Grit*, *Confit Garlic*).
- **Three Real-Time Visualizers:**
  1. **3D Crevice Lab** — Live WebGL coating & 3D particulate attachment.
  2. **Passive Sauce Drip Sim** — 2D droplet/stream runoff vs. crevice pinning from a ladle.
  3. **Sauté Pan Toss (Mantecatura)** — 2D parabolic pan-tossing physics with sauce splashing and live piece coating.
- **Time-Evolution & Saturation Analytics:** Interactive saturation curve (0–90s) with 95% max saturation marker (`t_sat`), Pan Toss vs. Passive Drip comparison, Capillary Number (`Ca`), particulate retention breakdown, and a live 32-shape adhesion leaderboard.

## Local Development
```bash
npm install
npm run dev
```
