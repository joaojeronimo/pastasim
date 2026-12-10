import React, { useEffect, useRef, useState } from 'react';
import { Flame, RotateCcw, Zap, Pause, Play } from 'lucide-react';
import { PastaShape } from '../data/pastaShapes';
import { SAUCE_MODIFIERS, SauceState } from '../data/sauces';
import { SimulationResult } from '../physics/simulationEngine';

interface Props {
  pasta: PastaShape;
  sauce: SauceState;
  sim: SimulationResult;
  tossIntensity: number;
  onTossIntensityChange: (v: number) => void;
}

interface PastaPiece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  vAngle: number;
  coating: number; // 0..1
  trappedMods: { ox: number; oy: number; color: string; size: number }[];
}

interface SplashParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  color: string;
  isMod: boolean;
}

function lerpHex(hexA: string, hexB: string, t: number): string {
  const a = parseInt(hexA.replace('#', ''), 16);
  const b = parseInt(hexB.replace('#', ''), 16);
  const r = Math.round(((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t);
  const g = Math.round(((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t);
  const bl = Math.round((a & 255) * (1 - t) + (b & 255) * t);
  return `rgb(${r},${g},${bl})`;
}

export const PanTossVisualizer: React.FC<Props> = ({
  pasta,
  sauce,
  sim,
  tossIntensity,
  onTossIntensityChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [autoToss, setAutoToss] = useState(true);
  const [hud, setHud] = useState({ tosses: 0, avgCoat: 0, elapsedS: 0 });

  const piecesRef = useRef<PastaPiece[]>([]);
  const splashesRef = useRef<SplashParticle[]>([]);
  const panKickRef = useRef(0);
  const tossCountRef = useRef(0);
  const elapsedRef = useRef(0);
  const autoTossRef = useRef(autoToss);
  const intensityRef = useRef(tossIntensity);

  useEffect(() => {
    autoTossRef.current = autoToss;
  }, [autoToss]);

  useEffect(() => {
    intensityRef.current = tossIntensity;
  }, [tossIntensity]);

  const initPan = (w = 640, h = 430) => {
    const cx = w * 0.48;
    const baseY = h * 0.72;
    const count = pasta.category === 'Long Strands' ? 14 : 18;
    const pieces: PastaPiece[] = [];
    for (let i = 0; i < count; i++) {
      pieces.push({
        x: cx + (Math.random() - 0.5) * 190,
        y: baseY - 12 - Math.random() * 48,
        vx: (Math.random() - 0.5) * 1.2,
        vy: 0,
        angle: Math.random() * Math.PI * 2,
        vAngle: (Math.random() - 0.5) * 0.06,
        coating: 0.04,
        trappedMods: [],
      });
    }
    piecesRef.current = pieces;

    const activeMods = SAUCE_MODIFIERS.filter((m) => (sauce.modifiers[m.id] ?? 0) > 0.05);
    const splashes: SplashParticle[] = [];
    for (let i = 0; i < 85; i++) {
      const isMod = activeMods.length > 0 && i < 24;
      const mod = isMod ? activeMods[i % activeMods.length] : null;
      splashes.push({
        x: cx + (Math.random() - 0.5) * 210,
        y: baseY - 4 - Math.random() * 14,
        vx: (Math.random() - 0.5) * 1.5,
        vy: 0,
        r: mod ? (mod.sizeMm > 4 ? 4.2 : 2.3) : 3 + Math.random() * 3.5,
        color: mod ? mod.color : sauce.color,
        isMod,
      });
    }
    splashesRef.current = splashes;
    tossCountRef.current = 0;
    elapsedRef.current = 0;
    setHud({ tosses: 0, avgCoat: 4, elapsedS: 0 });
  };

  const triggerFlick = () => {
    panKickRef.current = 1.0;
    tossCountRef.current += 1;
    const power = 6.2 + intensityRef.current * 6.5;

    for (const p of piecesRef.current) {
      p.vy -= power * (0.72 + Math.random() * 0.48);
      p.vx += (Math.random() - 0.55) * (2.6 + intensityRef.current * 2.4);
      p.vAngle += (Math.random() - 0.5) * 0.28;
    }
    for (const s of splashesRef.current) {
      s.vy -= power * (0.62 + Math.random() * 0.65);
      s.vx += (Math.random() - 0.52) * (3.4 + intensityRef.current * 3.0);
    }
  };

  useEffect(() => {
    initPan();
  }, [pasta.id, sauce.presetId]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let frame = 0;
    const activeMods = SAUCE_MODIFIERS.filter((m) => (sauce.modifiers[m.id] ?? 0) > 0.05);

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

      // Gas burner glow under pan
      const cx = w * 0.46;
      const panFloorY = h * 0.76;
      const heatAlpha = Math.max(0.12, (sauce.temperatureC - 40) / 70);
      const flameGrad = ctx.createRadialGradient(cx, panFloorY + 28, 10, cx, panFloorY + 28, 150);
      flameGrad.addColorStop(0, `rgba(224, 90, 51, ${0.42 * heatAlpha})`);
      flameGrad.addColorStop(0.5, `rgba(232, 184, 75, ${0.15 * heatAlpha})`);
      flameGrad.addColorStop(1, 'rgba(224, 90, 51, 0)');
      ctx.fillStyle = flameGrad;
      ctx.fillRect(cx - 170, panFloorY - 10, 340, 80);

      frame++;
      elapsedRef.current += 1 / 60;

      // Auto-toss rhythm based on intensity
      const tossPeriod = Math.round(92 - intensityRef.current * 42);
      if (autoTossRef.current && frame % tossPeriod === 20) {
        triggerFlick();
      }

      // Pan kick decay
      panKickRef.current *= 0.86;
      const panShiftY = -panKickRef.current * 14;
      const panTilt = -panKickRef.current * 0.08;

      const panLeft = cx - 155;
      const panRight = cx + 155;
      const floorY = panFloorY + panShiftY;

      // Physics step for splashes
      for (const s of splashesRef.current) {
        s.vy += 0.32;
        s.x += s.vx;
        s.y += s.vy;
        s.vx *= 0.99;
        if (s.y > floorY - 6) {
          s.y = floorY - 6;
          s.vy *= -0.22;
          s.vx *= 0.84;
        }
        if (s.x < panLeft + 18) {
          s.x = panLeft + 18;
          s.vx = Math.abs(s.vx) * 0.5;
        }
        if (s.x > panRight - 18) {
          s.x = panRight - 18;
          s.vx = -Math.abs(s.vx) * 0.5;
        }
      }

      // Coating rate tuned to simulation saturation time
      const coatGainPerContact = (0.014 / Math.max(10, sim.tossSaturationTimeS)) * (1 + intensityRef.current * 1.4);

      // Physics step for pasta pieces
      let coatSum = 0;
      for (const p of piecesRef.current) {
        p.vy += 0.35;
        p.x += p.vx;
        p.y += p.vy;
        p.angle += p.vAngle;
        p.vAngle *= 0.985;

        // Collide with pan bottom & curved walls
        if (p.y > floorY - 14) {
          p.y = floorY - 14;
          if (Math.abs(p.vy) > 1.2) {
            p.vy *= -0.28;
            p.vAngle += (Math.random() - 0.5) * 0.08;
          } else {
            p.vy = 0;
          }
          p.vx *= 0.9;
          // Coating increases while immersed in pan sauce pool!
          p.coating = Math.min(1, p.coating + coatGainPerContact * 2.2);
        }
        // Airborne shear-coating during toss splash
        if (p.y < floorY - 25 && panKickRef.current > 0.08) {
          p.coating = Math.min(1, p.coating + coatGainPerContact * 3.8);
          // Chance to trap a modifier bit on the piece
          if (
            activeMods.length > 0 &&
            p.trappedMods.length < 4 &&
            Math.random() < 0.04 * (0.3 + pasta.particulateTrap * 0.7)
          ) {
            const mod = activeMods[Math.floor(Math.random() * activeMods.length)];
            p.trappedMods.push({
              ox: (Math.random() - 0.5) * 18,
              oy: (Math.random() - 0.5) * 8,
              color: mod.color,
              size: mod.sizeMm > 4 ? 4.2 : 2.3,
            });
          }
        }

        // Curved sauté pan rim bounce (left lip curves inward to help flip!)
        if (p.x < panLeft + 26) {
          p.x = panLeft + 26;
          p.vx = Math.abs(p.vx) * 0.68 + 1.4;
          p.vy -= 1.2;
        }
        if (p.x > panRight - 26) {
          p.x = panRight - 26;
          p.vx = -Math.abs(p.vx) * 0.65;
        }
        if (p.y < 36) {
          p.y = 36;
          p.vy = Math.abs(p.vy) * 0.3;
        }

        coatSum += p.coating;
      }

      // Draw sauté pan body
      ctx.save();
      ctx.translate(cx, floorY);
      ctx.rotate(panTilt);

      // Pan sauce pool at bottom
      ctx.fillStyle = sauce.color;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.moveTo(-148, -14);
      ctx.quadraticCurveTo(0, -18 - panKickRef.current * 10, 148, -14);
      ctx.lineTo(138, 0);
      ctx.lineTo(-138, 0);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;

      // Pan handle (right side)
      ctx.strokeStyle = '#3b332c';
      ctx.lineWidth = 11;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(154, -46);
      ctx.lineTo(255, -72);
      ctx.stroke();
      ctx.strokeStyle = '#c8844c';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(156, -46);
      ctx.lineTo(178, -51);
      ctx.stroke();

      // Pan cross-section rim
      ctx.strokeStyle = '#9c8f83';
      ctx.lineWidth = 6;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-172, -56);
      ctx.quadraticCurveTo(-158, 2, -130, 4);
      ctx.lineTo(130, 4);
      ctx.quadraticCurveTo(158, 2, 162, -50);
      ctx.stroke();

      // Copper exterior bottom strip
      ctx.strokeStyle = '#c97642';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-128, 8);
      ctx.lineTo(128, 8);
      ctx.stroke();
      ctx.restore();

      // Draw sauce splashes
      for (const s of splashesRef.current) {
        ctx.fillStyle = s.color;
        if (s.isMod) {
          ctx.fillRect(s.x - s.r / 2, s.y - s.r / 2, s.r, s.r);
        } else {
          ctx.globalAlpha = 0.78;
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      }

      // Draw pasta pieces
      for (const p of piecesRef.current) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle);

        const baseCol = lerpHex('#e6c470', sauce.color, Math.min(0.86, p.coating * 0.92));
        ctx.fillStyle = baseCol;
        ctx.strokeStyle = lerpHex('#8f6f2d', sauce.highlightColor, p.coating * 0.65);
        ctx.lineWidth = 1.6;

        if (pasta.category === 'Long Strands' || pasta.category === 'Ribbons & Sheets') {
          ctx.beginPath();
          ctx.moveTo(-26, -4);
          ctx.bezierCurveTo(-10, -14, 10, 12, 26, 2);
          ctx.lineWidth = pasta.id === 'pappardelle' ? 9 : pasta.id === 'tagliatelle' ? 6 : 3.5;
          ctx.strokeStyle = baseCol;
          ctx.lineCap = 'round';
          ctx.stroke();
        } else if (pasta.category === 'Shells & Cups' || pasta.id === 'tortellini') {
          ctx.beginPath();
          ctx.arc(0, 0, 12, 0.1 * Math.PI, 0.95 * Math.PI);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else if (pasta.id === 'farfalle') {
          ctx.beginPath();
          ctx.moveTo(-14, -8);
          ctx.lineTo(0, -2);
          ctx.lineTo(14, -8);
          ctx.lineTo(14, 8);
          ctx.lineTo(0, 2);
          ctx.lineTo(-14, 8);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else {
          // Tubular / helical / obscure short shape
          ctx.beginPath();
          ctx.roundRect(-15, -7, 30, 14, 4);
          ctx.fill();
          ctx.stroke();
          if (pasta.ridgeCount > 0) {
            ctx.strokeStyle = sauce.color;
            ctx.globalAlpha = 0.4 + p.coating * 0.5;
            ctx.lineWidth = 1;
            for (let rx = -10; rx <= 10; rx += 5) {
              ctx.beginPath();
              ctx.moveTo(rx, -6);
              ctx.lineTo(rx, 6);
              ctx.stroke();
            }
            ctx.globalAlpha = 1;
          }
        }

        // Stuck modifier flecks on this piece
        for (const tm of p.trappedMods) {
          ctx.fillStyle = tm.color;
          ctx.fillRect(tm.ox - tm.size / 2, tm.oy - tm.size / 2, tm.size, tm.size);
        }
        ctx.restore();
      }

      if (frame % 10 === 0) {
        const avg = Math.round((coatSum / Math.max(1, piecesRef.current.length)) * 100);
        setHud({
          tosses: tossCountRef.current,
          avgCoat: avg,
          elapsedS: Math.round(elapsedRef.current),
        });
      }
    };

    render();
    return () => cancelAnimationFrame(animId);
  }, [pasta, sauce, sim]);

  return (
    <div className="relative w-full h-[430px] rounded-2xl overflow-hidden bg-[#120e0b] border border-white/10">
      <canvas ref={canvasRef} className="w-full h-full block" />

      <div className="pointer-events-none absolute top-3.5 left-3.5 flex flex-col gap-1">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-black/60 backdrop-blur-md border border-white/10 text-xs">
          <Flame className="w-3.5 h-3.5 text-[#e8b84b]" />
          <span className="font-medium text-[#f5efe6]">Sauté Pan Toss (Mantecatura)</span>
        </div>
        <span className="px-2 text-[11px] font-mono-tech text-[#a6998a]">
          μ_shear = {sim.tossViscosityCp} cP · T = {sauce.temperatureC}°C · Saturation @ {sim.tossSaturationTimeS}s
        </span>
      </div>

      <div className="absolute top-3.5 right-3.5 flex items-center gap-1.5">
        <button
          onClick={triggerFlick}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#e8b84b] hover:bg-[#f5cb62] text-[#0f0c0a] transition shadow-lg shadow-[#e8b84b]/20"
        >
          <Zap className="w-3.5 h-3.5" />
          Flick Pan!
        </button>
        <button
          onClick={() => setAutoToss((a) => !a)}
          className={`p-1.5 rounded-lg border transition ${
            autoToss
              ? 'bg-white/15 text-[#e8b84b] border-[#e8b84b]/40'
              : 'bg-black/60 text-[#a6998a] border-white/10 hover:bg-white/10'
          }`}
          title={autoToss ? 'Pause auto-toss' : 'Resume auto-toss'}
        >
          {autoToss ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
        </button>
        <button
          onClick={() => initPan()}
          className="p-1.5 rounded-lg bg-black/60 border border-white/10 text-[#f5efe6] hover:bg-white/10 transition"
          title="Reset pan"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="absolute bottom-3.5 left-3.5 right-3.5 flex flex-wrap items-center justify-between gap-2">
        <div className="pointer-events-none flex items-center gap-3 px-3 py-2 rounded-xl bg-black/65 backdrop-blur-md border border-white/10 text-xs font-mono-tech">
          <div>
            <span className="text-[#a6998a] block text-[10px]">TOSSES</span>
            <span className="text-[#f5efe6] font-semibold">{hud.tosses}</span>
          </div>
          <div className="w-px h-6 bg-white/10" />
          <div>
            <span className="text-[#a6998a] block text-[10px]">LIVE COATING</span>
            <span className="text-[#e8b84b] font-semibold">{hud.avgCoat}%</span>
          </div>
          <div className="w-px h-6 bg-white/10" />
          <div>
            <span className="text-[#a6998a] block text-[10px]">TARGET CLING</span>
            <span className="text-[#5e9e56] font-semibold">{sim.tossBreakdown.totalG} g/100g</span>
          </div>
        </div>

        <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-black/65 backdrop-blur-md border border-white/10 text-xs">
          <span className="text-[#a6998a] text-[11px] whitespace-nowrap">Toss Energy</span>
          <input
            type="range"
            min={0.15}
            max={1}
            step={0.05}
            value={tossIntensity}
            onChange={(e) => onTossIntensityChange(parseFloat(e.target.value))}
            className="lab-slider w-24"
          />
          <span className="font-mono-tech text-[#e8b84b] w-8 text-right">
            {Math.round(tossIntensity * 100)}%
          </span>
        </div>
      </div>
    </div>
  );
};
