'use client';

import {
  Activity,
  Brain,
  Download,
  Film,
  History,
  Pause,
  Play,
  RotateCcw,
  Save,
  ShieldCheck,
  Trophy,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { CameraMode } from '../src/render/CombatRenderer';
import type { HighlightReplayPacket } from '../src/rl/highlights';
import type {
  TournamentEntrant,
  TournamentPayoffMatrix,
} from '../src/rl/trainer/tournament';
import type {
  CurriculumMode,
  GenerationMetrics,
  GuardHeatmapData,
  TrainerConfig,
  TrainerSnapshot,
  WatchLiveMode,
} from '../src/rl/trainer/types';
import { getArena } from '../src/sim/arenas';
import type { StoredFighterRecord, StoredSessionRecord } from '../src/storage/db';
import { HighlightPanel } from './HighlightPanel';
import { TournamentPanel } from './TournamentPanel';

type LabTab = 'train' | 'league' | 'highlights';

interface TrainingPanelProps {
  open: boolean;
  onClose: () => void;
  snapshot: TrainerSnapshot;
  watchMode: WatchLiveMode;
  onChangeWatchMode: (mode: WatchLiveMode) => void;
  onStart: () => void;
  onPause: () => void;
  onResetBrain: () => void;
  onSaveSession: () => Promise<void>;
  savedSession: StoredSessionRecord | null;
  onResumeSavedSession: (session: StoredSessionRecord) => void;
  onDismissSavedSession: () => void;
  onUpdateConfig: (partial: Partial<TrainerConfig>) => void;
  onExportJSON: () => void;
  onImportJSON: (jsonText: string) => void;
  onRunProbe: () => void;
  onRunStressTest: () => void;
  // League & Fighter Library
  savedFighters: StoredFighterRecord[];
  tournamentMatrix: TournamentPayoffMatrix | null;
  onSaveChampionToLibrary: (name: string, side: 'red' | 'blue') => Promise<void>;
  onLoadFighterFromLibrary: (
    fighter: StoredFighterRecord,
    side: 'red' | 'blue',
  ) => void;
  onDeleteFighterFromLibrary: (id: string) => Promise<void>;
  onRunTournament: (
    entrants: TournamentEntrant[],
    boutsPerPair: number,
  ) => Promise<void>;
  // Highlight Reel Theater
  highlights: HighlightReplayPacket[];
  activeReplay: HighlightReplayPacket | null;
  paused: boolean;
  timeScale: number;
  cameraMode: CameraMode;
  isRecordingClip: boolean;
  onPlayHighlight: (packet: HighlightReplayPacket) => void;
  onRestartHighlight: () => void;
  onExitHighlight: () => void;
  onTogglePause: () => void;
  onChangeTimeScale: (scale: number) => void;
  onChangeCameraMode: (mode: CameraMode) => void;
  onToggleRecordClip: () => void;
  onDeleteHighlight: (id: string) => Promise<void>;
}

function drawLearningCurveChart(
  canvas: HTMLCanvasElement,
  history: GenerationMetrics[],
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || 340;
  const h = canvas.clientHeight || 110;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  ctx.fillStyle = '#0f1318';
  ctx.fillRect(0, 0, w, h);

  const padL = 34;
  const padR = 30;
  const padT = 10;
  const padB = 18;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 3; i++) {
    const y = padT + (plotH * i) / 3;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();
  }

  if (history.length === 0) {
    ctx.fillStyle = '#64748b';
    ctx.font = '11px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('Start training to plot Elo & Fitness', w * 0.5, h * 0.54);
    return;
  }

  const elos = history.map((m) => m.elo);
  const blueElos = history
    .map((m) => m.blueElo)
    .filter((v): v is number => v !== undefined);
  const allElos = blueElos.length > 0 ? [...elos, ...blueElos] : elos;
  const fits = history.map((m) => m.meanFitness);

  const minElo = Math.min(950, Math.min(...allElos) - 15);
  const maxElo = Math.max(1100, Math.max(...allElos) + 15);
  const minFit = Math.min(-0.5, Math.min(...fits) - 0.15);
  const maxFit = Math.max(1.0, Math.max(...fits) + 0.15);

  const xOf = (idx: number) =>
    history.length === 1
      ? padL + plotW * 0.5
      : padL + (idx / (history.length - 1)) * plotW;

  // Mean Fitness line (emerald-teal)
  ctx.strokeStyle = '#34d399';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  for (let i = 0; i < history.length; i++) {
    const x = xOf(i);
    const t = (fits[i] - minFit) / Math.max(1e-4, maxFit - minFit);
    const y = padT + plotH * (1 - t);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Blue Species Elo line (sky) when Co-Evo data exists
  if (blueElos.length > 0) {
    ctx.strokeStyle = '#60a5fa';
    ctx.lineWidth = 1.85;
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < history.length; i++) {
      const bElo = history[i].blueElo;
      if (bElo === undefined) continue;
      const x = xOf(i);
      const t = (bElo - minElo) / Math.max(1, maxElo - minElo);
      const y = padT + plotH * (1 - t);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
  }

  // Red Champion Elo line (amber)
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < history.length; i++) {
    const x = xOf(i);
    const t = (elos[i] - minElo) / Math.max(1, maxElo - minElo);
    const y = padT + plotH * (1 - t);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  ctx.font = '10px monospace';
  ctx.fillStyle = '#f59e0b';
  ctx.textAlign = 'left';
  ctx.fillText(`${Math.round(maxElo)}`, 3, padT + 7);
  ctx.fillText(`${Math.round(minElo)}`, 3, padT + plotH);

  ctx.fillStyle = '#34d399';
  ctx.textAlign = 'right';
  ctx.fillText(maxFit.toFixed(1), w - 3, padT + 7);
  ctx.fillText(minFit.toFixed(1), w - 3, padT + plotH);

  ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'left';
  ctx.fillText(`G${history[0].generation}`, padL, h - 4);
  ctx.textAlign = 'right';
  ctx.fillText(`G${history[history.length - 1].generation}`, padL + plotW, h - 4);
}

function drawEmergenceMetricsChart(
  canvas: HTMLCanvasElement,
  history: GenerationMetrics[],
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || 340;
  const h = canvas.clientHeight || 110;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  ctx.fillStyle = '#0f1318';
  ctx.fillRect(0, 0, w, h);

  const padL = 30;
  const padR = 10;
  const padT = 10;
  const padB = 18;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 2; i++) {
    const y = padT + (plotH * i) / 2;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();
  }

  ctx.font = '10px monospace';
  ctx.fillStyle = '#64748b';
  ctx.textAlign = 'left';
  ctx.fillText('100%', 2, padT + 7);
  ctx.fillText('50%', 5, padT + plotH * 0.5 + 3);
  ctx.fillText('0%', 9, padT + plotH);

  if (history.length === 0) {
    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'center';
    ctx.fillText('Waiting for emergence metrics...', w * 0.5, h * 0.54);
    return;
  }

  const xOf = (idx: number) =>
    history.length === 1
      ? padL + plotW * 0.5
      : padL + (idx / (history.length - 1)) * plotW;

  const drawPctSeries = (values: number[], color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.65;
    ctx.beginPath();
    for (let i = 0; i < values.length; i++) {
      const x = xOf(i);
      const t = Math.max(0, Math.min(1, values[i] / 100));
      const y = padT + plotH * (1 - t);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  };

  drawPctSeries(
    history.map((m) => m.winRate),
    '#34d399',
  );
  drawPctSeries(
    history.map((m) => m.doubleHitRate),
    '#fb7185',
  );
  drawPctSeries(
    history.map((m) => m.avgEdgeAlignment),
    '#fb923c',
  );
  drawPctSeries(
    history.map((m) => Math.min(100, m.bladeBindsPerBout * 33)),
    '#fde047',
  );

  ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'left';
  ctx.fillText(`G${history[0].generation}`, padL, h - 4);
  ctx.textAlign = 'right';
  ctx.fillText(`G${history[history.length - 1].generation}`, padL + plotW, h - 4);
}

function heatColor(t: number): string {
  const c = Math.max(0, Math.min(1, t));
  if (c < 0.04) return '#11161d';
  if (c < 0.35) {
    const u = c / 0.35;
    const r = Math.round(17 + u * 115);
    const g = Math.round(22 + u * 35);
    const b = Math.round(29 + u * 25);
    return `rgb(${r},${g},${b})`;
  }
  if (c < 0.72) {
    const u = (c - 0.35) / 0.37;
    const r = Math.round(132 + u * 115);
    const g = Math.round(57 + u * 105);
    const b = Math.round(54 - u * 30);
    return `rgb(${r},${g},${b})`;
  }
  const u = (c - 0.72) / 0.28;
  const r = Math.round(247 + u * 8);
  const g = Math.round(162 + u * 88);
  const b = Math.round(24 + u * 195);
  return `rgb(${r},${g},${b})`;
}

function drawGuardHeatmap(
  canvas: HTMLCanvasElement,
  heatmap: GuardHeatmapData,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || 340;
  const h = canvas.clientHeight || 156;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  ctx.fillStyle = '#0f1318';
  ctx.fillRect(0, 0, w, h);

  const n = heatmap.size;
  let maxVal = 0;
  for (let i = 0; i < heatmap.cells.length; i++) {
    if (heatmap.cells[i] > maxVal) maxVal = heatmap.cells[i];
  }

  const cellW = w / n;
  const cellH = h / n;

  for (let gy = 0; gy < n; gy++) {
    for (let gx = 0; gx < n; gx++) {
      const val = heatmap.cells[gy * n + gx] ?? 0;
      const norm = maxVal > 1e-4 ? Math.sqrt(val / maxVal) : 0;
      ctx.fillStyle = heatColor(norm);
      const drawY = h - (gy + 1) * cellH;
      ctx.fillRect(gx * cellW, drawY, cellW + 0.5, cellH + 0.5);
    }
  }

  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(w * 0.5, 0);
  ctx.lineTo(w * 0.5, h);
  ctx.stroke();
  const shoulderY = h * (1 - 0.46);
  ctx.beginPath();
  ctx.moveTo(0, shoulderY);
  ctx.lineTo(w, shoulderY);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.strokeStyle = 'rgba(226,232,240,0.24)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.arc(w * 0.5, h * (1 - 0.65), 11, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeRect(w * 0.5 - 18, h * (1 - 0.54), 36, 48);

  ctx.font = '10px monospace';
  ctx.fillStyle = 'rgba(226,232,240,0.72)';
  ctx.textAlign = 'left';
  ctx.fillText('Ochs (Hi-L)', 6, 13);
  ctx.textAlign = 'right';
  ctx.fillText('Vom Tag (Hi-R)', w - 6, 13);
  ctx.textAlign = 'left';
  ctx.fillText('Pflug (Mid)', 6, shoulderY + 13);
  ctx.textAlign = 'right';
  ctx.fillText('Alber (Low)', w - 6, h - 6);
}

export function TrainingPanel({
  open,
  onClose,
  snapshot,
  watchMode,
  onChangeWatchMode,
  onStart,
  onPause,
  onResetBrain,
  onSaveSession,
  savedSession,
  onResumeSavedSession,
  onDismissSavedSession,
  onUpdateConfig,
  onExportJSON,
  onImportJSON,
  onRunProbe,
  onRunStressTest,
  savedFighters,
  tournamentMatrix,
  onSaveChampionToLibrary,
  onLoadFighterFromLibrary,
  onDeleteFighterFromLibrary,
  onRunTournament,
  highlights,
  activeReplay,
  paused,
  timeScale,
  cameraMode,
  isRecordingClip,
  onPlayHighlight,
  onRestartHighlight,
  onExitHighlight,
  onTogglePause,
  onChangeTimeScale,
  onChangeCameraMode,
  onToggleRecordClip,
  onDeleteHighlight,
}: TrainingPanelProps) {
  const [activeTab, setActiveTab] = useState<LabTab>('train');
  const learningCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const emergenceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const heatmapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [savingSession, setSavingSession] = useState(false);

  useEffect(() => {
    if (!open || activeTab !== 'train') return;
    if (learningCanvasRef.current) {
      drawLearningCurveChart(learningCanvasRef.current, snapshot.history);
    }
    if (emergenceCanvasRef.current) {
      drawEmergenceMetricsChart(emergenceCanvasRef.current, snapshot.history);
    }
    if (heatmapCanvasRef.current) {
      drawGuardHeatmap(heatmapCanvasRef.current, snapshot.heatmap);
    }
  }, [open, activeTab, snapshot.history, snapshot.heatmap]);

  if (!open) return null;

  const latest =
    snapshot.history.length > 0
      ? snapshot.history[snapshot.history.length - 1]
      : null;

  const activeTerrainArena = getArena(snapshot.activeTerrainStage);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        setImportError(null);
        onImportJSON(String(reader.result ?? ''));
      } catch (err) {
        setImportError(err instanceof Error ? err.message : 'Invalid fighter JSON');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleManualSave = async () => {
    setSavingSession(true);
    try {
      await onSaveSession();
    } finally {
      setSavingSession(false);
    }
  };

  return (
    <aside
      aria-label="Micro-RL Emergence Lab"
      data-testid="training-panel"
      className="fixed right-3 top-16 bottom-4 z-30 flex w-[378px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-md border border-white/14 bg-[#141820]/96 shadow-2xl"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/10 px-3.5 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Brain className="h-4 w-4 shrink-0 text-amber-400" />
          <div className="min-w-0">
            <h2 className="truncate font-display text-sm font-bold tracking-wider text-slate-100 leading-none">
              EMERGENCE LAB &amp; LEAGUE
            </h2>
            <p className="mt-0.5 truncate font-mono text-[10px] text-slate-400 tabular-nums">
              OpenAI-ES · {snapshot.paramCount.toLocaleString()} params · HoF{' '}
              {snapshot.hofCount}
              {snapshot.lastAutoSaveGen > 0
                ? ` · Saved G${snapshot.lastAutoSaveGen}`
                : ''}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Emergence Lab"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-white/10 bg-[#1e242f] text-slate-300 hover:bg-[#2a3242] hover:text-white transition-colors cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* 3-Tab Navigation Bar */}
      <div
        role="tablist"
        aria-label="Emergence Lab sections"
        className="grid grid-cols-3 gap-1 border-b border-white/10 bg-[#11151c] px-2.5 py-1.5"
      >
        <button
          type="button"
          role="tab"
          data-testid="tab-train"
          aria-selected={activeTab === 'train'}
          onClick={() => setActiveTab('train')}
          className={`flex items-center justify-center gap-1 rounded py-1.5 text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
            activeTab === 'train'
              ? 'bg-amber-500 text-[#121417]'
              : 'text-slate-300 hover:bg-white/6 hover:text-white'
          }`}
        >
          <Brain className="h-3.5 w-3.5 shrink-0" />
          <span>Train</span>
        </button>
        <button
          type="button"
          role="tab"
          data-testid="tab-league"
          aria-selected={activeTab === 'league'}
          onClick={() => setActiveTab('league')}
          className={`flex items-center justify-center gap-1 rounded py-1.5 text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
            activeTab === 'league'
              ? 'bg-amber-500 text-[#121417]'
              : 'text-slate-300 hover:bg-white/6 hover:text-white'
          }`}
        >
          <Trophy className="h-3.5 w-3.5 shrink-0" />
          <span>League ({savedFighters.length})</span>
        </button>
        <button
          type="button"
          role="tab"
          data-testid="tab-highlights"
          aria-selected={activeTab === 'highlights'}
          onClick={() => setActiveTab('highlights')}
          className={`flex items-center justify-center gap-1 rounded py-1.5 text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
            activeTab === 'highlights'
              ? 'bg-amber-500 text-[#121417]'
              : 'text-slate-300 hover:bg-white/6 hover:text-white'
          }`}
        >
          <Film className="h-3.5 w-3.5 shrink-0" />
          <span>Highlights ({highlights.length})</span>
        </button>
      </div>

      {/* Persistent Saved Session Resume Banner */}
      {savedSession && (
        <div
          data-testid="resume-session-banner"
          className="flex items-center justify-between gap-2 border-b border-amber-400/30 bg-[#251f14] px-3 py-2"
        >
          <div className="flex items-center gap-2 min-w-0">
            <History className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <div className="min-w-0">
              <div className="truncate text-[11px] font-semibold text-amber-100">
                Resume Gen {savedSession.generation} Session
              </div>
              <div className="truncate font-mono text-[10px] text-amber-300/80 tabular-nums">
                Elo {Math.round(savedSession.redSpecies.elo)} ·{' '}
                {savedSession.config.simEnv.redLoadout}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              data-testid="btn-resume-session"
              onClick={() => onResumeSavedSession(savedSession)}
              className="rounded bg-amber-500 px-2 py-1 text-[10px] font-semibold text-[#121417] hover:bg-amber-400 whitespace-nowrap transition-colors cursor-pointer"
            >
              Resume
            </button>
            <button
              type="button"
              aria-label="Dismiss saved session"
              onClick={onDismissSavedSession}
              className="flex h-6 w-6 items-center justify-center rounded border border-white/12 text-slate-300 hover:text-white cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        </div>
      )}

      {/* Scrollable Body */}
      <div className="flex-1 space-y-3 overflow-y-auto px-3.5 py-3">
        {activeTab === 'train' && (
          <>
            {/* Primary Controls & KPI Strip */}
            <div className="space-y-2 rounded border border-white/10 bg-[#191f29] p-2.5">
              <div className="flex items-center gap-1.5">
                {snapshot.isRunning ? (
                  <button
                    type="button"
                    data-testid="btn-toggle-training"
                    onClick={onPause}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded bg-rose-500/90 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-500 transition-colors cursor-pointer"
                  >
                    <Pause className="h-3.5 w-3.5" />
                    <span>Pause</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid="btn-toggle-training"
                    onClick={onStart}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded bg-amber-500 px-3 py-2 text-xs font-semibold text-[#121417] hover:bg-amber-400 transition-colors cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>Start Training</span>
                  </button>
                )}

                <button
                  type="button"
                  data-testid="btn-save-session"
                  disabled={savingSession}
                  onClick={() => void handleManualSave()}
                  title="Save training session to IndexedDB"
                  className="flex items-center gap-1 rounded border border-white/12 bg-[#232a36] px-2.5 py-2 text-xs font-medium text-slate-200 hover:bg-[#2f3848] hover:text-white disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>Save</span>
                </button>

                <button
                  type="button"
                  onClick={onResetBrain}
                  title="Reset neural weights and training history"
                  className="flex items-center gap-1 rounded border border-white/12 bg-[#232a36] px-2 py-2 text-xs font-medium text-slate-200 hover:bg-[#2f3848] hover:text-white transition-colors cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Live Tabular Metrics */}
              <div className="grid grid-cols-4 gap-1.5 border-t border-white/8 pt-2 text-center">
                <div>
                  <div className="text-[10px] text-slate-400">Gen</div>
                  <div
                    data-testid="rl-generation"
                    className="font-mono text-sm font-semibold tabular-nums text-white"
                  >
                    {snapshot.generation}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">
                    {snapshot.config.coEvolutionEnabled ? 'R / B Elo' : 'Elo'}
                  </div>
                  <div
                    data-testid="rl-elo"
                    className="font-mono text-sm font-semibold tabular-nums text-amber-400"
                  >
                    {snapshot.config.coEvolutionEnabled
                      ? `${snapshot.championElo}/${snapshot.blueChampionElo}`
                      : snapshot.championElo}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">Steps/s</div>
                  <div className="font-mono text-sm font-semibold tabular-nums text-sky-300">
                    {snapshot.stepsPerSec >= 1000
                      ? `${(snapshot.stepsPerSec / 1000).toFixed(1)}k`
                      : snapshot.stepsPerSec}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">Bouts/s</div>
                  <div className="font-mono text-sm font-semibold tabular-nums text-emerald-300">
                    {snapshot.boutsPerSec.toFixed(1)}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-slate-400">
                <span className="truncate">{snapshot.statusNote}</span>
                <span className="shrink-0 tabular-nums text-slate-300">
                  DoF {Math.round(snapshot.effectiveFullBodyUnlock * 100)}%
                </span>
              </div>

              {snapshot.lastError && (
                <div className="rounded border border-rose-500/40 bg-rose-950/60 px-2 py-1 text-[11px] text-rose-200">
                  {snapshot.lastError}
                </div>
              )}
            </div>

            {/* Watch Live Mode + JSON Persistence */}
            <div className="space-y-2 rounded border border-white/10 bg-[#191f29] p-2.5">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="select-watch-mode"
                  className="text-[11px] font-medium text-slate-300"
                >
                  3D Viewport Watch Live Mode
                </label>
                <select
                  id="select-watch-mode"
                  data-testid="select-watch-mode"
                  value={watchMode}
                  onChange={(e) => onChangeWatchMode(e.target.value as WatchLiveMode)}
                  className="h-8 rounded border border-white/12 bg-[#12161d] px-2 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                >
                  <option value="scripted_demo">Scripted Demo (Baseline)</option>
                  <option value="champ_vs_scripted">Champion vs. Scripted Bot</option>
                  <option value="co_evo_live">
                    Co-Evolution Live (Red vs. Blue Species)
                  </option>
                  <option value="champ_vs_prev">Champion vs. Previous Gen</option>
                  <option value="champ_vs_hof">Champion vs. Hall of Fame</option>
                  <option value="champ_mirror">Champion Mirror Match</option>
                </select>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onExportJSON}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded border border-white/12 bg-[#232a36] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-[#2d3646] hover:text-white whitespace-nowrap transition-colors cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" />
                  <span>Export JSON</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded border border-white/12 bg-[#232a36] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-[#2d3646] hover:text-white whitespace-nowrap transition-colors cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5 shrink-0" />
                  <span>Import JSON</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </div>
              {importError && (
                <p className="text-[11px] text-rose-300">{importError}</p>
              )}
            </div>

            {/* Hyperparameters, Co-Evolution & Progressive Curriculum */}
            <div className="space-y-2.5 rounded border border-white/10 bg-[#191f29] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                  ES &amp; Progressive Curriculum
                </span>
                <span className="truncate font-mono text-[10px] text-amber-300">
                  {snapshot.activeStage === 'warm_start'
                    ? 'Warm-Start'
                    : 'League Self-Play'}
                </span>
              </div>

              {/* Milestone 3 Toggles: Co-Evolution & Terrain Curriculum */}
              <div className="space-y-1.5 rounded border border-white/8 bg-[#12161d] p-2">
                <label className="flex items-center justify-between gap-2 text-[11px] text-slate-200 cursor-pointer select-none">
                  <span>Asymmetric Co-Evolution (Red vs Blue)</span>
                  <input
                    type="checkbox"
                    data-testid="toggle-co-evolution"
                    checked={snapshot.config.coEvolutionEnabled}
                    onChange={(e) =>
                      onUpdateConfig({ coEvolutionEnabled: e.target.checked })
                    }
                    className="accent-amber-500"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 text-[11px] text-slate-200 cursor-pointer select-none">
                  <span>Terrain Curriculum (Flat → Ring)</span>
                  <input
                    type="checkbox"
                    data-testid="toggle-terrain-curriculum"
                    checked={snapshot.config.terrainCurriculumEnabled}
                    onChange={(e) =>
                      onUpdateConfig({ terrainCurriculumEnabled: e.target.checked })
                    }
                    className="accent-amber-500"
                  />
                </label>

                <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                  <span>Active Stage Arena</span>
                  <span className="text-sky-300">{activeTerrainArena.name}</span>
                </div>
              </div>

              {/* Progressive DoF Unlock (Heess et al.) */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={snapshot.config.autoFullBodyUnlock}
                      onChange={(e) =>
                        onUpdateConfig({ autoFullBodyUnlock: e.target.checked })
                      }
                      className="accent-amber-500"
                    />
                    <span>Auto Full-Body DoF Unlock</span>
                  </label>
                  <span className="font-mono tabular-nums text-amber-400">
                    {Math.round(snapshot.effectiveFullBodyUnlock * 100)}%
                  </span>
                </div>
                {!snapshot.config.autoFullBodyUnlock && (
                  <input
                    aria-label="Manual Full-Body DoF Unlock"
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={snapshot.config.manualFullBodyUnlock}
                    onChange={(e) =>
                      onUpdateConfig({
                        manualFullBodyUnlock: parseFloat(e.target.value),
                      })
                    }
                    className="aegis-slider w-full"
                  />
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="flex flex-col gap-1">
                  <div className="flex justify-between text-[11px]">
                    <label htmlFor="rl-workers" className="text-slate-400">
                      Workers
                    </label>
                    <span className="font-mono tabular-nums text-amber-400">
                      {snapshot.config.workerCount}
                    </span>
                  </div>
                  <input
                    id="rl-workers"
                    type="range"
                    min={1}
                    max={8}
                    step={1}
                    value={snapshot.config.workerCount}
                    onChange={(e) =>
                      onUpdateConfig({ workerCount: parseInt(e.target.value, 10) })
                    }
                    className="aegis-slider w-full"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <div className="flex justify-between text-[11px]">
                    <label htmlFor="rl-pop" className="text-slate-400">
                      Population
                    </label>
                    <span className="font-mono tabular-nums text-amber-400">
                      {snapshot.config.populationSize}
                    </span>
                  </div>
                  <input
                    id="rl-pop"
                    type="range"
                    min={8}
                    max={48}
                    step={2}
                    value={snapshot.config.populationSize}
                    onChange={(e) =>
                      onUpdateConfig({
                        populationSize: parseInt(e.target.value, 10),
                      })
                    }
                    className="aegis-slider w-full"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <div className="flex justify-between text-[11px]">
                    <label htmlFor="rl-sigma" className="text-slate-400">
                      Mutation σ
                    </label>
                    <span className="font-mono tabular-nums text-amber-400">
                      {snapshot.config.sigma.toFixed(3)}
                    </span>
                  </div>
                  <input
                    id="rl-sigma"
                    type="range"
                    min={0.01}
                    max={0.12}
                    step={0.005}
                    value={snapshot.config.sigma}
                    onChange={(e) =>
                      onUpdateConfig({ sigma: parseFloat(e.target.value) })
                    }
                    className="aegis-slider w-full"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <div className="flex justify-between text-[11px]">
                    <label htmlFor="rl-shaping" className="text-slate-400">
                      Shaping
                    </label>
                    <span className="font-mono tabular-nums text-amber-400">
                      {snapshot.effectiveShapingWeight.toFixed(2)}
                    </span>
                  </div>
                  <input
                    id="rl-shaping"
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={snapshot.config.shapingWeight}
                    onChange={(e) =>
                      onUpdateConfig({ shapingWeight: parseFloat(e.target.value) })
                    }
                    className="aegis-slider w-full"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <select
                  aria-label="Curriculum Mode"
                  value={snapshot.config.curriculumMode}
                  onChange={(e) =>
                    onUpdateConfig({
                      curriculumMode: e.target.value as CurriculumMode,
                    })
                  }
                  className="h-7 flex-1 rounded border border-white/12 bg-[#12161d] px-2 text-[11px] text-slate-200 focus:border-amber-500 focus:outline-none"
                >
                  <option value="auto">Auto Curriculum (Warm → League)</option>
                  <option value="warm_start">Stage 1: Warm-Start Only</option>
                  <option value="league_self_play">Stage 2: Full League Self-Play</option>
                </select>

                <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer select-none whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={snapshot.config.autoDecayShaping}
                    onChange={(e) =>
                      onUpdateConfig({ autoDecayShaping: e.target.checked })
                    }
                    className="accent-amber-500"
                  />
                  <span>Auto-Decay</span>
                </label>
              </div>
            </div>

            {/* Chart 1: Learning Curve (Red & Blue Elo + Fitness) */}
            <div className="space-y-1.5 rounded border border-white/10 bg-[#191f29] p-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-slate-200">
                  Ladder Elo Curve
                </span>
                <div className="flex items-center gap-2 font-mono text-[10px] tabular-nums">
                  <span className="text-amber-400">
                    ■ R:{snapshot.championElo} (Pk {snapshot.bestElo})
                  </span>
                  {snapshot.config.coEvolutionEnabled && (
                    <span className="text-sky-400">
                      ■ B:{snapshot.blueChampionElo}
                    </span>
                  )}
                  <span className="text-emerald-400">
                    ■ Fit {latest ? latest.meanFitness.toFixed(2) : '—'}
                  </span>
                </div>
              </div>
              <canvas
                ref={learningCanvasRef}
                className="h-[108px] w-full rounded border border-white/8"
              />
            </div>

            {/* Chart 2: Emergence Metrics */}
            <div className="space-y-1.5 rounded border border-white/10 bg-[#191f29] p-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-slate-200">Emergence Metrics</span>
                <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                  Dist {latest ? `${latest.avgDistance.toFixed(2)}m` : '—'}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1 font-mono text-[10px] tabular-nums">
                <span className="text-emerald-400">
                  Win {latest ? `${latest.winRate.toFixed(0)}%` : '—'}
                </span>
                <span className="text-rose-400">
                  Dbl {latest ? `${latest.doubleHitRate.toFixed(0)}%` : '—'}
                </span>
                <span className="text-orange-400">
                  Edge {latest ? `${latest.avgEdgeAlignment.toFixed(0)}%` : '—'}
                </span>
                <span className="text-yellow-300">
                  Bind {latest ? latest.bladeBindsPerBout.toFixed(1) : '—'}
                </span>
              </div>
              <canvas
                ref={emergenceCanvasRef}
                className="h-[104px] w-full rounded border border-white/8"
              />
            </div>

            {/* Chart 3: Emergent Guard Heatmap */}
            <div className="space-y-1.5 rounded border border-white/10 bg-[#191f29] p-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-slate-200">
                  Emergent Guard Heatmap
                </span>
                <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                  {snapshot.heatmap.sampleCount} stance samples
                </span>
              </div>
              <canvas
                ref={heatmapCanvasRef}
                className="h-[152px] w-full rounded border border-white/8"
              />
            </div>

            {/* Controlled Defensive Probe Suite */}
            <div className="space-y-2 rounded border border-white/10 bg-[#191f29] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-200 whitespace-nowrap">
                  Defensive Probe (15 Attacks)
                </span>
                <button
                  type="button"
                  data-testid="btn-run-probe"
                  disabled={snapshot.isProbing}
                  onClick={onRunProbe}
                  className="flex items-center gap-1 rounded border border-sky-400/50 bg-sky-500/20 px-2.5 py-1 text-[11px] font-medium text-sky-200 hover:bg-sky-500/30 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                >
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  <span>{snapshot.isProbing ? 'Running...' : 'Run Probe'}</span>
                </button>
              </div>

              {snapshot.lastProbeResult ? (
                <div data-testid="probe-results" className="space-y-2">
                  <div className="grid grid-cols-4 gap-1 rounded border border-white/8 bg-[#12161d] p-2 text-center font-mono text-[11px] tabular-nums">
                    <div>
                      <div className="text-[9px] text-slate-400">Defended</div>
                      <div className="font-semibold text-emerald-300">
                        {snapshot.lastProbeResult.parriedOrEvadedPct.toFixed(0)}%
                      </div>
                    </div>
                    <div>
                      <div className="text-[9px] text-slate-400">Riposte</div>
                      <div className="font-semibold text-amber-300">
                        {snapshot.lastProbeResult.cleanRipostePct.toFixed(0)}%
                      </div>
                    </div>
                    <div>
                      <div className="text-[9px] text-slate-400">Hit</div>
                      <div className="font-semibold text-rose-300">
                        {snapshot.lastProbeResult.hitPct.toFixed(0)}%
                      </div>
                    </div>
                    <div>
                      <div className="text-[9px] text-slate-400">Double</div>
                      <div className="font-semibold text-orange-300">
                        {snapshot.lastProbeResult.doubleHitPct.toFixed(0)}%
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px] text-slate-300 tabular-nums">
                    <div className="rounded bg-[#12161d] px-2 py-1">
                      <div className="text-slate-400">High Cuts</div>
                      <div>
                        {snapshot.lastProbeResult.breakdown.highCuts.defended}/
                        {snapshot.lastProbeResult.breakdown.highCuts.trials} def
                      </div>
                    </div>
                    <div className="rounded bg-[#12161d] px-2 py-1">
                      <div className="text-slate-400">Mid Thrusts</div>
                      <div>
                        {snapshot.lastProbeResult.breakdown.midThrusts.defended}/
                        {snapshot.lastProbeResult.breakdown.midThrusts.trials} def
                      </div>
                    </div>
                    <div className="rounded bg-[#12161d] px-2 py-1">
                      <div className="text-slate-400">Low / Shove</div>
                      <div>
                        {snapshot.lastProbeResult.breakdown.lowCuts.defended}/
                        {snapshot.lastProbeResult.breakdown.lowCuts.trials} def
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-slate-400">
                  Tests the live champion against 5 high Oberhau cuts, 5 mid Stich
                  thrusts, and 5 low/shove attacks to measure emergent defense &amp;
                  riposte rates.
                </p>
              )}
            </div>

            {/* Perturbation Stress Test (6 Trials: Friction, Shoves, +20% Mass) */}
            <div className="space-y-2 rounded border border-white/10 bg-[#191f29] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-200 whitespace-nowrap">
                  Perturbation Stress Test (6 Trials)
                </span>
                <button
                  type="button"
                  data-testid="btn-run-stress"
                  disabled={snapshot.isStressTesting}
                  onClick={onRunStressTest}
                  className="flex items-center gap-1 rounded border border-amber-400/50 bg-amber-500/20 px-2.5 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-500/30 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                >
                  <Activity className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {snapshot.isStressTesting ? 'Testing...' : 'Stress Test'}
                  </span>
                </button>
              </div>

              {snapshot.lastStressResult ? (
                <div data-testid="stress-results" className="space-y-2">
                  <div className="grid grid-cols-4 gap-1 rounded border border-white/8 bg-[#12161d] p-2 text-center font-mono text-[11px] tabular-nums">
                    <div>
                      <div className="text-[9px] text-slate-400">Robust</div>
                      <div className="font-semibold text-amber-300">
                        {snapshot.lastStressResult.robustnessScorePct}%
                      </div>
                    </div>
                    <div>
                      <div className="text-[9px] text-slate-400">Friction</div>
                      <div className="font-semibold text-sky-300">
                        {snapshot.lastStressResult.frictionScorePct}%
                      </div>
                    </div>
                    <div>
                      <div className="text-[9px] text-slate-400">Shoves</div>
                      <div className="font-semibold text-emerald-300">
                        {snapshot.lastStressResult.shoveRecoveryPct}%
                      </div>
                    </div>
                    <div>
                      <div className="text-[9px] text-slate-400">+20% Mass</div>
                      <div className="font-semibold text-orange-300">
                        {snapshot.lastStressResult.heavyWeaponScorePct}%
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between font-mono text-[10px] text-slate-400 tabular-nums">
                    <span>
                      Upright Survival: {snapshot.lastStressResult.uprightSurvivalPct}%
                    </span>
                    <span>
                      Shoves Survived:{' '}
                      {snapshot.lastStressResult.breakdown.shoveSurvivedCount}/2
                    </span>
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-slate-400">
                  Evaluates policy robustness under slick/sticky floor friction shifts,
                  mid-bout external torso shoves, and +20% heavier weapon mass.
                </p>
              )}
            </div>
          </>
        )}

        {activeTab === 'league' && (
          <TournamentPanel
            savedFighters={savedFighters}
            simEnv={snapshot.config.simEnv}
            generation={snapshot.generation}
            redElo={snapshot.championElo}
            blueElo={snapshot.blueChampionElo}
            coEvolutionEnabled={snapshot.config.coEvolutionEnabled}
            isRunningTournament={snapshot.isRunningTournament}
            tournamentMatrix={tournamentMatrix}
            onSaveChampion={onSaveChampionToLibrary}
            onLoadFighter={onLoadFighterFromLibrary}
            onDeleteFighter={onDeleteFighterFromLibrary}
            onRunTournament={onRunTournament}
          />
        )}

        {activeTab === 'highlights' && (
          <HighlightPanel
            highlights={highlights}
            activeReplay={activeReplay}
            paused={paused}
            timeScale={timeScale}
            cameraMode={cameraMode}
            isRecordingClip={isRecordingClip}
            onPlayHighlight={onPlayHighlight}
            onRestartHighlight={onRestartHighlight}
            onExitHighlight={onExitHighlight}
            onTogglePause={onTogglePause}
            onChangeTimeScale={onChangeTimeScale}
            onChangeCameraMode={onChangeCameraMode}
            onToggleRecordClip={onToggleRecordClip}
            onDeleteHighlight={onDeleteHighlight}
          />
        )}
      </div>
    </aside>
  );
}
