'use client';

import {
  ChevronDown,
  ChevronUp,
  Crosshair,
  Eye,
  RotateCcw,
  Sliders,
  Swords,
} from 'lucide-react';
import { useState } from 'react';
import type { CameraMode } from '../src/render/CombatRenderer';
import { ARENA_LIST } from '../src/sim/arenas';
import { WEAPON_LIST } from '../src/sim/equipment';
import { RULESET_LIST } from '../src/sim/rulesets';
import type {
  ArenaId,
  ManualManeuverId,
  RulesetId,
  WeaponPresetId,
} from '../src/sim/types';

export interface SandboxControlsState {
  rulesetId: RulesetId;
  arenaId: ArenaId;
  redLoadout: WeaponPresetId;
  blueLoadout: WeaponPresetId;
  timeScale: number;
  jointStiffness: number;
  disarmThreshold: number;
  observationLatencyMs: number;
  debugOverlay: boolean;
  forceVectors: boolean;
  bladeTrails: boolean;
  floatingTelemetry: boolean;
  showHudBanners: boolean;
  cameraMode: CameraMode;
  redManualOnly: boolean;
}

interface ControlDockProps {
  state: SandboxControlsState;
  collapsed: boolean;
  broadcastMode: boolean;
  rlLabOpen?: boolean;
  onToggleCollapse: () => void;
  onChangeRuleset: (id: RulesetId) => void;
  onChangeArena: (id: ArenaId) => void;
  onChangeRedLoadout: (id: WeaponPresetId) => void;
  onChangeBlueLoadout: (id: WeaponPresetId) => void;
  onResetBout: () => void;
  onChangeTimeScale: (val: number) => void;
  onChangeJointStiffness: (val: number) => void;
  onChangeDisarmThreshold: (val: number) => void;
  onChangeObservationLatency: (val: number) => void;
  onToggleDebugOverlay: () => void;
  onToggleForceVectors: () => void;
  onToggleBladeTrails: () => void;
  onToggleFloatingTelemetry: () => void;
  onToggleHudBanners: () => void;
  onToggleBroadcastMode: () => void;
  onChangeCameraMode: (mode: CameraMode) => void;
  onToggleRedManualOnly: () => void;
  onTriggerManeuver: (maneuver: ManualManeuverId) => void;
}

type DockTab = 'matchup' | 'physics' | 'testrig';

export function ControlDock({
  state,
  collapsed,
  broadcastMode,
  rlLabOpen = false,
  onToggleCollapse,
  onChangeRuleset,
  onChangeArena,
  onChangeRedLoadout,
  onChangeBlueLoadout,
  onResetBout,
  onChangeTimeScale,
  onChangeJointStiffness,
  onChangeDisarmThreshold,
  onChangeObservationLatency,
  onToggleDebugOverlay,
  onToggleForceVectors,
  onToggleBladeTrails,
  onToggleFloatingTelemetry,
  onToggleHudBanners,
  onToggleBroadcastMode,
  onChangeCameraMode,
  onToggleRedManualOnly,
  onTriggerManeuver,
}: ControlDockProps) {
  const [activeTab, setActiveTab] = useState<DockTab>('matchup');

  const isUnarmedForced = state.rulesetId === 'unarmed_boxing';

  return (
    <div
      className={`pointer-events-none fixed inset-x-0 bottom-3 z-20 flex flex-col items-center px-3 transition-[padding] duration-200 ${
        rlLabOpen ? 'lg:pr-[396px]' : ''
      }`}
    >
      {/* Collapse / Expand Handle */}
      <button
        type="button"
        onClick={(e) => {
          e.currentTarget.blur();
          onToggleCollapse();
        }}
        aria-expanded={!collapsed}
        aria-label={collapsed ? 'Show Controls' : 'Hide Controls'}
        className="pointer-events-auto mb-1 flex items-center gap-1.5 rounded-t-md border border-b-0 border-white/12 bg-[#161a21]/94 px-3 py-1 text-xs font-medium text-slate-300 hover:text-white transition-colors cursor-pointer"
      >
        {collapsed ? (
          <>
            <ChevronUp className="h-3.5 w-3.5" />
            <span>Show Controls</span>
          </>
        ) : (
          <>
            <ChevronDown className="h-3.5 w-3.5" />
            <span>Hide Controls</span>
          </>
        )}
      </button>

      {/* Unified Collapsible Bottom Control Dock */}
      {!collapsed && (
        <section
          aria-label="Combat simulation controls"
          className="pointer-events-auto w-full max-w-[1040px] rounded-md border border-white/12 bg-[#161a21]/95 shadow-2xl"
        >
          {/* Dock Navigation Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-2">
            <div className="flex items-center gap-1" role="tablist" aria-label="Control sections">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'matchup'}
                onClick={() => setActiveTab('matchup')}
                className={`flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  activeTab === 'matchup'
                    ? 'bg-amber-500 text-[#121417]'
                    : 'text-slate-300 hover:bg-white/6 hover:text-white'
                }`}
              >
                <Swords className="h-3.5 w-3.5" />
                <span>Matchup &amp; Arena</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'physics'}
                onClick={() => setActiveTab('physics')}
                className={`flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  activeTab === 'physics'
                    ? 'bg-amber-500 text-[#121417]'
                    : 'text-slate-300 hover:bg-white/6 hover:text-white'
                }`}
              >
                <Sliders className="h-3.5 w-3.5" />
                <span>Physics &amp; Debug</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'testrig'}
                onClick={() => setActiveTab('testrig')}
                className={`flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  activeTab === 'testrig'
                    ? 'bg-amber-500 text-[#121417]'
                    : 'text-slate-300 hover:bg-white/6 hover:text-white'
                }`}
              >
                <Crosshair className="h-3.5 w-3.5" />
                <span>Test Rig &amp; Camera</span>
              </button>
            </div>

            <div className="flex items-center gap-3">
              <span className="hidden sm:inline text-[11px] text-slate-400">
                1–5 Test Swings · Space Pause · R Reset · H Clean UI
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onResetBout();
                }}
                className="flex items-center gap-1.5 rounded border border-white/15 bg-[#222833] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#2d3544] whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset Bout</span>
              </button>
            </div>
          </div>

          {/* Tab Panels */}
          <div className="px-4 py-3">
            {activeTab === 'matchup' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[1.3fr_1.1fr_1fr_1fr]">
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="select-ruleset"
                    className="text-[11px] font-medium text-slate-400"
                  >
                    Ruleset
                  </label>
                  <select
                    id="select-ruleset"
                    value={state.rulesetId}
                    onChange={(e) => onChangeRuleset(e.target.value as RulesetId)}
                    className="h-9 rounded border border-white/12 bg-[#1f2530] px-2.5 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                  >
                    {RULESET_LIST.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="select-arena"
                    className="text-[11px] font-medium text-slate-400"
                  >
                    Arena
                  </label>
                  <select
                    id="select-arena"
                    value={state.arenaId}
                    onChange={(e) => onChangeArena(e.target.value as ArenaId)}
                    className="h-9 rounded border border-white/12 bg-[#1f2530] px-2.5 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                  >
                    {ARENA_LIST.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="select-red-loadout"
                    className="text-[11px] font-medium text-[#f0645a]"
                  >
                    Red Loadout
                  </label>
                  <select
                    id="select-red-loadout"
                    value={isUnarmedForced ? 'unarmed' : state.redLoadout}
                    disabled={isUnarmedForced}
                    onChange={(e) => onChangeRedLoadout(e.target.value as WeaponPresetId)}
                    className="h-9 rounded border border-white/12 bg-[#1f2530] px-2.5 text-xs text-slate-100 disabled:opacity-50 focus:border-amber-500 focus:outline-none"
                  >
                    {WEAPON_LIST.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <label
                    htmlFor="select-blue-loadout"
                    className="text-[11px] font-medium text-[#5ca0f2]"
                  >
                    Blue Loadout
                  </label>
                  <select
                    id="select-blue-loadout"
                    value={isUnarmedForced ? 'unarmed' : state.blueLoadout}
                    disabled={isUnarmedForced}
                    onChange={(e) => onChangeBlueLoadout(e.target.value as WeaponPresetId)}
                    className="h-9 rounded border border-white/12 bg-[#1f2530] px-2.5 text-xs text-slate-100 disabled:opacity-50 focus:border-amber-500 focus:outline-none"
                  >
                    {WEAPON_LIST.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {activeTab === 'physics' && (
              <div className="flex flex-col gap-3">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor="slider-timescale" className="text-slate-300">
                        Time Scale
                      </label>
                      <span className="font-mono tabular-nums text-amber-400">
                        {state.timeScale.toFixed(2)}x
                      </span>
                    </div>
                    <input
                      id="slider-timescale"
                      type="range"
                      min={0.1}
                      max={1.5}
                      step={0.05}
                      value={state.timeScale}
                      onChange={(e) => onChangeTimeScale(parseFloat(e.target.value))}
                      className="aegis-slider w-full"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor="slider-stiffness" className="text-slate-300">
                        Joint Stiffness
                      </label>
                      <span className="font-mono tabular-nums text-amber-400">
                        {state.jointStiffness.toFixed(2)}x
                      </span>
                    </div>
                    <input
                      id="slider-stiffness"
                      type="range"
                      min={0.4}
                      max={1.8}
                      step={0.05}
                      value={state.jointStiffness}
                      onChange={(e) => onChangeJointStiffness(parseFloat(e.target.value))}
                      className="aegis-slider w-full"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor="slider-disarm" className="text-slate-300">
                        Disarm Threshold
                      </label>
                      <span className="font-mono tabular-nums text-amber-400">
                        {state.disarmThreshold.toFixed(0)} N·s
                      </span>
                    </div>
                    <input
                      id="slider-disarm"
                      type="range"
                      min={6}
                      max={45}
                      step={1}
                      value={state.disarmThreshold}
                      onChange={(e) => onChangeDisarmThreshold(parseFloat(e.target.value))}
                      className="aegis-slider w-full"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor="slider-latency" className="text-slate-300">
                        Obs Latency
                      </label>
                      <span className="font-mono tabular-nums text-amber-400">
                        {Math.round(state.observationLatencyMs)} ms
                      </span>
                    </div>
                    <input
                      id="slider-latency"
                      type="range"
                      min={0}
                      max={300}
                      step={10}
                      value={state.observationLatencyMs}
                      onChange={(e) => onChangeObservationLatency(parseFloat(e.target.value))}
                      className="aegis-slider w-full"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-white/8">
                  <label className="flex items-center gap-1.5 rounded border border-white/12 bg-[#1f2530] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-white/25 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      data-testid="toggle-floating-telemetry"
                      checked={state.floatingTelemetry}
                      onChange={onToggleFloatingTelemetry}
                      className="h-3.5 w-3.5 accent-amber-400 cursor-pointer"
                    />
                    <span>Floating Hit Telemetry</span>
                  </label>
                  <label className="flex items-center gap-1.5 rounded border border-white/12 bg-[#1f2530] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-white/25 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      data-testid="toggle-hud-banners"
                      checked={state.showHudBanners}
                      onChange={onToggleHudBanners}
                      className="h-3.5 w-3.5 accent-amber-400 cursor-pointer"
                    />
                    <span>Top HUD Banners</span>
                  </label>
                  <label className="flex items-center gap-1.5 rounded border border-white/12 bg-[#1f2530] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-white/25 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      data-testid="toggle-debug-overlay"
                      checked={state.debugOverlay}
                      onChange={onToggleDebugOverlay}
                      className="h-3.5 w-3.5 accent-sky-400 cursor-pointer"
                    />
                    <span>Debug Overlays</span>
                  </label>
                  <label className="flex items-center gap-1.5 rounded border border-white/12 bg-[#1f2530] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-white/25 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      data-testid="toggle-force-vectors"
                      checked={state.forceVectors}
                      onChange={onToggleForceVectors}
                      className="h-3.5 w-3.5 accent-amber-400 cursor-pointer"
                    />
                    <span>Force Vectors</span>
                  </label>
                  <label className="flex items-center gap-1.5 rounded border border-white/12 bg-[#1f2530] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-white/25 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      data-testid="toggle-blade-trails"
                      checked={state.bladeTrails}
                      onChange={onToggleBladeTrails}
                      className="h-3.5 w-3.5 accent-amber-300 cursor-pointer"
                    />
                    <span>Blade Trails</span>
                  </label>
                  <button
                    type="button"
                    data-testid="toggle-broadcast-mode"
                    aria-pressed={broadcastMode}
                    onClick={onToggleBroadcastMode}
                    className={`ml-auto flex items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                      broadcastMode
                        ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                        : 'border-white/14 bg-[#232934] text-slate-200 hover:bg-amber-500 hover:text-[#121417]'
                    }`}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>Clean Broadcast Mode [H]</span>
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'testrig' && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                {/* Manual Test Rig Actions (applied to Red fighter) */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-xs font-medium text-[#f0645a]">
                    Red Test Actions:
                  </span>
                  <button
                    type="button"
                    onClick={() => onTriggerManeuver('overhead_cut')}
                    className="rounded border border-white/12 bg-[#232934] px-2.5 py-1.5 text-xs font-medium text-slate-100 hover:bg-amber-500 hover:text-[#121417] whitespace-nowrap transition-colors cursor-pointer"
                  >
                    Overhead Cut [1]
                  </button>
                  <button
                    type="button"
                    onClick={() => onTriggerManeuver('thrust')}
                    className="rounded border border-white/12 bg-[#232934] px-2.5 py-1.5 text-xs font-medium text-slate-100 hover:bg-amber-500 hover:text-[#121417] whitespace-nowrap transition-colors cursor-pointer"
                  >
                    Thrust [2]
                  </button>
                  <button
                    type="button"
                    onClick={() => onTriggerManeuver('flat_slap')}
                    className="rounded border border-white/12 bg-[#232934] px-2.5 py-1.5 text-xs font-medium text-slate-100 hover:bg-amber-500 hover:text-[#121417] whitespace-nowrap transition-colors cursor-pointer"
                  >
                    Flat Slap [3]
                  </button>
                  <button
                    type="button"
                    onClick={() => onTriggerManeuver('high_force_shove')}
                    className="rounded border border-white/12 bg-[#232934] px-2.5 py-1.5 text-xs font-medium text-slate-100 hover:bg-amber-500 hover:text-[#121417] whitespace-nowrap transition-colors cursor-pointer"
                  >
                    High-Force Shove [4]
                  </button>
                  <button
                    type="button"
                    onClick={() => onTriggerManeuver('parry_bind')}
                    className="rounded border border-white/12 bg-[#232934] px-2.5 py-1.5 text-xs font-medium text-slate-100 hover:bg-amber-500 hover:text-[#121417] whitespace-nowrap transition-colors cursor-pointer"
                  >
                    Parry Bind [5]
                  </button>
                  <button
                    type="button"
                    aria-pressed={state.redManualOnly}
                    onClick={onToggleRedManualOnly}
                    className={`rounded border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      state.redManualOnly
                        ? 'border-rose-400/60 bg-rose-500/20 text-rose-200'
                        : 'border-white/12 bg-[#1f2530] text-slate-400 hover:text-white'
                    }`}
                  >
                    {state.redManualOnly ? 'Red: Manual Hold' : 'Red: Auto AI'}
                  </button>
                </div>

                {/* Camera Mode Switcher */}
                <div className="flex items-center gap-1 rounded border border-white/10 bg-[#12151b] p-1">
                  {(['follow', 'orbit', 'first_person', 'free'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={state.cameraMode === mode}
                      onClick={() => onChangeCameraMode(mode)}
                      className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                        state.cameraMode === mode
                          ? 'bg-slate-200 text-[#121417]'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {mode === 'follow'
                        ? 'Follow Cam'
                        : mode === 'orbit'
                          ? 'Orbit Cam'
                          : mode === 'first_person'
                            ? '1st Person'
                            : 'Free Cam'}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
