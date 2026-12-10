import React, { useEffect, useRef, useState } from 'react';
import { Droplets, Pause, Play, RotateCcw } from 'lucide-react';
import { PastaShape } from '../data/pastaShapes';
import { SAUCE_MODIFIERS, SauceState } from '../data/sauces';
import { SimulationResult } from '../physics/simulationEngine';

interface Props {
  pasta: PastaShape;
  sauce: SauceState;
  sim: SimulationResult;
}

interface Drop {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  state: 'falling' | 'sliding' | 'trapped' | 'runoff';
  modColor?: string;
  modSize?: number;
  modHeavy?: boolean;
  life: number;
}

export const DripVisualizer: React.FC<Props> = ({ pasta, sauce, sim }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [running, setRunning] = useState(true);
  const [stats, setStats] = useState({ poured: 0, clinging: 0, runoff: 0, creviceFill: 0 });
  const dropsRef = useRef<Drop[]>([]);
  const pourBurstRef = useRef(0);
  const runningRef = useRef(running);
  const accRef = useRef({ poured: 0, clinging: 0, runoff: 0, coatLevel: 0 });

  useEffect(() => {
    runningRef.current = running;
  }, [running]);

  const resetSim = () => {
    dropsRef.current = [];
    accRef.current = { poured: 0, clinging: 0, runoff: 0, coatLevel: 0 };
    setStats({ poured: 0, clinging: 0, runoff: 0, creviceFill: 0 });
  };

  useEffect(() => {
    resetSim();
  }, [pasta.id, sauce.presetId]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let frame = 0;

    const viscNorm = Math.min(1, Math.log10(sim.effectiveViscosityCp / 10) / Math.log10(350));
    const activeMods = SAUCE_MODIFIERS.filter((m) => (sauce.modifiers[m.id] ?? 0) > 0.05).map((m) => ({
      def: m,
      intensity: sauce.modifiers[m.id] ?? 0,
    }));

    // Pasta collision geometry in normalized canvas coordinates
    const drawPastaProfile = (w: number, h: number, coat: number) => {
      const cx = w * 0.5;
      const cy = h * 0.56;
      const pw = Math.min(240, w * 0.42);
      const ph = 78;

      ctx.save();
      ctx.translate(cx, cy);

      // Subtle plate shadow below
      const plateGrad = ctx.createRadialGradient(0, 128, 12, 0, 128, 175);
      plateGrad.addColorStop(0, 'rgba(245, 239, 230, 0.09)');
      plateGrad.addColorStop(1, 'rgba(245, 239, 230, 0)');
      ctx.fillStyle = plateGrad;
      ctx.beginPath();
      ctx.ellipse(0, 128, 175, 22, 0, 0, Math.PI * 2);
      ctx.fill();

      // Draw pooled runoff sauce on plate
      const poolR = Math.min(130, 26 + accRef.current.runoff * 0.9);
      if (accRef.current.runoff > 2) {
        ctx.fillStyle = sauce.color;
        ctx.globalAlpha = 0.85;
        ctx.beginPath();
        ctx.ellipse(0, 128, poolR, Math.min(14, 4 + accRef.current.runoff * 0.1), 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      // Draw shape-specific cross-section / silhouette
      const isHollow = pasta.cavityVolume > 0.45 && pasta.category === 'Tubular';
      const isCup = pasta.category === 'Shells & Cups' || pasta.id === 'campanelle';
      const isHelix = pasta.category === 'Twisted & Helical' || pasta.id === 'vesuvio' || pasta.id === 'radiatori';

      // Semolina pasta body
      ctx.fillStyle = sauce.bronzeDie ? '#e3c072' : '#ebc45e';
      ctx.strokeStyle = '#9e7a34';
      ctx.lineWidth = 2;

      if (isHollow) {
        // Side-cutaway ridged tube
        const ridges = Math.min(16, Math.max(0, Math.round(pasta.ridgeCount / 2)));
        ctx.beginPath();
        ctx.moveTo(-pw / 2, -ph / 2);
        for (let i = 0; i <= 40; i++) {
          const x = -pw / 2 + (pw * i) / 40;
          const bump = ridges > 0 ? Math.sin((i / 40) * Math.PI * ridges * 2) * 4.5 : 0;
          ctx.lineTo(x, -ph / 2 - bump);
        }
        ctx.lineTo(pw / 2, ph / 2);
        for (let i = 40; i >= 0; i--) {
          const x = -pw / 2 + (pw * i) / 40;
          const bump = ridges > 0 ? Math.sin((i / 40) * Math.PI * ridges * 2) * 4.5 : 0;
          ctx.lineTo(x, ph / 2 + bump);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Inner dark hollow bore cutaway
        ctx.fillStyle = '#18130f';
        ctx.fillRect(-pw / 2 + 4, -ph * 0.24, pw - 8, ph * 0.48);

        // Sauce pooling inside bore!
        if (coat > 0.05) {
          const boreFill = Math.min(ph * 0.42, ph * 0.42 * coat * (sim.dripBreakdown.cavityFillG / 18 + 0.35));
          ctx.fillStyle = sauce.color;
          ctx.fillRect(-pw / 2 + 4, ph * 0.24 - boreFill, pw - 8, boreFill);
        }
      } else if (isCup) {
        // Concave shell/ear cup facing upward to catch sauce
        ctx.beginPath();
        ctx.arc(0, -10, pw * 0.42, 0.15 * Math.PI, 0.85 * Math.PI, false);
        ctx.arc(0, -10, pw * 0.3, 0.85 * Math.PI, 0.15 * Math.PI, true);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Pooled sauce inside cup!
        if (coat > 0.04) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(0, -10, pw * 0.29, 0.18 * Math.PI, 0.82 * Math.PI, false);
          ctx.closePath();
          ctx.clip();
          const cupLevel = 58 - coat * 44;
          ctx.fillStyle = sauce.color;
          ctx.fillRect(-pw / 2, cupLevel, pw, 80);
          ctx.restore();
        }
      } else if (isHelix) {
        // Deep corrugated fin / corkscrew silhouette
        const fins = pasta.id === 'radiatori' ? 7 : 5;
        ctx.beginPath();
        for (let i = 0; i <= 80; i++) {
          const t = i / 80;
          const x = -pw / 2 + pw * t;
          const wave = Math.sin(t * Math.PI * fins * 2);
          const y = -ph * 0.24 - wave * 20;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        for (let i = 80; i >= 0; i--) {
          const t = i / 80;
          const x = -pw / 2 + pw * t;
          const wave = Math.sin(t * Math.PI * fins * 2);
          const y = ph * 0.24 - wave * 16;
          ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        // Smooth strand bundle / ribbon
        const strands = pasta.category === 'Long Strands' ? 4 : 1;
        for (let s = 0; s < strands; s++) {
          const sy = (s - (strands - 1) / 2) * 18;
          ctx.beginPath();
          ctx.roundRect(-pw / 2, sy - 9, pw, strands === 1 ? 34 : 14, 10);
          ctx.fill();
          ctx.stroke();
        }
      }

      // Draw glossy sauce film clinging to top & crevices
      if (coat > 0.02) {
        ctx.strokeStyle = sauce.color;
        ctx.lineCap = 'round';
        ctx.lineWidth = 3 + coat * (4 + viscNorm * 8);
        ctx.globalAlpha = Math.min(0.95, 0.35 + coat * 0.65);
        ctx.beginPath();
        const topY = isCup ? 36 : isHollow ? -ph / 2 - 2 : -22;
        ctx.moveTo(-pw * 0.44, topY);
        ctx.quadraticCurveTo(0, topY - 4 - coat * 6, pw * 0.44, topY);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      ctx.restore();
    };

    const render = () => {
      animId = requestAnimationFrame(render);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const w = rect.width || 640;
      const h = rect.height || 430;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Background
      ctx.fillStyle = '#120e0b';
      ctx.fillRect(0, 0, w, h);

      // Subtle scientific grid
      ctx.strokeStyle = 'rgba(245, 239, 230, 0.04)';
      ctx.lineWidth = 1;
      for (let gx = 0; gx < w; gx += 32) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let gy = 0; gy < h; gy += 32) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }

      const cx = w * 0.5;
      const cy = h * 0.56;
      const pw = Math.min(240, w * 0.42);

      // Draw pouring ladle at top
      ctx.save();
      ctx.translate(cx, 38);
      ctx.fillStyle = '#2d2621';
      ctx.strokeStyle = 'rgba(245,239,230,0.28)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 32, 0.05 * Math.PI, 0.95 * Math.PI);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Ladle handle
      ctx.beginPath();
      ctx.moveTo(30, 0);
      ctx.lineTo(130, -24);
      ctx.lineWidth = 5;
      ctx.stroke();
      // Sauce inside ladle
      ctx.fillStyle = sauce.color;
      ctx.beginPath();
      ctx.ellipse(0, 4, 26, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Viscous continuous ribbon / stream from ladle spout
      const streamWidth = 3 + viscNorm * 10;
      if (runningRef.current) {
        ctx.strokeStyle = sauce.color;
        ctx.lineWidth = streamWidth;
        ctx.lineCap = 'round';
        ctx.globalAlpha = 0.72;
        ctx.beginPath();
        ctx.moveTo(cx, 66);
        const wobble = Math.sin(frame * 0.08) * (4 - viscNorm * 2.5);
        ctx.quadraticCurveTo(cx + wobble, 130, cx, cy - 42);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // Draw pasta cross-section
      drawPastaProfile(w, h, accRef.current.coatLevel);

      // Spawn new droplets from ladle
      if (runningRef.current) {
        frame++;
        const spawnEvery = Math.max(2, Math.round(2 + viscNorm * 5));
        const burst = pourBurstRef.current > 0;
        if (burst) pourBurstRef.current--;

        if (frame % spawnEvery === 0 || burst) {
          const hasMod = activeMods.length > 0 && Math.random() < 0.35;
          const pickedMod = hasMod
            ? activeMods[Math.floor(Math.random() * activeMods.length)].def
            : undefined;
          dropsRef.current.push({
            x: cx + (Math.random() - 0.5) * (burst ? 44 : 16),
            y: 66,
            vx: (Math.random() - 0.5) * (burst ? 1.8 : 0.45),
            vy: 1.6 + (1 - viscNorm) * 2.4,
            r: 4 + viscNorm * 5 + Math.random() * 2,
            state: 'falling',
            modColor: pickedMod?.color,
            modSize: pickedMod ? (pickedMod.sizeMm > 4 ? 5.5 : 3) : undefined,
            modHeavy: pickedMod ? pickedMod.sizeMm > 4 : false,
            life: 0,
          });
          accRef.current.poured += 1;
        }

        const gravity = 0.14 - viscNorm * 0.075;
        const trapProb = Math.min(
          0.92,
          (pasta.creviceIndex * 0.48 + pasta.cavityVolume * 0.38 + (sauce.bronzeDie ? 0.14 : 0)) *
            (0.45 + 0.55 * viscNorm)
        );

        const nextDrops: Drop[] = [];
        for (const d of dropsRef.current) {
          d.life++;
          if (d.state === 'falling') {
            d.vy += gravity;
            d.x += d.vx;
            d.y += d.vy;

            // Hit pasta zone
            if (d.y >= cy - 42 && d.y <= cy + 40 && Math.abs(d.x - cx) < pw * 0.52) {
              const effectiveTrap = d.modHeavy ? trapProb * (0.35 + pasta.particulateTrap * 0.75) : trapProb;
              if (Math.random() < effectiveTrap) {
                d.state = 'trapped';
                d.vx = 0;
                d.vy = 0;
                accRef.current.clinging += 1;
                accRef.current.coatLevel = Math.min(1, accRef.current.coatLevel + 0.0085);
              } else {
                d.state = 'sliding';
                d.vx = (d.x < cx ? -1 : 1) * (0.9 + (1 - viscNorm) * 1.8);
                d.vy = 0.5 + (1 - viscNorm) * 1.2;
              }
            }
          } else if (d.state === 'sliding') {
            d.x += d.vx;
            d.y += d.vy;
            d.vy += gravity * 0.6;
            if (Math.abs(d.x - cx) > pw * 0.48 || d.y > cy + 38) {
              d.state = 'runoff';
              d.vx *= 0.25;
              accRef.current.runoff += 1;
            }
          } else if (d.state === 'runoff') {
            d.vy += gravity * 1.1;
            d.x += d.vx;
            d.y += d.vy;
          }

          // Keep trapped drops (capped to avoid memory growth) & active drops above plate
          if (d.state === 'trapped' && d.life < 650) {
            nextDrops.push(d);
          } else if (d.state !== 'trapped' && d.y < cy + 128) {
            nextDrops.push(d);
          }
        }
        if (nextDrops.length > 260) {
          dropsRef.current = nextDrops.slice(nextDrops.length - 260);
        } else {
          dropsRef.current = nextDrops;
        }

        if (frame % 12 === 0) {
          setStats({
            poured: accRef.current.poured,
            clinging: accRef.current.clinging,
            runoff: accRef.current.runoff,
            creviceFill: Math.round(accRef.current.coatLevel * sim.creviceFillPct),
          });
        }
      }

      // Render drops & inclusions
      for (const d of dropsRef.current) {
        ctx.fillStyle = sauce.color;
        ctx.beginPath();
        const stretch = d.state === 'falling' || d.state === 'runoff' ? 1.35 : 0.85;
        ctx.ellipse(d.x, d.y, d.r, d.r * stretch, 0, 0, Math.PI * 2);
        ctx.fill();

        // Gloss highlight
        ctx.fillStyle = sauce.highlightColor;
        ctx.globalAlpha = 0.45;
        ctx.beginPath();
        ctx.arc(d.x - d.r * 0.28, d.y - d.r * 0.28, d.r * 0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;

        if (d.modColor && d.modSize) {
          ctx.fillStyle = d.modColor;
          if (d.modHeavy) {
            ctx.fillRect(d.x - d.modSize / 2, d.y - d.modSize / 2, d.modSize, d.modSize);
          } else {
            ctx.beginPath();
            ctx.arc(d.x, d.y, d.modSize * 0.65, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    };

    render();
    return () => cancelAnimationFrame(animId);
  }, [pasta, sauce, sim]);

  const clingPct = stats.poured > 0 ? Math.round((stats.clinging / stats.poured) * 100) : 0;

  return (
    <div className="relative w-full h-[430px] rounded-2xl overflow-hidden bg-[#120e0b] border border-white/10">
      <canvas ref={canvasRef} className="w-full h-full block" />

      <div className="pointer-events-none absolute top-3.5 left-3.5 flex flex-col gap-1">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-black/60 backdrop-blur-md border border-white/10 text-xs">
          <Droplets className="w-3.5 h-3.5 text-[#e05a33]" />
          <span className="font-medium text-[#f5efe6]">Passive Ladle Drip Physics</span>
        </div>
        <span className="px-2 text-[11px] font-mono-tech text-[#a6998a]">
          μ_eff = {sim.effectiveViscosityCp} cP · Gravity runoff vs crevice pinning
        </span>
      </div>

      <div className="absolute top-3.5 right-3.5 flex items-center gap-1.5">
        <button
          onClick={() => {
            pourBurstRef.current += 22;
          }}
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
          onClick={resetSim}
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
            <span className="text-[#e8b84b] font-semibold">{clingPct}%</span>
          </div>
          <div className="w-px h-6 bg-white/10" />
          <div>
            <span className="text-[#a6998a] block text-[10px]">CREVICE POOL</span>
            <span className="text-[#f5efe6] font-semibold">{stats.creviceFill}%</span>
          </div>
          <div className="w-px h-6 bg-white/10" />
          <div>
            <span className="text-[#a6998a] block text-[10px]">PLATE RUNOFF</span>
            <span className="text-[#e05a33] font-semibold">{stats.runoff} drops</span>
          </div>
        </div>
        <div className="px-3 py-1.5 rounded-xl bg-black/60 border border-white/10 text-[11px] text-[#a6998a]">
          Equilibrium drip cling: <strong className="text-[#f5efe6] font-mono-tech">{sim.dripBreakdown.totalG} g/100g</strong>
        </div>
      </div>
    </div>
  );
};
