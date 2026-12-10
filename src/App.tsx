import React, { useEffect, useMemo, useState } from 'react';
import {
  Box,
  Clock,
  Droplets,
  ExternalLink,
  Flame,
  Info,
  Pause,
  Play,
  Search,
  Sliders,
  Sparkles,
  Thermometer,
} from 'lucide-react';
import { PASTA_CATEGORIES, PASTA_SHAPES, PastaCategory, PastaShape } from './data/pastaShapes';
import { SAUCE_MODIFIERS, SAUCE_PRESETS, SauceState } from './data/sauces';
import { computeSimulation, rankAllShapes } from './physics/simulationEngine';
import { Pasta3DViewer } from './components/Pasta3DViewer';
import { DripVisualizer } from './components/DripVisualizer';
import { PanTossVisualizer } from './components/PanTossVisualizer';
import { AnalyticsPanel } from './components/AnalyticsPanel';
import { PastaIcon } from './components/PastaIcon';

type VizMode = '3d' | 'drip' | 'toss';

export function App() {
  const [selectedPastaId, setSelectedPastaId] = useState<PastaShape['id']>('rigatoni');
  const [sauce, setSauce] = useState<SauceState>(SAUCE_PRESETS[1]); // Pomodoro / Marinara default for high-contrast cling visibility
  const [vizMode, setVizMode] = useState<VizMode>('toss');
  const [tossIntensity, setTossIntensity] = useState(0.72);
  const [simTimeS, setSimTimeS] = useState(32);
  const [isPlayingTime, setIsPlayingTime] = useState(false);

  // Pasta filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<PastaCategory | 'All' | 'Obscure'>('All');

  const pasta = useMemo(
    () => PASTA_SHAPES.find((p) => p.id === selectedPastaId) ?? PASTA_SHAPES[0],
    [selectedPastaId]
  );

  const sim = useMemo(
    () => computeSimulation(pasta, sauce, tossIntensity),
    [pasta, sauce, tossIntensity]
  );

  const rankedShapes = useMemo(
    () => rankAllShapes(sauce, tossIntensity),
    [sauce, tossIntensity]
  );

  // Playback timer for timeline scrubber
  useEffect(() => {
    if (!isPlayingTime) return;
    const timer = window.setInterval(() => {
      setSimTimeS((t) => {
        if (t >= 90) {
          setIsPlayingTime(false);
          return 90;
        }
        return t + 2;
      });
    }, 180);
    return () => clearInterval(timer);
  }, [isPlayingTime]);

  const filteredPasta = useMemo(() => {
    return PASTA_SHAPES.filter((p) => {
      const q = searchQuery.trim().toLowerCase();
      const matchQ =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.region.toLowerCase().includes(q) ||
        p.italianMeaning.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q);
      const matchCat =
        selectedCategory === 'All'
          ? true
          : selectedCategory === 'Obscure'
            ? p.rarity === 'Obscure'
            : p.category === selectedCategory;
      return matchQ && matchCat;
    });
  }, [searchQuery, selectedCategory]);

  const toggleModifier = (modId: string) => {
    setSauce((prev) => {
      const current = prev.modifiers[modId] ?? 0;
      const nextMods = { ...prev.modifiers };
      if (current > 0.01) {
        delete nextMods[modId];
      } else {
        nextMods[modId] = 0.75;
      }
      return { ...prev, modifiers: nextMods };
    });
  };

  const setModifierIntensity = (modId: string, val: number) => {
    setSauce((prev) => ({
      ...prev,
      modifiers: { ...prev.modifiers, [modId]: val },
    }));
  };

  // Log-scale helper for viscosity slider (10 cP .. 3500 cP)
  const viscSliderVal = Math.log10(Math.max(10, sauce.viscosityCp));
  const handleViscSlider = (logVal: number) => {
    const cp = Math.round(Math.pow(10, logVal));
    setSauce((prev) => ({ ...prev, viscosityCp: cp }));
  };

  return (
    <div className="min-h-screen bg-[#0f0c0a] text-[#f5efe6]">
      {/* Top Header Bar */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0f0c0a]/85 backdrop-blur-xl">
        <div className="max-w-[1480px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#e8b84b] to-[#e05a33] flex items-center justify-center shadow-lg shadow-[#e05a33]/20">
              <Sparkles className="w-5 h-5 text-[#0f0c0a]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-serif-display text-xl font-bold tracking-tight text-[#f5efe6]">
                  PastaSim
                </h1>
                <span className="hidden sm:inline-block px-2 py-0.5 rounded-full text-[10px] font-mono-tech uppercase tracking-wider bg-[#e8b84b]/15 text-[#e8b84b] border border-[#e8b84b]/30">
                  Fluid Dynamics Lab
                </span>
              </div>
              <p className="text-[11px] text-[#a6998a] hidden md:block">
                32 Italian Pasta Geometries · Non-Newtonian Sauce Adhesion · Mantecatura Physics
              </p>
            </div>
          </div>

          {/* Active Pairing Summary Pill */}
          <div className="flex items-center gap-3">
            <div className="hidden lg:flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-[#171310] border border-white/10 text-xs">
              <PastaIcon shapeId={pasta.id} size={20} active />
              <span className="font-medium text-[#f5efe6]">{pasta.name}</span>
              <span className="text-[#a6998a]">×</span>
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: sauce.color }} />
              <span className="text-[#e8b84b]">{sauce.name}</span>
              <span className="w-px h-3.5 bg-white/10" />
              <span className="font-mono-tech text-[#5e9e56] font-semibold">
                {sim.tossBreakdown.totalG}g / 100g
              </span>
            </div>
            <a
              href="https://github.com/joaojeronimo/pastasim"
              target="_blank"
              rel="noreferrer"
              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[#a6998a] hover:text-[#f5efe6] transition"
              title="View on GitHub"
            >
              <ExternalLink className="w-4 h-4" />
            </a>
          </div>
        </div>
      </header>

      {/* Main Workspace Grid */}
      <main className="max-w-[1480px] mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* LEFT SIDEBAR: Pasta Atlas + Sauce Physics Controls */}
        <aside className="xl:col-span-4 space-y-5">
          {/* Pasta Shape Selector */}
          <section className="rounded-2xl bg-[#171310] border border-white/10 p-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-serif-display text-base font-semibold text-[#f5efe6]">
                Pasta Shape Atlas <span className="text-xs font-mono-tech text-[#a6998a]">({PASTA_SHAPES.length})</span>
              </h2>
              <button
                onClick={() =>
                  setSelectedCategory((c) => (c === 'Obscure' ? 'All' : 'Obscure'))
                }
                className={`px-2 py-0.5 rounded-full text-[10px] font-mono-tech uppercase border transition ${
                  selectedCategory === 'Obscure'
                    ? 'bg-[#9a5be0]/25 text-[#d7b8ff] border-[#9a5be0]/50'
                    : 'bg-white/5 text-[#a6998a] border-white/10 hover:text-[#f5efe6]'
                }`}
              >
                ★ Obscure Only
              </button>
            </div>

            {/* Search */}
            <div className="relative mb-2.5">
              <Search className="w-3.5 h-3.5 text-[#a6998a] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search spaghetti, radiatori, lorighittas, region..."
                className="w-full pl-8 pr-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-[#f5efe6] placeholder:text-[#786d62] focus:outline-none focus:border-[#e8b84b]/60"
              />
            </div>

            {/* Category pills */}
            <div className="flex gap-1.5 overflow-x-auto pb-2 mb-2">
              {(['All', ...PASTA_CATEGORIES] as const).map((cat) => (
                <button
                  key={cat}
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] whitespace-nowrap transition border ${
                    selectedCategory === cat
                      ? 'bg-[#e8b84b] text-[#0f0c0a] border-[#e8b84b] font-medium'
                      : 'bg-white/[0.03] text-[#a6998a] border-white/10 hover:text-[#f5efe6]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            {/* Scrollable Pasta Grid */}
            <div className="grid grid-cols-2 gap-1.5 max-h-[268px] overflow-y-auto pr-1">
              {filteredPasta.map((shape) => {
                const active = shape.id === pasta.id;
                return (
                  <button
                    key={shape.id}
                    onClick={() => setSelectedPastaId(shape.id)}
                    className={`text-left p-2 rounded-xl border transition flex items-center gap-2 ${
                      active
                        ? 'bg-[#e8b84b]/15 border-[#e8b84b]/60 shadow-inner'
                        : 'bg-white/[0.02] border-white/5 hover:bg-white/[0.05] hover:border-white/15'
                    }`}
                  >
                    <div
                      className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border ${
                        active
                          ? 'bg-[#e8b84b]/15 border-[#e8b84b]/40'
                          : 'bg-black/35 border-white/5'
                      }`}
                    >
                      <PastaIcon shapeId={shape.id} size={28} active={active} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-semibold text-[#f5efe6] truncate">
                          {shape.name}
                        </span>
                        {shape.rarity === 'Obscure' && (
                          <span className="w-1.5 h-1.5 rounded-full bg-[#b785ff] shrink-0" title="Obscure regional shape" />
                        )}
                      </div>
                      <div className="text-[10px] text-[#a6998a] truncate mt-0.5">
                        {shape.italianMeaning}
                      </div>
                      <div className="mt-1 flex items-center gap-1.5">
                        <div className="flex-1 h-1 rounded-full bg-white/10 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#e05a33]"
                            style={{ width: `${Math.round(shape.creviceIndex * 100)}%` }}
                          />
                        </div>
                        <span className="text-[9px] font-mono-tech text-[#a6998a]">
                          C:{Math.round(shape.creviceIndex * 100)}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Sauce Physics & Modifiers Panel */}
          <section className="rounded-2xl bg-[#171310] border border-white/10 p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-[#e05a33]" />
                <h2 className="font-serif-display text-base font-semibold text-[#f5efe6]">
                  Sauce Rheology &amp; Modifiers
                </h2>
              </div>
              <span
                className="w-4 h-4 rounded-full border border-white/20 shadow"
                style={{ backgroundColor: sauce.color }}
              />
            </div>

            {/* Sauce Presets */}
            <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 gap-1.5">
              {SAUCE_PRESETS.map((preset) => {
                const isCurrent = sauce.presetId === preset.presetId;
                return (
                  <button
                    key={preset.presetId}
                    onClick={() => setSauce({ ...preset, bronzeDie: sauce.bronzeDie })}
                    className={`flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs border transition text-left ${
                      isCurrent
                        ? 'bg-white/10 border-[#e8b84b]/60 text-[#f5efe6] font-medium'
                        : 'bg-white/[0.02] border-white/5 text-[#a6998a] hover:bg-white/[0.06] hover:text-[#f5efe6]'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: preset.color }}
                    />
                    <span className="truncate">{preset.name}</span>
                  </button>
                );
              })}
            </div>

            {/* Physics Sliders */}
            <div className="space-y-3 pt-1">
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-[#a6998a]">Base Viscosity (μ)</span>
                  <span className="font-mono-tech text-[#e8b84b]">
                    {sauce.viscosityCp} cP{' '}
                    <span className="text-[10px] text-[#a6998a]">
                      ({sauce.viscosityCp < 150 ? 'Oil-thin' : sauce.viscosityCp < 800 ? 'Silky' : sauce.viscosityCp < 1800 ? 'Rich' : 'Thick Ragù'})
                    </span>
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={3.544}
                  step={0.02}
                  value={viscSliderVal}
                  onChange={(e) => handleViscSlider(parseFloat(e.target.value))}
                  className="lab-slider"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-[#a6998a]">Shear-Thinning (Non-Newtonian)</span>
                  <span className="font-mono-tech text-[#f5efe6]">
                    {Math.round(sauce.shearThinning * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={sauce.shearThinning}
                  onChange={(e) =>
                    setSauce((s) => ({ ...s, shearThinning: parseFloat(e.target.value) }))
                  }
                  className="lab-slider"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-[#a6998a]">Emulsion Cohesion (Wetting)</span>
                  <span className="font-mono-tech text-[#f5efe6]">
                    {Math.round(sauce.emulsionCohesion * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={sauce.emulsionCohesion}
                  onChange={(e) =>
                    setSauce((s) => ({ ...s, emulsionCohesion: parseFloat(e.target.value) }))
                  }
                  className="lab-slider"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-[#a6998a]">Pasta Water Starch</span>
                    <span className="font-mono-tech text-[#e8b84b]">{sauce.starchPct}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={sauce.starchPct}
                    onChange={(e) =>
                      setSauce((s) => ({ ...s, starchPct: parseInt(e.target.value, 10) }))
                    }
                    className="lab-slider"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-[#a6998a] flex items-center gap-1">
                      <Thermometer className="w-3 h-3" /> Temp
                    </span>
                    <span className="font-mono-tech text-[#e05a33]">{sauce.temperatureC}°C</span>
                  </div>
                  <input
                    type="range"
                    min={45}
                    max={95}
                    step={1}
                    value={sauce.temperatureC}
                    onChange={(e) =>
                      setSauce((s) => ({ ...s, temperatureC: parseInt(e.target.value, 10) }))
                    }
                    className="lab-slider"
                  />
                </div>
              </div>

              {/* Bronze Die vs Teflon Die Toggle */}
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-black/35 border border-white/10">
                <div>
                  <div className="text-xs font-medium text-[#f5efe6]">Pasta Extrusion Die</div>
                  <div className="text-[10px] text-[#a6998a]">
                    {sauce.bronzeDie ? 'Bronze-die: rough porous micro-texture' : 'Teflon-die: smooth glossy surface'}
                  </div>
                </div>
                <div className="flex rounded-lg bg-black/50 p-0.5 border border-white/10 text-[11px]">
                  <button
                    onClick={() => setSauce((s) => ({ ...s, bronzeDie: true }))}
                    className={`px-2.5 py-1 rounded-md transition ${
                      sauce.bronzeDie ? 'bg-[#e8b84b] text-[#0f0c0a] font-semibold' : 'text-[#a6998a]'
                    }`}
                  >
                    Bronze
                  </button>
                  <button
                    onClick={() => setSauce((s) => ({ ...s, bronzeDie: false }))}
                    className={`px-2.5 py-1 rounded-md transition ${
                      !sauce.bronzeDie ? 'bg-white/20 text-[#f5efe6] font-semibold' : 'text-[#a6998a]'
                    }`}
                  >
                    Teflon
                  </button>
                </div>
              </div>
            </div>

            {/* Sauce Inclusions / Modifiers */}
            <div className="pt-2 border-t border-white/10">
              <div className="text-xs font-medium text-[#f5efe6] mb-2">
                Sauce Inclusions &amp; Modifiers
              </div>
              <div className="space-y-2">
                <div className="flex flex-wrap gap-1.5">
                  {SAUCE_MODIFIERS.map((mod) => {
                    const active = (sauce.modifiers[mod.id] ?? 0) > 0.01;
                    return (
                      <button
                        key={mod.id}
                        onClick={() => toggleModifier(mod.id)}
                        title={mod.description}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] border transition ${
                          active
                            ? 'bg-white/12 border-[#e8b84b]/60 text-[#f5efe6] font-medium'
                            : 'bg-white/[0.02] border-white/10 text-[#a6998a] hover:text-[#f5efe6]'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: mod.color }}
                        />
                        {mod.shortName}
                      </button>
                    );
                  })}
                </div>

                {/* Intensity sliders for active modifiers */}
                {SAUCE_MODIFIERS.filter((m) => (sauce.modifiers[m.id] ?? 0) > 0.01).map((mod) => (
                  <div
                    key={mod.id}
                    className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg bg-black/30 border border-white/5 text-[11px]"
                  >
                    <span
                      className="w-2 h-2 rounded-sm shrink-0"
                      style={{ backgroundColor: mod.color }}
                    />
                    <span className="text-[#f5efe6] w-24 truncate">{mod.shortName}</span>
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={sauce.modifiers[mod.id] ?? 0.5}
                      onChange={(e) => setModifierIntensity(mod.id, parseFloat(e.target.value))}
                      className="lab-slider flex-1"
                    />
                    <span className="font-mono-tech text-[#a6998a] w-8 text-right">
                      {Math.round((sauce.modifiers[mod.id] ?? 0) * 100)}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </aside>

        {/* RIGHT MAIN STAGE: Visualizers + Timeline + Full Analytics */}
        <div className="xl:col-span-8 space-y-6">
          {/* Visualizer Mode Switcher & Stage */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex p-1 rounded-xl bg-[#171310] border border-white/10">
                <button
                  onClick={() => setVizMode('3d')}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium transition ${
                    vizMode === '3d'
                      ? 'bg-[#e8b84b] text-[#0f0c0a] shadow'
                      : 'text-[#a6998a] hover:text-[#f5efe6]'
                  }`}
                >
                  <Box className="w-3.5 h-3.5" />
                  3D Crevice Lab
                </button>
                <button
                  onClick={() => setVizMode('drip')}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium transition ${
                    vizMode === 'drip'
                      ? 'bg-[#e05a33] text-white shadow'
                      : 'text-[#a6998a] hover:text-[#f5efe6]'
                  }`}
                >
                  <Droplets className="w-3.5 h-3.5" />
                  Sauce Drip Sim
                </button>
                <button
                  onClick={() => setVizMode('toss')}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium transition ${
                    vizMode === 'toss'
                      ? 'bg-[#e8b84b] text-[#0f0c0a] shadow'
                      : 'text-[#a6998a] hover:text-[#f5efe6]'
                  }`}
                >
                  <Flame className="w-3.5 h-3.5" />
                  Pan Toss (Mantecatura)
                </button>
              </div>

              {/* Quick Simulation Time Scrubber */}
              <div className="flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-[#171310] border border-white/10 text-xs">
                <button
                  onClick={() => {
                    if (simTimeS >= 90) setSimTimeS(0);
                    setIsPlayingTime((p) => !p);
                  }}
                  className="p-1 rounded-md bg-white/10 hover:bg-white/20 text-[#e8b84b] transition"
                  title="Play/Pause coating timeline"
                >
                  {isPlayingTime ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                </button>
                <Clock className="w-3.5 h-3.5 text-[#a6998a]" />
                <input
                  type="range"
                  min={0}
                  max={90}
                  step={2}
                  value={simTimeS}
                  onChange={(e) => {
                    setIsPlayingTime(false);
                    setSimTimeS(parseInt(e.target.value, 10));
                  }}
                  className="lab-slider w-24 sm:w-32"
                />
                <span className="font-mono-tech text-[#f5efe6] w-8">{simTimeS}s</span>
                <button
                  onClick={() => {
                    setIsPlayingTime(false);
                    setSimTimeS(sim.tossSaturationTimeS);
                  }}
                  className="px-2 py-0.5 rounded bg-[#e05a33]/20 text-[#f28a6b] hover:bg-[#e05a33]/30 font-mono-tech text-[10px] transition"
                  title="Jump to 95% Maximum Saturation point"
                >
                  t_sat
                </button>
              </div>
            </div>

            {/* Active Visualizer Canvas */}
            {vizMode === '3d' && (
              <Pasta3DViewer pasta={pasta} sauce={sauce} sim={sim} simTimeS={simTimeS} />
            )}
            {vizMode === 'drip' && <DripVisualizer pasta={pasta} sauce={sauce} sim={sim} />}
            {vizMode === 'toss' && (
              <PanTossVisualizer
                pasta={pasta}
                sauce={sauce}
                sim={sim}
                tossIntensity={tossIntensity}
                onTossIntensityChange={setTossIntensity}
              />
            )}

            {/* Pasta Geometry Profile Strip */}
            <div className="rounded-2xl bg-[#171310] border border-white/10 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-start gap-3 flex-1 min-w-0">
                <div className="w-12 h-12 rounded-xl bg-black/40 border border-[#e8b84b]/30 flex items-center justify-center shrink-0">
                  <PastaIcon shapeId={pasta.id} size={36} active />
                </div>
                <div className="space-y-1 flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-serif-display text-lg font-bold text-[#f5efe6]">
                      {pasta.name}
                    </h2>
                    <span className="text-xs italic text-[#a6998a]">“{pasta.italianMeaning}”</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono-tech bg-white/5 text-[#e8b84b] border border-white/10">
                      {pasta.category}
                    </span>
                    {pasta.rarity === 'Obscure' && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-mono-tech bg-[#9a5be0]/20 text-[#d7b8ff] border border-[#9a5be0]/40">
                        Obscure Regional
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#a6998a] leading-relaxed flex items-start gap-1.5">
                    <Info className="w-3.5 h-3.5 text-[#e8b84b] shrink-0 mt-0.5" />
                    <span>{pasta.physicsNote}</span>
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 shrink-0 font-mono-tech text-center">
                <div className="px-3 py-2 rounded-xl bg-black/35 border border-white/5">
                  <div className="text-[10px] text-[#a6998a]">AREA/MASS</div>
                  <div className="text-sm font-semibold text-[#f5efe6]">{pasta.surfaceAreaToMass}</div>
                  <div className="text-[9px] text-[#a6998a]">cm²/g</div>
                </div>
                <div className="px-3 py-2 rounded-xl bg-black/35 border border-white/5">
                  <div className="text-[10px] text-[#a6998a]">RIDGES</div>
                  <div className="text-sm font-semibold text-[#e8b84b]">
                    {pasta.ridgeCount > 0 ? pasta.ridgeCount : 'Smooth'}
                  </div>
                  <div className="text-[9px] text-[#a6998a]">
                    {pasta.ridgeDepthMm > 0 ? `${pasta.ridgeDepthMm}mm` : '0mm'}
                  </div>
                </div>
                <div className="px-3 py-2 rounded-xl bg-black/35 border border-white/5">
                  <div className="text-[10px] text-[#a6998a]">CAVITY</div>
                  <div className="text-sm font-semibold text-[#9a5be0]">
                    {Math.round(pasta.cavityVolume * 100)}%
                  </div>
                  <div className="text-[9px] text-[#a6998a]">scoop/bore</div>
                </div>
              </div>
            </div>
          </section>

          {/* Full Analytics & Charts Dashboard */}
          <AnalyticsPanel
            pasta={pasta}
            sauce={sauce}
            sim={sim}
            simTimeS={simTimeS}
            onSimTimeChange={(t) => {
              setIsPlayingTime(false);
              setSimTimeS(t);
            }}
            rankedShapes={rankedShapes}
            onSelectPasta={setSelectedPastaId}
          />
        </div>
      </main>

      <footer className="border-t border-white/10 mt-10 py-6 text-center text-xs text-[#786d62]">
        PastaSim · Pure-frontend culinary fluid-dynamics simulator · Built with React, Three.js &amp; HTML5 Canvas
      </footer>
    </div>
  );
}

export default App;
