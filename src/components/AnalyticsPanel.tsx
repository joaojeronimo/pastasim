import React, { useMemo, useState } from 'react';
import {
  Activity,
  Award,
  BookOpen,
  Clock,
  Droplet,
  FlaskConical,
  Gauge,
  Layers,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { PastaShape } from '../data/pastaShapes';
import { SauceState } from '../data/sauces';
import { RankedShapeEntry, SimulationResult } from '../physics/simulationEngine';
import { PastaIcon } from './PastaIcon';

interface Props {
  pasta: PastaShape;
  sauce: SauceState;
  sim: SimulationResult;
  simTimeS: number;
  onSimTimeChange: (t: number) => void;
  rankedShapes: RankedShapeEntry[];
  onSelectPasta: (id: PastaShape['id']) => void;
}

export const AnalyticsPanel: React.FC<Props> = ({
  pasta,
  sauce,
  sim,
  simTimeS,
  onSimTimeChange,
  rankedShapes,
  onSelectPasta,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [showStacked, setShowStacked] = useState(true);
  const [rankFilter, setRankFilter] = useState<'all' | 'obscure' | 'classic'>('all');
  const [showPhysicsNotes, setShowPhysicsNotes] = useState(false);

  // Chart geometry
  const W = 720;
  const H = 260;
  const pad = { top: 24, right: 24, bottom: 36, left: 48 };
  const innerW = W - pad.left - pad.right;
  const innerH = H - pad.top - pad.bottom;

  const maxG = useMemo(() => {
    const peak = Math.max(40, sim.tossBreakdown.totalG * 1.16);
    return Math.ceil(peak / 10) * 10;
  }, [sim.tossBreakdown.totalG]);

  const xOf = (t: number) => pad.left + (t / 90) * innerW;
  const yOf = (g: number) => pad.top + innerH - (Math.min(maxG, g) / maxG) * innerH;

  const tossLine = sim.timeline
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xOf(pt.t).toFixed(1)} ${yOf(pt.toss.totalG).toFixed(1)}`)
    .join(' ');

  const dripLine = sim.timeline
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xOf(pt.t).toFixed(1)} ${yOf(pt.drip.totalG).toFixed(1)}`)
    .join(' ');

  // Stacked band paths for Pan Toss compartments
  const makeAreaPath = (getBottom: (p: (typeof sim.timeline)[0]) => number, getTop: (p: (typeof sim.timeline)[0]) => number) => {
    const topPts = sim.timeline.map((p) => `${xOf(p.t).toFixed(1)},${yOf(getTop(p)).toFixed(1)}`).join(' L ');
    const botPts = [...sim.timeline]
      .reverse()
      .map((p) => `${xOf(p.t).toFixed(1)},${yOf(getBottom(p)).toFixed(1)}`)
      .join(' L ');
    return `M ${topPts} L ${botPts} Z`;
  };

  const areaSurface = makeAreaPath(
    () => 0,
    (p) => p.toss.surfaceFilmG
  );
  const areaCrevice = makeAreaPath(
    (p) => p.toss.surfaceFilmG,
    (p) => p.toss.surfaceFilmG + p.toss.crevicePoolG
  );
  const areaCavity = makeAreaPath(
    (p) => p.toss.surfaceFilmG + p.toss.crevicePoolG,
    (p) => p.toss.surfaceFilmG + p.toss.crevicePoolG + p.toss.cavityFillG
  );
  const areaPart = makeAreaPath(
    (p) => p.toss.surfaceFilmG + p.toss.crevicePoolG + p.toss.cavityFillG,
    (p) => p.toss.totalG
  );

  const activePt =
    hoverIdx !== null
      ? sim.timeline[hoverIdx]
      : sim.timeline[Math.min(sim.timeline.length - 1, Math.round(simTimeS / 2))];

  const currentRank = rankedShapes.findIndex((r) => r.shape.id === pasta.id) + 1;
  const filteredRanks = rankedShapes.filter((r) => {
    if (rankFilter === 'obscure') return r.shape.rarity === 'Obscure' || r.shape.rarity === 'Regional';
    if (rankFilter === 'classic') return r.shape.rarity === 'Classic';
    return true;
  });

  const tossAdvantagePct =
    sim.dripBreakdown.totalG > 0
      ? Math.round(((sim.tossBreakdown.totalG - sim.dripBreakdown.totalG) / sim.dripBreakdown.totalG) * 100)
      : 0;

  return (
    <div className="space-y-6">
      {/* 1. Time-Evolution Saturation Chart */}
      <section className="rounded-2xl bg-[#171310] border border-white/10 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#e8b84b]" />
              <h2 className="font-serif-display text-lg font-semibold text-[#f5efe6]">
                Sauce Cling &amp; Saturation Kinetics
              </h2>
            </div>
            <p className="text-xs text-[#a6998a] mt-0.5">
              Grams of sauce adhering per 100g dry {pasta.name} over 90 seconds. Hover or click chart to scrub time.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowStacked((s) => !s)}
              className={`px-2.5 py-1 rounded-lg text-xs border transition ${
                showStacked
                  ? 'bg-[#e8b84b]/15 text-[#e8b84b] border-[#e8b84b]/40'
                  : 'bg-white/5 text-[#a6998a] border-white/10 hover:text-[#f5efe6]'
              }`}
            >
              {showStacked ? 'Breakdown Layers: ON' : 'Breakdown Layers: OFF'}
            </button>
            <div className="px-2.5 py-1 rounded-lg bg-[#e05a33]/15 border border-[#e05a33]/35 text-xs font-mono-tech text-[#f28a6b]">
              95% Sat @ {sim.tossSaturationTimeS}s
            </div>
          </div>
        </div>

        <div className="relative w-full overflow-x-auto">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="w-full h-auto min-w-[520px] select-none cursor-crosshair"
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = ((e.clientX - rect.left) / rect.width) * W;
              const t = Math.max(0, Math.min(90, ((relX - pad.left) / innerW) * 90));
              const idx = Math.min(sim.timeline.length - 1, Math.max(0, Math.round(t / 2)));
              setHoverIdx(idx);
            }}
            onMouseLeave={() => setHoverIdx(null)}
            onClick={() => {
              if (hoverIdx !== null) onSimTimeChange(sim.timeline[hoverIdx].t);
            }}
          >
            {/* Horizontal grid lines */}
            {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
              const gVal = Math.round(maxG * frac);
              const y = yOf(gVal);
              return (
                <g key={frac}>
                  <line
                    x1={pad.left}
                    x2={W - pad.right}
                    y1={y}
                    y2={y}
                    stroke="rgba(245,239,230,0.08)"
                    strokeDasharray="3 4"
                  />
                  <text
                    x={pad.left - 8}
                    y={y + 4}
                    textAnchor="end"
                    fill="#8f8376"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {gVal}g
                  </text>
                </g>
              );
            })}

            {/* X axis ticks */}
            {[0, 15, 30, 45, 60, 75, 90].map((sec) => (
              <text
                key={sec}
                x={xOf(sec)}
                y={H - 12}
                textAnchor="middle"
                fill="#8f8376"
                fontSize="10"
                fontFamily="JetBrains Mono, monospace"
              >
                {sec}s
              </text>
            ))}

            {/* Stacked breakdown layers */}
            {showStacked && (
              <g opacity={0.42}>
                <path d={areaSurface} fill="#e8b84b" />
                <path d={areaCrevice} fill="#e05a33" />
                <path d={areaCavity} fill="#9a5be0" />
                <path d={areaPart} fill="#5e9e56" />
              </g>
            )}

            {/* Saturation threshold vertical marker */}
            <line
              x1={xOf(sim.tossSaturationTimeS)}
              x2={xOf(sim.tossSaturationTimeS)}
              y1={pad.top}
              y2={H - pad.bottom}
              stroke="#e05a33"
              strokeWidth={1.5}
              strokeDasharray="4 4"
            />
            <rect
              x={Math.min(W - pad.right - 118, xOf(sim.tossSaturationTimeS) + 6)}
              y={pad.top + 2}
              width={112}
              height={18}
              rx={4}
              fill="#241612"
              stroke="rgba(224,90,51,0.5)"
            />
            <text
              x={Math.min(W - pad.right - 62, xOf(sim.tossSaturationTimeS) + 62)}
              y={pad.top + 14}
              textAnchor="middle"
              fill="#f28a6b"
              fontSize="9.5"
              fontFamily="JetBrains Mono, monospace"
            >
              MAX SAT t={sim.tossSaturationTimeS}s
            </text>

            {/* Passive Drip curve */}
            <path
              d={dripLine}
              fill="none"
              stroke="#a6998a"
              strokeWidth={2}
              strokeDasharray="6 4"
            />

            {/* Pan Toss total curve */}
            <path d={tossLine} fill="none" stroke="#f5efe6" strokeWidth={2.6} />

            {/* Active scrubber / hover line */}
            {activePt && (
              <g>
                <line
                  x1={xOf(activePt.t)}
                  x2={xOf(activePt.t)}
                  y1={pad.top}
                  y2={H - pad.bottom}
                  stroke="rgba(232,184,75,0.65)"
                  strokeWidth={1.2}
                />
                <circle
                  cx={xOf(activePt.t)}
                  cy={yOf(activePt.toss.totalG)}
                  r={5}
                  fill="#e8b84b"
                  stroke="#0f0c0a"
                  strokeWidth={2}
                />
                <circle
                  cx={xOf(activePt.t)}
                  cy={yOf(activePt.drip.totalG)}
                  r={4}
                  fill="#a6998a"
                  stroke="#0f0c0a"
                  strokeWidth={2}
                />
              </g>
            )}
          </svg>
        </div>

        {/* Live Readout Strip & Legend */}
        <div className="mt-3 pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-4 font-mono-tech">
            <span className="text-[#a6998a]">
              t = <strong className="text-[#f5efe6]">{activePt.t}s</strong>
            </span>
            <span className="text-[#e8b84b]">
              Pan Toss: <strong>{activePt.toss.totalG}g</strong> ({activePt.tossSaturationPct}%)
            </span>
            <span className="text-[#a6998a]">
              Ladle Drip: <strong className="text-[#f5efe6]">{activePt.drip.totalG}g</strong>
            </span>
            <span className="text-[#5e9e56]">
              Mantecatura Gain: <strong>+{tossAdvantagePct}%</strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#a6998a]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#e8b84b]/70" /> Surface ({activePt.toss.surfaceFilmG}g)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#e05a33]/70" /> Crevices ({activePt.toss.crevicePoolG}g)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#9a5be0]/70" /> Cavities ({activePt.toss.cavityFillG}g)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#5e9e56]/70" /> Inclusions ({activePt.toss.particulateG}g)
            </span>
          </div>
        </div>
      </section>

      {/* 2. Culinary Fluid Dynamics Telemetry Grid (Well-Explained!) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl bg-[#171310] border border-white/10 p-4">
          <div className="flex items-center justify-between text-[#a6998a] text-xs mb-1">
            <span>Capillary Number (Ca)</span>
            <Gauge className="w-3.5 h-3.5 text-[#e8b84b]" />
          </div>
          <div className="font-mono-tech text-2xl font-semibold text-[#f5efe6]">
            {sim.capillaryNumber}
          </div>
          <p className="text-[11px] text-[#a6998a] mt-1.5 leading-relaxed">
            Ratio of viscous drag to surface tension (<code className="text-[#e8b84b]">μU/γ</code>). Higher Ca thickens the Landau-Levich coating film.
          </p>
        </div>

        <div className="rounded-2xl bg-[#171310] border border-white/10 p-4">
          <div className="flex items-center justify-between text-[#a6998a] text-xs mb-1">
            <span>Shear-Thinning Drop</span>
            <Activity className="w-3.5 h-3.5 text-[#e05a33]" />
          </div>
          <div className="font-mono-tech text-xl font-semibold text-[#f5efe6]">
            {sim.effectiveViscosityCp} <span className="text-[#a6998a] text-sm">→</span>{' '}
            <span className="text-[#e05a33]">{sim.tossViscosityCp} cP</span>
          </div>
          <p className="text-[11px] text-[#a6998a] mt-1.5 leading-relaxed">
            During pan tossing, shear stress thins the sauce so it penetrates narrow ridges &amp; bores, then re-thickens on the plate.
          </p>
        </div>

        <div className="rounded-2xl bg-[#171310] border border-white/10 p-4">
          <div className="flex items-center justify-between text-[#a6998a] text-xs mb-1">
            <span>Emulsion Stability</span>
            <FlaskConical className="w-3.5 h-3.5 text-[#5e9e56]" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="font-mono-tech text-2xl font-semibold text-[#f5efe6]">
              {sim.emulsionStability}%
            </span>
            <span className="text-[11px] font-mono-tech text-[#5e9e56]">
              {sim.emulsionStability >= 75 ? 'Glossy' : sim.emulsionStability >= 50 ? 'Stable' : 'Split Risk'}
            </span>
          </div>
          <p className="text-[11px] text-[#a6998a] mt-1.5 leading-relaxed">
            Pasta water starch ({sauce.starchPct}%) binds fat &amp; water at {sauce.temperatureC}°C. Above 82°C, egg/cheese emulsions risk splitting.
          </p>
        </div>

        <div className="rounded-2xl bg-[#171310] border border-white/10 p-4">
          <div className="flex items-center justify-between text-[#a6998a] text-xs mb-1">
            <span>Die Micro-Roughness</span>
            <Layers className="w-3.5 h-3.5 text-[#e8b84b]" />
          </div>
          <div className="font-mono-tech text-2xl font-semibold text-[#f5efe6]">
            {sauce.bronzeDie ? '+24%' : '−12%'}
          </div>
          <p className="text-[11px] text-[#a6998a] mt-1.5 leading-relaxed">
            {sauce.bronzeDie
              ? 'Bronze-die extrusion leaves microscopic semolina abrasions that anchor sauce films and herbs.'
              : 'Teflon-die extrusion yields a slick glassy exterior with higher runoff and lower starch release.'}
          </p>
        </div>
      </section>

      {/* 3. Particulate Retention & Pan-vs-Drip Side-by-Side */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Particulate Capture Breakdown */}
        <section className="rounded-2xl bg-[#171310] border border-white/10 p-5">
          <div className="flex items-center gap-2 mb-1">
            <Sparkles className="w-4 h-4 text-[#5e9e56]" />
            <h3 className="font-serif-display text-base font-semibold text-[#f5efe6]">
              Inclusion &amp; Particulate Retention
            </h3>
          </div>
          <p className="text-xs text-[#a6998a] mb-4">
            Percentage of each solid modifier that clings onto your fork vs. stays stranded at the bottom of the bowl.
          </p>

          {sim.particulateRetentions.length === 0 ? (
            <div className="rounded-xl bg-white/[0.03] border border-dashed border-white/10 p-6 text-center text-xs text-[#a6998a]">
              No solid modifiers enabled. Toggle Guanciale, Parsley, Black Pepper, or Pecorino in the Sauce Lab to model particulate trapping.
            </div>
          ) : (
            <div className="space-y-3.5">
              {sim.particulateRetentions.map((pr) => (
                <div key={pr.modifier.id} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-sm border border-white/20"
                        style={{ backgroundColor: pr.modifier.color }}
                      />
                      <span className="font-medium text-[#f5efe6]">{pr.modifier.name}</span>
                      <span className="text-[10px] font-mono-tech text-[#a6998a]">
                        ({pr.modifier.sizeMm}mm)
                      </span>
                    </div>
                    <span className="font-mono-tech font-semibold text-[#e8b84b]">
                      {pr.retentionPct}% on pasta
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden flex">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${pr.retentionPct}%`,
                        backgroundColor: pr.modifier.color,
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[#a6998a]">
                    <span>Mechanism: {pr.mechanism}</span>
                    <span className="font-mono-tech">{pr.strandedPct}% left in bowl</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Pan Toss vs Passive Drip Comparison */}
        <section className="rounded-2xl bg-[#171310] border border-white/10 p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <Droplet className="w-4 h-4 text-[#e05a33]" />
              <h3 className="font-serif-display text-base font-semibold text-[#f5efe6]">
                Pan Tossing vs. Passive Dripping
              </h3>
            </div>
            <p className="text-xs text-[#a6998a] mb-4">
              How mechanical agitation and shear-thinning unlock crevices and internal bores compared to pouring sauce over plated pasta.
            </p>

            <div className="space-y-4">
              {[
                { label: 'Sauté Pan Toss (Mantecatura)', data: sim.tossBreakdown, sat: sim.tossSaturationTimeS },
                { label: 'Passive Ladle Drip', data: sim.dripBreakdown, sat: sim.dripSaturationTimeS },
              ].map((row) => {
                const scale = Math.max(1, sim.tossBreakdown.totalG);
                return (
                  <div key={row.label} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#f5efe6]">{row.label}</span>
                      <span className="font-mono-tech text-[#e8b84b]">
                        {row.data.totalG} g / 100g{' '}
                        <span className="text-[#a6998a]">(sat {row.sat}s)</span>
                      </span>
                    </div>
                    <div className="w-full h-4 rounded-lg bg-white/5 overflow-hidden flex">
                      <div
                        style={{ width: `${(row.data.surfaceFilmG / scale) * 100}%` }}
                        className="bg-[#e8b84b]/80 h-full"
                        title={`Surface film: ${row.data.surfaceFilmG}g`}
                      />
                      <div
                        style={{ width: `${(row.data.crevicePoolG / scale) * 100}%` }}
                        className="bg-[#e05a33]/85 h-full"
                        title={`Crevices: ${row.data.crevicePoolG}g`}
                      />
                      <div
                        style={{ width: `${(row.data.cavityFillG / scale) * 100}%` }}
                        className="bg-[#9a5be0]/85 h-full"
                        title={`Cavities: ${row.data.cavityFillG}g`}
                      />
                      <div
                        style={{ width: `${(row.data.particulateG / scale) * 100}%` }}
                        className="bg-[#5e9e56]/85 h-full"
                        title={`Particulates: ${row.data.particulateG}g`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-5 rounded-xl bg-white/[0.03] border border-white/10 p-3.5 text-xs">
            <div className="flex items-center justify-between mb-1">
              <span className="font-semibold text-[#f5efe6]">Verdict: {sim.verdict.label}</span>
              <span className="font-mono-tech text-[#e8b84b]">
                Rank #{currentRank} / {rankedShapes.length}
              </span>
            </div>
            <p className="text-[#a6998a] leading-relaxed">{sim.verdict.summary}</p>
          </div>
        </section>
      </div>

      {/* 4. 32-Shape Leaderboard for Current Sauce */}
      <section className="rounded-2xl bg-[#171310] border border-white/10 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-[#e8b84b]" />
              <h3 className="font-serif-display text-base font-semibold text-[#f5efe6]">
                All-Shapes Adhesion Leaderboard for {sauce.name}
              </h3>
            </div>
            <p className="text-xs text-[#a6998a] mt-0.5">
              Every pasta shape simulated under your exact viscosity, starch, temperature, and modifier settings. Click any row to load.
            </p>
          </div>
          <div className="flex items-center gap-1 bg-black/40 p-1 rounded-lg border border-white/10 text-xs">
            {(['all', 'obscure', 'classic'] as const).map((f) => (
              <button
                key={f}
                onClick={() => setRankFilter(f)}
                className={`px-2.5 py-1 rounded-md capitalize transition ${
                  rankFilter === f
                    ? 'bg-[#e8b84b] text-[#0f0c0a] font-medium'
                    : 'text-[#a6998a] hover:text-[#f5efe6]'
                }`}
              >
                {f === 'obscure' ? 'Obscure & Regional' : f}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-[340px] overflow-y-auto pr-1">
          {filteredRanks.map((entry) => {
            const globalRank = rankedShapes.findIndex((r) => r.shape.id === entry.shape.id) + 1;
            const isSelected = entry.shape.id === pasta.id;
            const barPct = Math.min(100, (entry.totalTossG / Math.max(1, rankedShapes[0].totalTossG)) * 100);
            return (
              <button
                key={entry.shape.id}
                onClick={() => onSelectPasta(entry.shape.id)}
                className={`w-full text-left p-3 rounded-xl border transition flex items-center justify-between gap-3 ${
                  isSelected
                    ? 'bg-[#e8b84b]/12 border-[#e8b84b]/50'
                    : 'bg-white/[0.02] border-white/5 hover:bg-white/[0.05] hover:border-white/15'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono-tech text-[11px] text-[#a6998a] w-6">#{globalRank}</span>
                    <PastaIcon shapeId={entry.shape.id} size={22} active={isSelected} />
                    <span className="font-medium text-sm text-[#f5efe6] truncate">
                      {entry.shape.name}
                    </span>
                    {entry.shape.rarity === 'Obscure' && (
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-mono-tech uppercase bg-[#9a5be0]/20 text-[#cca4ff] border border-[#9a5be0]/30">
                        Obscure
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 ml-8 w-[calc(100%-2rem)] h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${barPct}%`,
                        backgroundColor: isSelected ? '#e8b84b' : sauce.color,
                      }}
                    />
                  </div>
                </div>
                <div className="text-right font-mono-tech shrink-0">
                  <div className="text-xs font-semibold text-[#f5efe6]">
                    {entry.totalTossG}g
                  </div>
                  <div className="text-[10px] text-[#a6998a]">
                    {entry.particulateAvgPct}% bits · {entry.saturationTimeS}s
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 5. Collapsible Physics Model Documentation */}
      <section className="rounded-2xl bg-[#171310] border border-white/10 p-5">
        <button
          onClick={() => setShowPhysicsNotes((v) => !v)}
          className="w-full flex items-center justify-between text-left"
        >
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[#e8b84b]" />
            <span className="font-serif-display text-base font-semibold text-[#f5efe6]">
              How the Culinary Fluid-Dynamics Model Works
            </span>
          </div>
          <span className="text-xs font-mono-tech text-[#e8b84b]">
            {showPhysicsNotes ? 'Hide equations ▲' : 'Read methodology ▼'}
          </span>
        </button>

        {showPhysicsNotes && (
          <div className="mt-4 pt-4 border-t border-white/10 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-[#a6998a] leading-relaxed">
            <div className="space-y-1">
              <h4 className="font-semibold text-[#f5efe6]">1. Landau-Levich-Derjaguin Coating Film</h4>
              <p>
                When pasta lifts out of a sauce pool during tossing, the residual film thickness scales with the Capillary Number <code className="text-[#e8b84b]">Ca = μU / γ</code> as <code className="text-[#e8b84b]">h ∝ Ca^(2/3)</code>. Bronze-die extrusion adds micro-roughness (+24% effective retention) compared to smooth Teflon dies.
              </p>
            </div>
            <div className="space-y-1">
              <h4 className="font-semibold text-[#f5efe6]">2. Herschel-Bulkley Shear-Thinning</h4>
              <p>
                Tomato sauces, ragù, and cheese emulsions are non-Newtonian: under high pan-toss shear (<code className="text-[#e8b84b]">γ̇</code>), apparent viscosity drops so fluid penetrates narrow ridges and hollow bores, then recovers yield stress on the plate to stop drainage.
              </p>
            </div>
            <div className="space-y-1">
              <h4 className="font-semibold text-[#f5efe6]">3. Capillary Pinning &amp; Crevice Trapping</h4>
              <p>
                Deep grooves (Rigatoni, Radiatori, Fusilli, Mafaldine) create concave liquid menisci where Laplace pressure counteracts gravity. However, ultra-high viscosity sauces can bridge over very fine grooves unless shear-thinned.
              </p>
            </div>
            <div className="space-y-1">
              <h4 className="font-semibold text-[#f5efe6]">4. Two-Regime Particulate Capture</h4>
              <p>
                Light planar herbs (parsley) and fine grains (black pepper) adhere via capillary film tension, while dense chunks (guanciale, ragù meat) obey inertial mechanics and require cavities, scoops, or deep helical channels.
              </p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
