'use client';

import { Brain, Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import type { BoutPhase, CombatEvent, FighterStatusSnapshot } from '../src/sim/types';

export interface HudSnapshot {
  simTime: number;
  boutPhase: BoutPhase;
  boutBannerText: string;
  afterblowRemaining: number;
  clinchDuration: number;
  roundNumber: number;
  red: FighterStatusSnapshot;
  blue: FighterStatusSnapshot;
  lastEvent: CombatEvent | null;
  rulesetShortName: string;
  arenaName: string;
}

interface ScoreboardHUDProps {
  hud: HudSnapshot;
  paused: boolean;
  muted: boolean;
  rlLabOpen: boolean;
  rlTraining: boolean;
  rlGeneration: number;
  onTogglePause: () => void;
  onResetBout: () => void;
  onToggleMute: () => void;
  onToggleRlLab: () => void;
}

function getBannerAccent(phase: BoutPhase): string {
  switch (phase) {
    case 'AFTERBLOW_WINDOW':
      return 'text-amber-300 border-amber-500/50 bg-[#2b2214]';
    case 'DOUBLE_HIT':
      return 'text-rose-300 border-rose-500/50 bg-[#2c1519]';
    case 'CLEAN_HIT':
      return 'text-emerald-300 border-emerald-500/50 bg-[#12261e]';
    case 'KNOCKDOWN':
    case 'RING_OUT':
      return 'text-orange-300 border-orange-500/50 bg-[#2b1d12]';
    case 'CLINCH_RESET':
      return 'text-sky-300 border-sky-500/50 bg-[#132230]';
    default:
      return 'text-slate-200 border-white/12 bg-[#161a21]/92';
  }
}

export function ScoreboardHUD({
  hud,
  paused,
  muted,
  rlLabOpen,
  rlTraining,
  rlGeneration,
  onTogglePause,
  onResetBout,
  onToggleMute,
  onToggleRlLab,
}: ScoreboardHUDProps) {
  const redHpPct = Math.max(0, Math.min(100, (hud.red.hp / hud.red.maxHp) * 100));
  const blueHpPct = Math.max(0, Math.min(100, (hud.blue.hp / hud.blue.maxHp) * 100));

  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-20 flex flex-col items-center px-4 pt-3">
      <div className="flex w-full max-w-[1220px] items-start justify-between gap-4">
        {/* Top-Left Compact Title & Active Config Metadata (zero pills) */}
        <div className="pointer-events-auto hidden md:flex flex-col gap-0.5 rounded-md border border-white/10 bg-[#161a21]/92 px-3 py-2">
          <h1 className="font-display text-lg font-bold tracking-wide text-slate-100 leading-none">
            AEGIS COMBAT SIM
          </h1>
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400 whitespace-nowrap">
            <span>{hud.rulesetShortName}</span>
            <span aria-hidden="true">·</span>
            <span>{hud.arenaName}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-slate-300">240Hz</span>
          </div>
        </div>

        {/* Top-Center Live Scoreboard & Bout Banner */}
        <div
          className="pointer-events-auto mx-auto flex flex-col items-center gap-1.5"
          data-testid="scoreboard"
        >
          <div className="flex items-center gap-3 rounded-md border border-white/12 bg-[#161a21]/94 px-4 py-2 shadow-lg">
            {/* RED Fighter */}
            <div className="flex min-w-[132px] sm:min-w-[175px] flex-col gap-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-display text-sm font-bold tracking-wider text-[#f0645a]">
                  RED
                </span>
                <span className="font-mono text-xs text-slate-400 truncate max-w-[115px]">
                  {hud.red.weaponHeld ? hud.red.intentLabel : 'DISARMED'}
                </span>
                <span
                  className="font-mono text-base font-semibold tabular-nums text-white"
                  data-testid="score-red"
                >
                  {hud.red.score >= 0 ? `+${hud.red.score.toFixed(1)}` : hud.red.score.toFixed(1)}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-[2px] bg-white/10">
                <div
                  className="h-full bg-[#d94136] transition-transform duration-150 origin-left"
                  style={{ transform: `scaleX(${redHpPct / 100})` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400">
                <span>HP {Math.round(hud.red.hp)}</span>
                {hud.red.staggerRemaining > 0.05 && (
                  <span className="text-amber-400">STAGGER</span>
                )}
              </div>
            </div>

            {/* Center Round & Clock */}
            <div className="flex flex-col items-center border-x border-white/10 px-3 text-center">
              <span className="text-[10px] font-medium tracking-wider text-slate-400">
                RD {hud.roundNumber}
              </span>
              <span className="font-mono text-sm font-semibold tabular-nums text-slate-100">
                {hud.simTime.toFixed(1)}s
              </span>
            </div>

            {/* BLUE Fighter */}
            <div className="flex min-w-[132px] sm:min-w-[175px] flex-col gap-1">
              <div className="flex items-baseline justify-between gap-2">
                <span
                  className="font-mono text-base font-semibold tabular-nums text-white"
                  data-testid="score-blue"
                >
                  {hud.blue.score >= 0
                    ? `+${hud.blue.score.toFixed(1)}`
                    : hud.blue.score.toFixed(1)}
                </span>
                <span className="font-mono text-xs text-slate-400 truncate max-w-[115px] text-right">
                  {hud.blue.weaponHeld ? hud.blue.intentLabel : 'DISARMED'}
                </span>
                <span className="font-display text-sm font-bold tracking-wider text-[#5ca0f2]">
                  BLUE
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-[2px] bg-white/10">
                <div
                  className="h-full bg-[#2b7de9] transition-transform duration-150 origin-right ml-auto"
                  style={{ transform: `scaleX(${blueHpPct / 100})` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400">
                {hud.blue.staggerRemaining > 0.05 ? (
                  <span className="text-amber-400">STAGGER</span>
                ) : (
                  <span />
                )}
                <span>HP {Math.round(hud.blue.hp)}</span>
              </div>
            </div>
          </div>

          {/* Bout State Banner */}
          <div
            data-testid="bout-banner"
            className={`flex items-center gap-2 rounded-[4px] border px-3 py-0.5 text-xs font-mono font-medium tracking-wide ${getBannerAccent(hud.boutPhase)}`}
          >
            <span>{paused ? 'PAUSED' : hud.boutBannerText}</span>
            {hud.boutPhase === 'AFTERBLOW_WINDOW' && hud.afterblowRemaining > 0 && (
              <span className="tabular-nums text-amber-200">
                · {hud.afterblowRemaining.toFixed(2)}s
              </span>
            )}
            {hud.clinchDuration > 0.6 && hud.boutPhase === 'ACTIVE' && (
              <span className="tabular-nums text-sky-300">
                · CLINCH {hud.clinchDuration.toFixed(1)}s
              </span>
            )}
          </div>
        </div>

        {/* Top-Right Compact Action Controls */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            data-testid="btn-open-rl-lab"
            aria-expanded={rlLabOpen}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleRlLab();
            }}
            title="Toggle Micro-RL Emergence Lab (L)"
            className={`flex h-9 items-center gap-1.5 rounded-md border px-3 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              rlLabOpen || rlTraining
                ? 'border-amber-400/70 bg-amber-500 text-[#121417] hover:bg-amber-400'
                : 'border-white/14 bg-[#161a21]/92 text-slate-100 hover:bg-[#232934] hover:text-white'
            }`}
          >
            <Brain className="h-3.5 w-3.5" />
            <span>
              {rlTraining
                ? `RL G${rlGeneration}`
                : 'Micro-RL Lab'}
            </span>
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onTogglePause();
            }}
            aria-label={paused ? 'Resume simulation' : 'Pause simulation'}
            title={paused ? 'Resume (Space)' : 'Pause (Space)'}
            className="flex h-9 w-9 items-center justify-center rounded-md border border-white/12 bg-[#161a21]/92 text-slate-200 hover:bg-[#232934] hover:text-white transition-colors cursor-pointer"
          >
            {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onResetBout();
            }}
            aria-label="Reset bout"
            title="Reset Bout (R)"
            className="flex h-9 w-9 items-center justify-center rounded-md border border-white/12 bg-[#161a21]/92 text-slate-200 hover:bg-[#232934] hover:text-white transition-colors cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            title={muted ? 'Unmute (M)' : 'Mute (M)'}
            className="flex h-9 w-9 items-center justify-center rounded-md border border-white/12 bg-[#161a21]/92 text-slate-200 hover:bg-[#232934] hover:text-white transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}
